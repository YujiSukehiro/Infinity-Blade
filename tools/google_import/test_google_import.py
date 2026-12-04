#!/usr/bin/env python3
"""
Tests for tools/google_import (matching, shot list validation, manifest parity, and an ffmpeg end-to-end run on
synthetic media). Run with:

    python3 tools/google_import/test_google_import.py
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import gi_lib as gi  # noqa: E402
import ingest  # noqa: E402
import masters as gm  # noqa: E402
import status  # noqa: E402

HAVE_FFMPEG = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def entry(eid, kind, **kw):
    base = {"id": eid, "kind": kind, "prompt": kw.pop("prompt", "placeholder prompt"), "durationSec": kw.pop("durationSec", 2.0)}
    base.update(kw)
    return base


def norm(entries):
    return gi.normalize_shotlist({"entries": entries})[0]


class ShotlistTests(unittest.TestCase):
    def test_sample_shotlist_is_valid_and_generic(self):
        entries, warnings = gi.load_shotlist(gi.SAMPLE_SHOTLIST)
        self.assertEqual(warnings, [])
        self.assertEqual({e["kind"] for e in entries}, set(gi.KINDS))
        scenes = gi.scenes_of(entries)
        self.assertEqual([s["id"] for s in scenes["cs_intro"]], ["cs_intro_01", "cs_intro_02"])

    def test_real_shotlist_is_valid_and_covers_the_registry(self):
        entries, warnings = gi.load_shotlist(gi.DEFAULT_SHOTLIST)
        self.assertEqual(warnings, [])
        meta = gi.load_scene_meta(gi.DEFAULT_SHOTLIST)
        reg = json.loads((gi.DEFAULT_OUT_ROOT / gi.REGISTRY_REL).read_text())
        scenes = gi.scenes_of(entries)
        self.assertEqual(set(scenes), set(meta))
        self.assertLessEqual(set(reg["cutscenes"]), set(scenes))  # every registered scene has shots to generate
        for sid, shots in scenes.items():
            self.assertTrue(2 <= len(shots) <= 5, sid)
            self.assertTrue(all(0 < s["durationSec"] <= 8.0 for s in shots), sid)  # one Veo clip is 8 s at most
            self.assertTrue(all(isinstance(s.get("subtitle"), dict) for s in shots), sid)
            self.assertTrue(meta[sid].get("bible") and meta[sid].get("summary"), sid)
        by_kind = {k: {Path(e["dest"]).stem: e for e in entries if e["kind"] == k} for k in gi.AUDIO_KINDS}
        self.assertLessEqual(set(reg["voiceLines"]), set(by_kind[gi.KIND_VO]))
        self.assertLessEqual(set(reg["sfx"]), set(by_kind[gi.KIND_SFX]))
        self.assertLessEqual(set(reg["music"]), set(by_kind[gi.KIND_MUSIC]))
        for vid, e in by_kind[gi.KIND_VO].items():
            self.assertTrue(e.get("speaker") and e.get("text") and e.get("direction"), vid)
        spoken = {v for e in entries if e["kind"] == gi.KIND_SHOT for v in e.get("voiceLines", [])}
        self.assertLessEqual(spoken, set(by_kind[gi.KIND_VO]))

    def test_defaults_are_filled_from_kind_and_id(self):
        e = norm([entry("vo_x_01", "vo"), entry("cs_a_01", "cutscene_shot", scene="cs_a")])
        self.assertEqual(e[0]["dest"], "assets/audio/vo/vo_x_01.m4a")
        self.assertEqual(e[1]["dest"], "assets/video/cutscenes/cs_a.mp4")
        self.assertEqual(gi.master_dest_for(e[1]["dest"]), "assets/audio/cutscenes/cs_a.m4a")

    def test_rejects_bad_entries(self):
        bad = [
            [entry("ok_id", "vo"), entry("OK_ID", "sfx")],  # case-insensitive duplicate
            [entry("a", "vo")],  # id too short
            [entry("vo_x_01", "vo", dest="../escape.m4a")],
            [entry("vo_x_01", "vo", dest="assets/audio/vo/x.mp3")],
            [entry("vo_x_01", "vo", dest="assets/asset_manifest.json")],
            [entry("vo_x_01", "voice")],
            [entry("vo_x_01", "vo", prompt="  ")],
            [entry("vo_x_01", "vo", durationSec=0)],
            [entry("vo_x_01", "vo", dest="assets/audio/x.m4a"), entry("sfx_x_01", "sfx", dest="assets/audio/x.m4a")],
            [entry("cs_a_01", "cutscene_shot", scene="cs_a", order=1), entry("cs_a_02", "cutscene_shot", scene="cs_a", order=1)],
            [entry("cs_a_01", "cutscene_shot", scene="cs_a", dest="assets/video/cutscenes/other.mp4")],
        ]
        for case in bad:
            with self.assertRaises(gi.ShotlistError, msg=str(case)):
                gi.normalize_shotlist({"entries": case})

    def test_nonstandard_dest_dir_is_a_warning(self):
        _e, warnings = gi.normalize_shotlist({"entries": [entry("vo_x_01", "vo", dest="assets/audio/misc/vo_x_01.m4a")]})
        self.assertEqual(len(warnings), 1)


class MatchingTests(unittest.TestCase):
    IDS = ["cs_intro_01", "cs_intro_02", "cs_intro", "vo_sample_01", "cs_intro_010"]

    def test_id_in_filename(self):
        cases = {
            "cs_intro_01.mp4": "cs_intro_01",
            "CS-Intro-01 (1).MP4": "cs_intro_01",
            "take3 cs_intro_02 final.mov": "cs_intro_02",
            "cs_intro_010.mp4": "cs_intro_010",
            "cs_intro.mp4": "cs_intro",
            "cs_intro_take2.mp4": "cs_intro",
            "xcs_intro_01.mp4": None,
            "cs_intro_011.mp4": "cs_intro",  # longest id that is a whole-token run
            "Knight_walks_down_stairs_f318e556.mp4": None,
            "vo-sample-01.wav": "vo_sample_01",
        }
        for name, want in cases.items():
            self.assertEqual(gi.match_id_in_name(name, self.IDS), want, name)

    def test_scan_skips_partials_hidden_and_underscore(self):
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            for n in ("a_one.mp4", "b.wav", "c.mp4.crdownload", ".DS_Store", "_notes.mp4", "readme.txt"):
                (d / n).write_bytes(b"x")
            (d / "_done").mkdir()
            media, skipped = gi.scan_inbox(d)
            self.assertEqual([p.name for p in media], ["a_one.mp4", "b.wav"])
            self.assertEqual(sorted(p.name for p in skipped), ["c.mp4.crdownload", "readme.txt"])

    def test_newest_duplicate_wins_and_assignment_beats_name(self):
        entries = norm([entry("cs_a_01", "cutscene_shot", scene="cs_a"), entry("sfx_hit_01", "sfx")])
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            old, new, other = d / "cs_a_01.mp4", d / "cs_a_01 (1).mp4", d / "random_name.mp4"
            for i, p in enumerate((old, new, other)):
                p.write_bytes(b"x")
                os.utime(p, (1000 + i * 10, 1000 + i * 10))
            m = gi.match_inbox([old, new, other], entries)
            self.assertEqual(m["chosen"]["cs_a_01"]["file"], new)
            self.assertEqual([s["file"] for s in m["shadowed"]], [old])
            self.assertEqual([u["file"] for u in m["unmatched"]], [other])
            m = gi.match_inbox([old, new, other], entries, assignments={"random_name.mp4": "cs_a_01"})
            self.assertEqual(m["chosen"]["cs_a_01"], {"file": other, "how": "assigned"})
            m = gi.match_inbox([old], entries, assignments={"nope.mp4": "cs_a_01", "cs_a_01.mp4": "missing_id"})
            self.assertEqual(len(m["problems"]), 2)

    def test_audio_file_cannot_fill_a_video_entry(self):
        entries = norm([entry("cs_a_01", "cutscene_shot", scene="cs_a")])
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "cs_a_01.wav"
            f.write_bytes(b"x")
            m = gi.match_inbox([f], entries)
            self.assertEqual(m["chosen"], {})
            self.assertEqual(len(m["problems"]), 1)

    def test_fuzzy_is_a_suggestion_unless_enabled_and_needs_a_clear_winner(self):
        entries = norm([
            entry("cs_a_01", "cutscene_shot", scene="cs_a", order=1, prompt="A lighthouse keeper climbs a spiral staircase at dusk"),
            entry("cs_a_02", "cutscene_shot", scene="cs_a", order=2, prompt="Waves crash against black rocks under a storm"),
            entry("sfx_door_01", "sfx", prompt="A heavy wooden door creaks open"),
        ])
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "Lighthouse_keeper_climbing_stairca__1a2b3c4d.mp4"
            g = Path(td) / "Something_unrelated_entirely_99aabbcc.mp4"
            for p in (f, g):
                p.write_bytes(b"x")
            m = gi.match_inbox([f, g], entries)
            self.assertEqual(m["chosen"], {})
            self.assertEqual({u["file"].name: u["suggestion"] for u in m["unmatched"]}, {f.name: "cs_a_01", g.name: None})
            m = gi.match_inbox([f, g], entries, fuzzy=True)
            self.assertEqual(m["chosen"]["cs_a_01"]["how"], "fuzzy")
            # ambiguous: two entries with the same words -> no pick
            twins = norm([entry("cs_b_01", "cutscene_shot", scene="cs_b", order=1, prompt="lighthouse keeper climbing"),
                          entry("cs_b_02", "cutscene_shot", scene="cs_b", order=2, prompt="lighthouse keeper climbing")])
            self.assertIsNone(gi.fuzzy_pick(f.name, twins, "video"))
            # an audio download is never suggested for a video-only entry
            self.assertIsNone(gi.fuzzy_pick("Lighthouse_keeper_climbing.wav", entries, "audio"))


class GainPlanTests(unittest.TestCase):
    def test_sfx_is_peak_normalised_to_the_ceiling(self):
        p = gi.plan_gain("sfx", peak_db=-10.0, rms_db=-30.0)
        self.assertAlmostEqual(p["gainDb"], gi.lin_to_db(0.78) + 10.0, places=4)
        self.assertFalse(p["limiter"])

    def test_rms_target_respects_peak_ceiling(self):
        ceil = gi.lin_to_db(0.85)
        self.assertAlmostEqual(gi.plan_gain("music", -6.0, -20.0)["gainDb"], ceil + 6.0, places=4)  # wants +5, peak allows +4.59
        quiet = gi.plan_gain("vo", peak_db=-12.0, rms_db=-30.0)  # wants +15, peak allows ~+10.6 -> limiter
        self.assertTrue(quiet["limiter"])
        self.assertAlmostEqual(quiet["gainDb"], 15.0)
        near = gi.plan_gain("vo", peak_db=-2.0, rms_db=-16.0)  # wants +1, peak allows +0.59 -> stay linear
        self.assertFalse(near["limiter"])
        self.assertAlmostEqual(near["gainDb"], ceil + 2.0, places=4)
        loud = gi.plan_gain("music", peak_db=-0.1, rms_db=-9.0)
        self.assertAlmostEqual(loud["gainDb"], -6.0)


class ManifestTests(unittest.TestCase):
    def _tree(self, root: Path):
        files = {
            "assets/video/cutscenes/cs_intro.mp4": b"video-bytes",
            "assets/video/cutscenes/SCENE_01_PROLOGUE_INTRO.mp4": b"prologue",
            "assets/audio/cutscenes/cs_intro.m4a": b"master",
            "assets/audio/sfx/sfx_a.m4a": b"sfx",
            "assets/ui/icon.png": b"png",
            "assets/models/equipment/wpn_99.glb": b"glb",
            "assets/data/thing.json": b"{}",
            "assets/.hidden": b"no",
        }
        for rel, data in files.items():
            p = root / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)

    def test_matches_tools_build_asset_manifest_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "public"
            self._tree(root)
            ref_path = root / "assets" / "ref_manifest.json"
            spec = importlib.util.spec_from_file_location("bam_ref", gi.REPO_ROOT / "tools" / "build_asset_manifest.py")
            bam = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(bam)
            bam.ROOT, bam.PUBLIC_DIR, bam.ASSETS_DIR = Path(td), root, root / "assets"
            bam.MANIFEST_PATH = root / "assets" / "asset_manifest.json"
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(bam.main(), 0)
            reference = bam.MANIFEST_PATH.read_text(encoding="utf-8")
            bam.MANIFEST_PATH.unlink()
            self.assertFalse(ref_path.exists())

            res = gi.write_manifest(root)
            mine = (root / "assets" / "asset_manifest.json").read_text(encoding="utf-8")
            self.assertEqual(mine, reference)
            self.assertTrue(res["wrote"])
            # cutscene films are on-demand media: listed with their hash under onDemand, never precached
            self.assertEqual(res["totalFiles"], 5)
            self.assertEqual(res["onDemandFiles"], 2)
            m = json.loads(mine)
            by = {f["path"]: f for f in m["files"]}
            od = {f["path"]: f for f in m["onDemand"]}
            self.assertNotIn("assets/asset_manifest.json", by)
            self.assertNotIn("assets/.hidden", by)
            self.assertFalse(any(p.startswith("assets/video/") for p in by))
            self.assertEqual(od["assets/video/cutscenes/cs_intro.mp4"]["mime"], "video/mp4")
            self.assertEqual(od["assets/video/cutscenes/cs_intro.mp4"]["hash"], gi.sha256_file(root / "assets/video/cutscenes/cs_intro.mp4")[:16])
            self.assertEqual(m["onDemandBytes"], len(b"video-bytes") + len(b"prologue"))
            self.assertEqual(m["totalBytes"], sum(f["bytes"] for f in m["files"]))
            self.assertEqual(by["assets/audio/sfx/sfx_a.m4a"]["mime"], "audio/mp4")
            self.assertEqual([f["priority"] for f in m["files"]], sorted(f["priority"] for f in m["files"]))

    def test_rewrite_is_idempotent_and_reports_diff(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            self._tree(root)
            first = gi.write_manifest(root)
            again = gi.write_manifest(root)
            self.assertFalse(again["wrote"])
            self.assertEqual(again["packVersion"], first["packVersion"])
            (root / "assets/audio/sfx/sfx_a.m4a").write_bytes(b"sfx-v2")
            (root / "assets/audio/sfx/sfx_b.m4a").write_bytes(b"new")
            (root / "assets/ui/icon.png").unlink()
            third = gi.write_manifest(root)
            self.assertEqual(third["added"], ["assets/audio/sfx/sfx_b.m4a"])
            self.assertEqual(third["changed"], ["assets/audio/sfx/sfx_a.m4a"])
            self.assertEqual(third["removed"], ["assets/ui/icon.png"])
            self.assertNotEqual(third["packVersion"], first["packVersion"])


class StateTests(unittest.TestCase):
    def test_status_tracks_recipe_and_outputs(self):
        entries = norm([entry("sfx_a_01", "sfx"), entry("cs_a_01", "cutscene_shot", scene="cs_a", order=1),
                        entry("cs_a_02", "cutscene_shot", scene="cs_a", order=2)])
        scenes = gi.scenes_of(entries)
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            state = {"entries": {}, "scenes": {}}
            self.assertEqual(gi.entry_status(entries[0], state, root, scenes), "missing")
            out = root / entries[0]["dest"]
            out.parent.mkdir(parents=True)
            out.write_bytes(b"12345")
            state["entries"]["sfx_a_01"] = {"sourceSha256": "s", "recipe": gi.recipe_fingerprint(entries[0]),
                                            "outputs": [{"path": entries[0]["dest"], "bytes": 5, "sha256": "x"}]}
            self.assertEqual(gi.entry_status(entries[0], state, root, scenes), "done")
            changed = dict(entries[0], durationSec=9.0)
            self.assertEqual(gi.entry_status(changed, state, root, scenes), "missing")  # recipe edit -> redo
            out.unlink()
            self.assertEqual(gi.entry_status(entries[0], state, root, scenes), "missing")  # output deleted -> redo

            state["entries"]["cs_a_01"] = {"sourceSha256": "a", "recipe": gi.recipe_fingerprint(entries[1])}
            self.assertEqual(gi.entry_status(entries[1], state, root, scenes), "staged")
            self.assertIsNone(gi.scene_fingerprint(scenes["cs_a"], state))
            state["entries"]["cs_a_02"] = {"sourceSha256": "b", "recipe": gi.recipe_fingerprint(entries[2])}
            fp1 = gi.scene_fingerprint(scenes["cs_a"], state, codec="h264")
            state["entries"]["cs_a_02"]["sourceSha256"] = "c"
            self.assertNotEqual(fp1, gi.scene_fingerprint(scenes["cs_a"], state, codec="h264"))
            self.assertNotEqual(gi.scene_fingerprint(scenes["cs_a"], state, codec="hevc"),
                                gi.scene_fingerprint(scenes["cs_a"], state, codec="h264"))

    def test_work_dir_stays_out_of_assets(self):
        self.assertEqual(gi.work_dir_for(gi.DEFAULT_OUT_ROOT), gi.DEFAULT_WORK_DIR)
        self.assertEqual(gi.work_dir_for(Path("/tmp/x")), Path("/tmp/x/_google_import"))


def _ffmpeg(*args):
    subprocess.run(["ffmpeg", "-y", "-v", "error", *args], check=True)


@unittest.skipUnless(HAVE_FFMPEG, "ffmpeg/ffprobe not installed")
class EndToEndTests(unittest.TestCase):
    """Synthetic sources only (lavfi), so nothing here touches public/ or real downloads."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="gi_e2e_"))
        cls.inbox, cls.out = cls.tmp / "inbox", cls.tmp / "out"
        cls.inbox.mkdir()
        # Two "Veo-like" shots at a non-game size/rate (1920x1080, 48 kHz), one silent "shot", a line with padded
        # silence (lavfi sine is -18 dBFS before the volume filter, so the line sits at -30 dBFS), a quiet sfx and
        # a music bed.
        _ffmpeg("-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=24:d=3", "-f", "lavfi", "-i", "sine=f=220:r=48000:d=3",
                "-af", "volume=+6dB", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac",
                str(cls.inbox / "cs_t_01.mp4"))
        _ffmpeg("-f", "lavfi", "-i", "smptebars=s=1280x720:r=30:d=2", "-c:v", "libx264", "-preset", "ultrafast",
                "-pix_fmt", "yuv420p", str(cls.inbox / "Flow export cs_t_02 (1).mp4"))
        _ffmpeg("-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono:d=0.8", "-f", "lavfi", "-i", "sine=f=180:r=48000:d=1.5",
                "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono:d=0.7",
                "-filter_complex", "[1:a]volume=-12dB[t];[0:a][t][2:a]concat=n=3:v=0:a=1", str(cls.inbox / "vo_t_01.wav"))
        _ffmpeg("-f", "lavfi", "-i", "anoisesrc=d=0.4:c=white:a=0.05:r=44100:seed=7", str(cls.inbox / "sfx_t_01.wav"))
        _ffmpeg("-f", "lavfi", "-i", "sine=f=110:r=44100:d=6", "-af", "volume=+3dB", str(cls.inbox / "music_t_01.mp3"))
        (cls.inbox / "still_downloading.mp4.crdownload").write_bytes(b"partial")
        cls.shotlist = cls.tmp / "shotlist.json"
        cls.shotlist.write_text(json.dumps({"entries": [
            entry("cs_t_01", "cutscene_shot", scene="cs_t", order=1, durationSec=2.0, startSec=0.5,
                  subtitle={"s": "Renn", "e": "Steer for the light."}),
            entry("cs_t_02", "cutscene_shot", scene="cs_t", order=2, durationSec=1.5),
            entry("vo_t_01", "vo", durationSec=1.5, speaker="HERO_PILOT", text="Steer for the light.", subtitle="",
                  direction="dry, exact"),
            entry("sfx_t_01", "sfx", durationSec=0.4, mixer={"bus": "ui"}),
            entry("music_t_01", "music", durationSec=5.0, loopCrossfadeSec=1.0, trackTitle="Test Bed", bpm=72),
            entry("sfx_never_made", "sfx", durationSec=1.0),
        ], "scenes": {"cs_t": {"chapterTitle": "TEST SCENE", "chapterSubtitle": "A SYNTHETIC CHAPTER", "musicTrack": "music_t_01",
                               "trigger": {"type": "PRE_FIGHT", "nodeId": "NODE_05"}}}}))
        cls.argv = ["--shotlist", str(cls.shotlist), "--inbox", str(cls.inbox), "--out-root", str(cls.out)]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def _run(self, *extra):
        args = ingest.parse_args(self.argv + list(extra))
        entries, _w = gi.load_shotlist(args.shotlist)
        return ingest.run_once(args, entries)

    def test_1_dry_run_writes_nothing(self):
        rep = self._run("--dry-run")
        self.assertEqual(rep["errors"], [])
        self.assertFalse(self.out.exists())
        acts = {a["id"]: a["action"] for a in rep["actions"]}
        self.assertEqual(acts, {"cs_t_01": "would-stage", "cs_t_02": "would-stage", "vo_t_01": "would-ingest",
                                "sfx_t_01": "would-ingest", "music_t_01": "would-ingest", "cs_t": "would-build"})
        build = next(a for a in rep["actions"] if a["id"] == "cs_t")
        self.assertEqual(build["shotDurationsSec"], [2.0, 1.5])
        self.assertIn("assets/audio/cutscenes/cs_t.m4a", rep["manifest"]["wouldTouch"])
        self.assertIn({"section": "cutscenes", "id": "cs_t"}, rep["registry"]["wouldRegister"])

    def test_2_real_run_meets_the_game_contracts(self):
        rep = self._run()
        self.assertEqual(rep["errors"], [])
        mp4 = self.out / "assets/video/cutscenes/cs_t.mp4"
        master = self.out / "assets/audio/cutscenes/cs_t.m4a"
        v = gi.probe(mp4)
        self.assertEqual((v["video"]["width"], v["video"]["height"]), (1280, 720))
        self.assertEqual((v["video"]["codec"], v["video"]["profile"], v["video"]["pixFmt"], v["video"]["tag"]),
                         ("h264", "High", "yuv420p", "avc1"))
        self.assertEqual(v["video"]["level"], 31)
        self.assertAlmostEqual(v["video"]["fps"], 24.0)
        self.assertEqual(v["video"]["frames"], 84)  # 48 + 36 frames
        self.assertAlmostEqual(v["video"]["durationSec"], 3.5, places=2)
        self.assertEqual((v["audio"]["codec"], v["audio"]["profile"], v["audio"]["sampleRate"], v["audio"]["channels"]),
                         ("aac", "LC", 44100, 2))
        self.assertTrue(gi.moov_before_mdat(mp4))
        self.assertAlmostEqual(gi.probe(master)["durationSec"], 3.5, places=1)
        self.assertLessEqual(gi.measure_levels(master)["peakDb"], gi.lin_to_db(0.83) + 0.01)

        for rel, kind in (("assets/audio/vo/vo_t_01.m4a", "vo"), ("assets/audio/sfx/sfx_t_01.m4a", "sfx"),
                          ("assets/audio/music/music_t_01.m4a", "music")):
            p = self.out / rel
            a = gi.probe(p)["audio"]
            self.assertEqual((a["codec"], a["profile"], a["sampleRate"], a["channels"]), ("aac", "LC", 44100, 2), rel)
            self.assertTrue(gi.moov_before_mdat(p), rel)
            lv = gi.measure_levels(p)
            self.assertLessEqual(lv["peakDb"], gi.lin_to_db(gi.AUDIO_SPEC[kind]["peakCeiling"]) + 0.01, rel)
        vo = self.out / "assets/audio/vo/vo_t_01.m4a"
        self.assertAlmostEqual(gi.probe(vo)["durationSec"], 1.56, delta=0.12)  # 3.0 s in, silence trimmed
        self.assertAlmostEqual(gi.measure_levels(vo, -42.0)["rmsDb"], -15.0, delta=1.6)
        sfx_lv = gi.measure_levels(self.out / "assets/audio/sfx/sfx_t_01.m4a")
        self.assertGreater(sfx_lv["peakDb"], gi.lin_to_db(0.78) - 1.5)  # was ~-26 dBFS, now near the ceiling
        music = self.out / "assets/audio/music/music_t_01.m4a"
        self.assertAlmostEqual(gi.probe(music)["durationSec"], 5.0, delta=0.12)  # 6 s minus the 1 s loop crossfade
        self.assertAlmostEqual(gi.measure_levels(music)["rmsDb"], -15.0, delta=1.6)

        manifest = json.loads((self.out / "assets/asset_manifest.json").read_text())
        paths = {f["path"]: f for f in manifest["files"]}
        self.assertEqual(sorted(paths), [
            "assets/audio/cutscenes/cs_t.m4a", "assets/audio/music/music_t_01.m4a", "assets/audio/sfx/sfx_t_01.m4a",
            "assets/audio/vo/vo_t_01.m4a", "assets/data/media_registry.json"])
        streamed = {f["path"]: f for f in manifest["onDemand"]}
        self.assertEqual(sorted(streamed), ["assets/video/cutscenes/cs_t.mp4"])
        self.assertEqual(streamed["assets/video/cutscenes/cs_t.mp4"]["hash"], gi.sha256_file(mp4)[:16])
        # Everything that arrived is registered, with measured durations, so the game can play it with no code edit.
        reg = json.loads((self.out / gi.REGISTRY_REL).read_text())
        self.assertTrue(rep["registry"]["created"])
        self.assertEqual({(c["section"], c["id"], c["action"]) for c in rep["registry"]["changes"]},
                         {("cutscenes", "cs_t", "added"), ("voiceLines", "vo_t_01", "added"),
                          ("sfx", "sfx_t_01", "added"), ("music", "music_t_01", "added")})
        cs = reg["cutscenes"]["cs_t"]
        self.assertEqual(cs["video"], {"file": "assets/video/cutscenes/cs_t.mp4", "masterAudio": "assets/audio/cutscenes/cs_t.m4a",
                                       "nativeAudio": True, "durationSec": 3.5})
        self.assertEqual([s["durationSec"] for s in cs["shots"]], [2.0, 1.5])
        self.assertEqual(cs["shots"][0]["subtitle"], {"s": "Renn", "e": "Steer for the light."})
        self.assertEqual(cs["shots"][1]["subtitle"], {"e": ""})
        self.assertEqual(cs["plate"], {"chapterTitle": "TEST SCENE", "chapterSubtitle": "A SYNTHETIC CHAPTER"})
        self.assertEqual(cs["trigger"], {"type": "PRE_FIGHT", "nodeId": "NODE_05"})
        self.assertEqual(cs["spec"]["id"], "cs_t")
        self.assertEqual(cs["spec"]["nodeId"], "NODE_05")
        self.assertEqual([b["durationSec"] for b in cs["spec"]["beats"]], [2.0, 1.5])
        self.assertNotIn("cs_t", reg["cutsceneOrder"])  # directed story order is never changed by ingest
        vo_row = reg["voiceLines"]["vo_t_01"]
        self.assertEqual((vo_row["speakerProfileId"], vo_row["cantText"], vo_row["englishSubtitle"], vo_row["file"]),
                         ("HERO_PILOT", "Steer for the light.", "", "assets/audio/vo/vo_t_01.m4a"))
        vo_len = gi.probe(vo)["durationSec"]
        self.assertAlmostEqual(vo_row["durationSec"], vo_len + gi.VO_DURATION_PAD_SEC, delta=0.011)
        self.assertEqual(reg["music"]["music_t_01"], {"id": "music_t_01", "title": "Test Bed", "bpm": 72, "loop": True,
                                                      "url": "assets/audio/music/music_t_01.m4a", "baseHz": gi.DEFAULT_MUSIC_BASE_HZ})
        self.assertEqual(reg["sfx"]["sfx_t_01"], {**gi.DEFAULT_SFX_ROW, "bus": "ui"})
        self.assertNotIn("sfx_never_made", reg["sfx"])
        self.assertEqual(rep["wiring"], [])  # the scene has a story trigger and the music is named by the scene
        self.assertFalse(list((self.out / "_google_import").glob("tmp_*")))

    def test_3_rerun_is_a_no_op_and_status_reports_the_gap(self):
        before = {p: p.stat().st_mtime_ns for p in (self.out / "assets").rglob("*") if p.is_file()}
        rep = self._run()
        self.assertEqual(rep["errors"], [])
        self.assertEqual({a["action"] for a in rep["actions"]}, {"skip"})
        self.assertIsNone(rep["manifest"])
        self.assertIsNone(rep["registry"])
        self.assertEqual(before, {p: p.stat().st_mtime_ns for p in (self.out / "assets").rglob("*") if p.is_file()})

        entries, _w = gi.load_shotlist(self.shotlist)
        info = status.collect(entries, self.inbox, self.out)
        by = {r["id"]: r["status"] for r in info["entries"]}
        self.assertEqual(by, {"cs_t_01": "done", "cs_t_02": "done", "vo_t_01": "done", "sfx_t_01": "done",
                              "music_t_01": "done", "sfx_never_made": "missing"})
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = status.main(self.argv + ["--next", "5", "--check"])
        self.assertEqual(rc, 1)
        self.assertIn("sfx_never_made", buf.getvalue())
        self.assertNotIn("== vo_t_01", buf.getvalue())

    def test_4_replacing_one_shot_rebuilds_only_its_scene(self):
        vo = self.out / "assets/audio/vo/vo_t_01.m4a"
        mp4 = self.out / "assets/video/cutscenes/cs_t.mp4"
        vo_before, mp4_before = gi.sha256_file(vo), gi.sha256_file(mp4)
        _ffmpeg("-f", "lavfi", "-i", "testsrc=s=1280x720:r=24:d=2", "-c:v", "libx264", "-preset", "ultrafast",
                "-pix_fmt", "yuv420p", str(self.inbox / "cs_t_02_take2.mp4"))
        rep = self._run()
        self.assertEqual(rep["errors"], [])
        acts = {a["id"]: a["action"] for a in rep["actions"]}
        self.assertEqual(acts["cs_t_02"], "staged")
        self.assertEqual(acts["cs_t"], "built")
        self.assertEqual(acts["vo_t_01"], "skip")
        self.assertEqual(gi.sha256_file(vo), vo_before)
        self.assertNotEqual(gi.sha256_file(mp4), mp4_before)
        self.assertEqual(rep["manifest"]["added"], [])
        self.assertIn("assets/video/cutscenes/cs_t.mp4", rep["manifest"]["changed"])

    def test_5_too_short_clip_is_an_error_not_a_stretched_shot(self):
        with tempfile.TemporaryDirectory() as td:
            inbox = Path(td) / "inbox"
            inbox.mkdir()
            shutil.copy(self.inbox / "Flow export cs_t_02 (1).mp4", inbox / "cs_long_01.mp4")
            sl = Path(td) / "sl.json"
            sl.write_text(json.dumps({"entries": [entry("cs_long_01", "cutscene_shot", scene="cs_long", durationSec=8.0)]}))
            args = ingest.parse_args(["--shotlist", str(sl), "--inbox", str(inbox), "--out-root", str(Path(td) / "out"), "--dry-run"])
            rep = ingest.run_once(args, gi.load_shotlist(sl)[0])
            self.assertEqual(len(rep["errors"]), 1)
            self.assertIn("allowShort", rep["errors"][0])


def _sha(p: Path) -> str:
    return gi.sha256_file(p)


@unittest.skipUnless(HAVE_FFMPEG, "ffmpeg/ffprobe not installed")
class MasterModeTests(unittest.TestCase):
    """`ingest.py --masters`: finished scene films + beats.json installed without re-cutting (synthetic fixtures)."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="gi_masters_"))
        cls.masters, cls.out = cls.tmp / "cutscene_masters", cls.tmp / "out"
        cls.masters.mkdir()
        (cls.out / "assets" / "data").mkdir(parents=True)
        reg = gi.empty_registry()
        reg["voiceLines"]["vo_t_old"] = {"id": "vo_t_old", "speakerProfileId": "HERO_PILOT", "cantText": "Old line.",
                                         "englishSubtitle": "", "durationSec": 1.0, "file": "assets/audio/vo/vo_t_old.m4a"}
        reg["cutscenes"]["SCENE_T_OLD"] = {
            "id": "SCENE_T_OLD", "plate": {"chapterTitle": "OLD SCENE", "chapterSubtitle": "KEPT"}, "video": None, "shots": None,
            "cantBeatIndex": None, "audioTransition": dict(gi.DEFAULT_TRANSITION), "trigger": {"type": "ENGINE"},
            "spec": {"id": "SCENE_T_OLD", "nodeId": "NODE_00", "chapterTitle": "OLD SCENE", "chapterSubtitle": "KEPT",
                     "musicTrack": None, "titleCard": None, "beats": [
                         {"kind": "camera_crane", "durationSec": 1.0, "eyeFrom": [1, 2, 3], "eyeTo": [1, 2, 2], "lookAt": [0, 1, 0], "fov": 40},
                         {"kind": "dialogue", "voiceLineId": "vo_t_old", "anim": "Renn_Speak", "eyeFrom": [0, 2, 3],
                          "eyeTo": [0, 2, 2], "lookAt": [0, 1, 0], "fov": 36}]}}
        gi.write_registry(cls.out, reg)
        # SCENE_T_NEW: a film in the wrong format (640x360, 30 fps, 48 kHz mono audio) -> transcoded
        _ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3", "-f", "lavfi", "-i", "sine=f=330:r=48000:d=3",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-ac", "1", "-c:a", "aac",
                str(cls.masters / "SCENE_T_NEW.mp4"))
        (cls.masters / "SCENE_T_NEW.beats.json").write_text(json.dumps({
            "id": "SCENE_T_NEW", "generatedBy": "tools/cutscene_edit/assemble.py", "edl": "edl/SCENE_T_NEW.json",
            "video": {"durationSec": 3.0}, "incomplete": False, "cantBeatIndex": 1,
            "plate": {"chapterTitle": "NEW SCENE", "chapterSubtitle": "A MASTER"},
            "trigger": {"type": "PRE_FIGHT", "nodeId": "NODE_05"},
            "shots": [{"durationSec": 1.2, "subtitle": {"e": ""}, "title": "open"},
                      {"durationSec": 1.8, "subtitle": {"s": "Renn", "e": "Start again.", "c": "Esk."}, "title": "line"}],
            "cuts": [1.2, 1.8], "cutPointsSec": [1.2],
            "subtitleCues": [{"atSec": 0.0, "e": ""}, {"atSec": 1.5, "s": "Renn", "e": "Start again.", "c": "Esk."},
                             {"atSec": 2.7, "e": ""}]}))
        # SCENE_T_OLD: already in the game's format (1280x720, 24 fps, H.264, AAC 44.1k stereo) + separate master m4a
        _ffmpeg("-f", "lavfi", "-i", "color=c=0x203040:s=1280x720:r=24:d=2.5", "-f", "lavfi", "-i", "sine=f=220:r=44100:d=2.5",
                "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-b:v", "400k", "-ac", "2", "-c:a", "aac",
                "-movflags", "+faststart", str(cls.masters / "SCENE_T_OLD.mp4"))
        _ffmpeg("-f", "lavfi", "-i", "sine=f=220:r=44100:d=2.5", "-af", "volume=-8dB", "-ac", "2", "-c:a", "aac", "-b:a", "192k",
                str(cls.masters / "SCENE_T_OLD.m4a"))
        (cls.masters / "SCENE_T_OLD.beats.json").write_text(json.dumps({
            "id": "SCENE_T_OLD", "incomplete": False, "cantBeatIndex": None,
            "shots": [{"durationSec": 0.75, "subtitle": {"e": ""}}, {"durationSec": 1.0, "subtitle": {"e": ""}},
                      {"durationSec": 0.75, "subtitle": {"s": "Renn", "e": "Old line."}}],
            "cuts": [0.75, 1.0, 0.75], "cutPointsSec": [0.75, 1.75]}))
        # SCENE_T_HALF: the assembler flagged it incomplete -> refused
        shutil.copyfile(cls.masters / "SCENE_T_OLD.mp4", cls.masters / "SCENE_T_HALF.mp4")
        (cls.masters / "SCENE_T_HALF.beats.json").write_text(json.dumps({
            "id": "SCENE_T_HALF", "incomplete": True, "shots": [{"durationSec": 2.5, "subtitle": {"e": ""}}]}))
        cls.before = {p.name: _sha(p) for p in cls.masters.iterdir()}

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def _run(self, *extra):
        args = ingest.parse_args(["--out-root", str(self.out), "--masters", str(self.masters), *extra])
        return gm.run_masters(args)

    def test_1_dry_run_writes_nothing(self):
        rep = self._run("--dry-run")
        acts = {a["id"]: a for a in rep["actions"]}
        self.assertEqual(acts["SCENE_T_NEW"]["action"], "would-install")
        self.assertTrue(acts["SCENE_T_NEW"]["transcode"])
        self.assertEqual(acts["SCENE_T_OLD"]["transcode"], [])
        self.assertFalse((self.out / "assets" / "video").exists())
        self.assertTrue(any("SCENE_T_HALF" in e and "incomplete" in e for e in rep["errors"]))

    def test_2_install_meets_the_game_contracts(self):
        rep = self._run("--scene", "SCENE_T_NEW", "--scene", "SCENE_T_OLD")
        self.assertEqual(rep["errors"], [])
        acts = {a["id"]: a for a in rep["actions"]}
        self.assertEqual(acts["SCENE_T_NEW"]["action"], "installed")
        self.assertTrue(acts["SCENE_T_NEW"]["transcode"])  # wrong size / rate -> transcoded
        self.assertEqual(acts["SCENE_T_OLD"]["transcode"], [])  # already compliant -> copied, not re-encoded
        for scene, dur, fps in (("SCENE_T_NEW", 3.0, 30), ("SCENE_T_OLD", 2.5, 24)):
            mp4 = self.out / "assets" / "video" / "cutscenes" / f"{scene}.mp4"
            m4a = self.out / "assets" / "audio" / "cutscenes" / f"{scene}.m4a"
            info = gi.probe(mp4)
            v, a = info["video"], info["audio"]
            self.assertEqual((v["codec"], v["width"], v["height"], v["pixFmt"]), ("h264", 1280, 720, "yuv420p"))
            self.assertAlmostEqual(v["fps"], fps, places=2)
            self.assertAlmostEqual(v["durationSec"], dur, delta=0.05)  # not re-cut
            self.assertEqual((a["codec"], a["sampleRate"], a["channels"]), ("aac", 44100, 2))
            self.assertTrue(gi.moov_before_mdat(mp4))
            ma = gi.probe(m4a)
            self.assertAlmostEqual(ma["durationSec"], v["durationSec"], delta=0.06)
            self.assertLessEqual(gi.measure_levels(m4a)["peakDb"], gi.lin_to_db(gi.AUDIO_SPEC["cutscene_master"]["peakCeiling"]) + 0.01)
        reg = json.loads((self.out / gi.REGISTRY_REL).read_text())
        new = reg["cutscenes"]["SCENE_T_NEW"]
        self.assertEqual(new["video"]["file"], "assets/video/cutscenes/SCENE_T_NEW.mp4")
        self.assertTrue(new["video"]["nativeAudio"])
        self.assertEqual(new["shots"], [{"durationSec": 1.2, "subtitle": {"e": ""}},
                                        {"durationSec": 1.8, "subtitle": {"s": "Renn", "e": "Start again.", "c": "Esk."}}])
        self.assertEqual(new["subtitleCues"][1], {"atSec": 1.5, "s": "Renn", "e": "Start again.", "c": "Esk."})
        self.assertEqual(new["cuts"], [1.2, 1.8])
        self.assertEqual(new["cantBeatIndex"], 1)
        self.assertEqual(new["trigger"], {"type": "PRE_FIGHT", "nodeId": "NODE_05"})
        self.assertEqual(new["plate"]["chapterTitle"], "NEW SCENE")
        self.assertEqual(new["master"]["generatedBy"], "tools/cutscene_edit/assemble.py")
        self.assertEqual([b["durationSec"] for b in new["spec"]["beats"]], [1.2, 1.8])
        old = reg["cutscenes"]["SCENE_T_OLD"]
        self.assertEqual(old["plate"]["chapterTitle"], "OLD SCENE")  # kept: beats.json gave no plate
        self.assertEqual(old["trigger"], {"type": "ENGINE"})
        # 2 staged beats vs 3 master beats: re-laid as 3 staging beats reusing the old cameras, durations from the master
        self.assertEqual([b["kind"] for b in old["spec"]["beats"]], ["action", "action", "action"])
        self.assertEqual([b["durationSec"] for b in old["spec"]["beats"]], [0.75, 1.0, 0.75])
        self.assertEqual(old["spec"]["beats"][0]["eyeFrom"], [1, 2, 3])
        self.assertTrue(any("vo_t_old" in w for w in acts["SCENE_T_OLD"]["warnings"]))
        man = json.loads((self.out / "assets" / "asset_manifest.json").read_text())
        self.assertIn("assets/video/cutscenes/SCENE_T_NEW.mp4", {f["path"] for f in man["onDemand"]})
        self.assertNotIn("assets/video/cutscenes/SCENE_T_NEW.mp4", {f["path"] for f in man["files"]})
        # the masters folder is only read
        self.assertEqual({p.name: _sha(p) for p in self.masters.iterdir()}, self.before)

    def test_3_rerun_is_a_no_op_and_raw_shots_never_overwrite_a_master(self):
        rep = self._run("--scene", "SCENE_T_NEW", "--scene", "SCENE_T_OLD")
        self.assertEqual({a["action"] for a in rep["actions"]}, {"skip"})
        self.assertIsNone(rep["registry"])
        self.assertIsNone(rep["manifest"])
        reg = json.loads((self.out / gi.REGISTRY_REL).read_text())
        self.assertTrue(gi.scene_film_is_master("SCENE_T_NEW", {}, reg["cutscenes"]["SCENE_T_NEW"]))
        self.assertTrue(gi.scene_film_is_master("SCENE_X", {"film": "master"}, None))
        self.assertFalse(gi.scene_film_is_master("SCENE_X", {}, {"video": {"file": "x.mp4"}}))
        # a raw-shot scene of the same id does not replace the master's row
        shots = norm([entry("SCENE_T_NEW_shot01", "cutscene_shot", scene="SCENE_T_NEW", order=1, durationSec=1.0)])
        state = {"entries": {}, "scenes": {"SCENE_T_NEW": {"outputs": [{"path": "x"}], "shotDurationsSec": [1.0], "durationSec": 1.0}}}
        after, changes = gi.plan_registry_updates(reg, shots, {}, state)
        self.assertEqual(changes, [])
        self.assertEqual(after["cutscenes"]["SCENE_T_NEW"], reg["cutscenes"]["SCENE_T_NEW"])

    def test_4_bad_beats_json_is_refused(self):
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            shutil.copyfile(self.masters / "SCENE_T_OLD.mp4", d / "SCENE_T_BAD.mp4")
            (d / "SCENE_T_BAD.beats.json").write_text(json.dumps({"id": "SCENE_T_BAD", "shots": [{"durationSec": 9.0}]}))
            args = ingest.parse_args(["--out-root", str(Path(td) / "out"), "--masters", str(d)])
            (Path(td) / "out" / "assets").mkdir(parents=True)
            rep = gm.run_masters(args)
            self.assertEqual(len(rep["errors"]), 1)
            self.assertIn("add up to", rep["errors"][0])
            self.assertFalse((Path(td) / "out" / "assets" / "video").exists())

    def test_5_default_masters_dir_is_the_main_checkout_build_folder(self):
        self.assertEqual(gm.default_masters_dir().parts[-2:], ("build", "cutscene_masters"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
