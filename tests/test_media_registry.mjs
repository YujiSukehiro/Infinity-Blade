// Media registry: one JSON file lists every cutscene, voice line, music track and sound effect; the game's
// tables are built from it at load, and tools/google_import/ingest.py can add an id that then plays with no
// edit to public/js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  MEDIA_REGISTRY,
  MEDIA_REGISTRY_PATH,
  buildCutscenePlayerTables,
  findTriggeredCutsceneIds,
  getAllCutsceneIds,
  getMediaCounts,
  listRegistryMediaFiles,
  validateMediaRegistry,
} from '../public/js/data/media_registry.js';
import { CUTSCENES, FOE_TAUNT_VOICE_IDS, VOICE_LINES, VOICE_PROFILES } from '../public/js/data/dialogue_skerrant.js';
import {
  CANONICAL_CHAPTER_PLATES,
  CINEMA_AUDIO_TRANSITIONS,
  NATIVE_AUDIO_VIDEO_SCENES,
  IN_ENGINE_CUTSCENE_SCENES,
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
  resolveCinemaVideoSceneId,
} from '../public/js/ui/cutscene_player.js';
import {
  ALL_18_CUTSCENE_IDS,
  ALL_CUTSCENE_IDS,
  TOTAL_CANONICAL_CUTSCENE_BEATS,
  compileCinemaVideoBeatSchedule,
  resolveCinemaCutsceneVideoPath,
} from '../public/js/game/cutscene_director.js';
import { GAME_MUSIC_TRACKS, GAME_SFX_MANIFEST } from '../public/js/audio/webaudio_mixer.js';
import { MEDIA_COUNTS, MEDIA_REGISTRY_JSON } from './helpers/media_counts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

test('1. media_registry.json is valid, complete on disk, precached, and the JS tables are built from it', () => {
  assert.deepEqual(validateMediaRegistry(MEDIA_REGISTRY_JSON), []);
  assert.deepEqual(JSON.parse(JSON.stringify(MEDIA_REGISTRY)), MEDIA_REGISTRY_JSON, 'the loaded registry is the file');
  assert.deepEqual({ ...getMediaCounts() }, { ...MEDIA_COUNTS });

  // every file the registry names exists, and every media file on disk is named by the registry
  const listed = listRegistryMediaFiles();
  for (const rel of listed) assert.ok(fs.existsSync(path.join(PUBLIC_DIR, rel)), `registry names a missing file: ${rel}`);
  const p = MEDIA_REGISTRY_JSON.paths;
  for (const dir of [p.video, p.cutsceneMasterAudio, p.vo, p.sfx, p.music]) {
    for (const name of fs.readdirSync(path.join(PUBLIC_DIR, dir))) {
      if (name.startsWith('.')) continue;
      assert.ok(listed.includes(`${dir}/${name}`), `${dir}/${name} is on disk but not in the media registry`);
    }
  }

  // tables: same ids, same order, same values as the registry rows
  assert.deepEqual(Object.keys(CUTSCENES), getAllCutsceneIds());
  assert.deepEqual([...ALL_18_CUTSCENE_IDS], MEDIA_REGISTRY_JSON.cutsceneOrder);
  assert.deepEqual([...ALL_CUTSCENE_IDS], getAllCutsceneIds());
  assert.equal(TOTAL_CANONICAL_CUTSCENE_BEATS, MEDIA_COUNTS.directedCutsceneBeats);
  for (const [id, cs] of Object.entries(MEDIA_REGISTRY_JSON.cutscenes)) {
    assert.deepEqual(JSON.parse(JSON.stringify(CUTSCENES[id])), cs.spec, `CUTSCENES.${id}`);
    assert.deepEqual({ ...CANONICAL_CHAPTER_PLATES[id] }, cs.plate, `plate ${id}`);
    assert.equal(NATIVE_AUDIO_VIDEO_SCENES.has(id), Boolean(cs.video?.nativeAudio), `nativeAudio ${id}`);
    assert.deepEqual({ ...CINEMA_AUDIO_TRANSITIONS[id] }, cs.audioTransition, `audioTransition ${id}`);
    assert.deepEqual(VEO_CINEMA_BEAT_DURATIONS[id] ?? null, cs.shots ? cs.shots.map((s) => s.durationSec) : null, `shots ${id}`);
    assert.deepEqual(VEO_CINEMA_SUBTITLES[id] ?? null, cs.shots ? cs.shots.map((s) => s.subtitle) : null, `subtitles ${id}`);
    assert.equal(VEO_CINEMA_VIDEO_DURATIONS[id] ?? null, cs.video?.durationSec ?? null, `video duration ${id}`);
    assert.equal(resolveCinemaVideoSceneId(id), id);
    // `video: null` = no film yet (in-engine staging): no path, not native, no film-timed beats
    assert.equal(resolveCinemaCutsceneVideoPath(id), cs.video === null ? null : cs.video.file);
    assert.equal(IN_ENGINE_CUTSCENE_SCENES.has(id), cs.video === null, `in-engine ${id}`);
  }
  for (const [alias, target] of Object.entries(MEDIA_REGISTRY_JSON.cutsceneAliases)) {
    assert.equal(resolveCinemaVideoSceneId(alias), target, `alias ${alias}`);
  }
  assert.deepEqual(Object.keys(VOICE_LINES), Object.keys(MEDIA_REGISTRY_JSON.voiceLines));
  for (const [id, row] of Object.entries(MEDIA_REGISTRY_JSON.voiceLines)) {
    const vl = VOICE_LINES[id];
    assert.equal(vl.audioPath, row.file);
    assert.equal(vl.durationSec, row.durationSec);
    assert.equal(vl.cantText, row.cantText);
    assert.equal(vl.englishSubtitle, row.englishSubtitle);
    assert.equal(vl.speakerProfileId, row.speakerProfileId);
    assert.ok(VOICE_PROFILES[row.speakerProfileId], `${id}: unknown speaker profile ${row.speakerProfileId}`);
    assert.ok(Array.isArray(vl.klattCues));
  }
  assert.deepEqual([...FOE_TAUNT_VOICE_IDS], MEDIA_REGISTRY_JSON.foeTauntVoiceIds);
  assert.deepEqual(JSON.parse(JSON.stringify(GAME_MUSIC_TRACKS)), MEDIA_REGISTRY_JSON.music);
  assert.deepEqual(JSON.parse(JSON.stringify(GAME_SFX_MANIFEST)), MEDIA_REGISTRY_JSON.sfx);

  // loaded at boot from the same origin, precached with the shell, and tracked by the offline asset manifest
  const sw = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  assert.ok(sw.includes(`"./${MEDIA_REGISTRY_PATH}"`), 'sw.js must precache the media registry');
  assert.ok(sw.includes('"./js/data/media_registry.js"'), 'sw.js must precache the registry loader');
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'assets/asset_manifest.json'), 'utf8'));
  assert.ok(manifest.files.some((f) => f.path === MEDIA_REGISTRY_PATH), 'asset_manifest.json must list the media registry');

  // the derived catalog is current
  const sync = spawnSync(process.execPath, [path.join(ROOT, 'tools/media_registry/sync_catalogs.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(sync.status, 0, `sync_catalogs --check failed:\n${sync.stdout}\n${sync.stderr}`);
});

test('2. validateMediaRegistry rejects the mistakes that would break playback', () => {
  const clone = () => JSON.parse(JSON.stringify(MEDIA_REGISTRY_JSON));
  const firstId = MEDIA_REGISTRY_JSON.cutsceneOrder[0];
  const cases = [
    [(r) => { r.schemaVersion = 99; }, /schemaVersion/],
    [(r) => { r.cutsceneOrder.push('SCENE_NOPE'); }, /SCENE_NOPE/],
    [(r) => { r.cutscenes[firstId].spec.beats = []; }, /non-empty/],
    [(r) => { r.cutscenes[firstId].shots = [{ durationSec: 0 }]; }, /durationSec > 0/],
    [(r) => { r.cutscenes[firstId].trigger = { type: 'PRE_FIGHT' }; }, /needs nodeId/],
    [(r) => { r.cutscenes[firstId].trigger = { type: 'SOMETIMES' }; }, /unknown trigger/],
    [(r) => { r.cutscenes[firstId].spec.beats[0].voiceLineId = 'vo_nope'; }, /vo_nope/],
    [(r) => { delete r.voiceLines[Object.keys(r.voiceLines)[0]].durationSec; }, /durationSec must be > 0/],
    [(r) => { r.music[Object.keys(r.music)[0]].url = ''; }, /url is required/],
    [(r) => { r.cutscenes[firstId].video = null; r.cutscenes[firstId].shots = [{ durationSec: 1 }]; }, /without a film cannot have shots/],
    [(r) => { r.cutscenes[firstId].video = 'film.mp4'; }, /video must be an object or null/],
  ];
  for (const [mutate, re] of cases) {
    const reg = clone();
    mutate(reg);
    const problems = validateMediaRegistry(reg);
    assert.ok(problems.some((m) => re.test(m)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);
  }
  const tables = buildCutscenePlayerTables(MEDIA_REGISTRY_JSON);
  assert.equal(tables.nativeAudio.length, MEDIA_COUNTS.nativeAudioCutscenes);
  assert.equal(tables.inEngine.length, MEDIA_COUNTS.cutscenes - MEDIA_COUNTS.cutsceneFilms);
  // a scene without a film is never listed as media (nothing to precache or stream)
  const filmless = Object.keys(MEDIA_REGISTRY_JSON.cutscenes).filter((id) => MEDIA_REGISTRY_JSON.cutscenes[id].video === null);
  for (const id of filmless) assert.ok(!listRegistryMediaFiles().some((f) => f.includes(`/${id}.`)), `${id} has no media files`);
  assert.deepEqual(findTriggeredCutsceneIds('PRE_FIGHT', 'NODE_05'), [], 'story scenes are engine-triggered');
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const hasPython = spawnSync('python3', ['--version']).status === 0;

test(
  '3. ingest.py registers a new scene, voice line, music track and sfx, and the game plays the new ids with no code edit',
  { skip: (!hasFfmpeg && 'ffmpeg/ffprobe not installed') || (!hasPython && 'python3 not installed') },
  async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eb_media_registry_'));
    try {
      // A scratch copy of the game: its code unchanged, its data files, an empty media tree.
      const pub = path.join(tmp, 'public');
      fs.cpSync(path.join(PUBLIC_DIR, 'js'), path.join(pub, 'js'), { recursive: true });
      fs.symlinkSync(path.join(PUBLIC_DIR, 'vendor'), path.join(pub, 'vendor'), 'dir');
      fs.cpSync(path.join(PUBLIC_DIR, 'assets', 'data'), path.join(pub, 'assets', 'data'), { recursive: true });
      const jsBefore = hashTree(path.join(pub, 'js'));

      const inbox = path.join(tmp, 'inbox');
      fs.mkdirSync(inbox);
      const ff = (...a) => {
        const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
      };
      ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=24:d=3', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=3', '-af', 'volume=+6dB',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(inbox, 'scene_t1_new_01.mp4'));
      ff('-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=24:d=2', '-f', 'lavfi', '-i', 'sine=f=330:r=48000:d=2',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(inbox, 'scene_t1_new_02.mp4'));
      ff('-f', 'lavfi', '-i', 'sine=f=180:r=48000:d=1.5', '-af', 'volume=-12dB', path.join(inbox, 'vo_t1_new_line.wav'));
      ff('-f', 'lavfi', '-i', 'anoisesrc=d=0.4:c=white:a=0.05:r=44100:seed=7', path.join(inbox, 'sfx_t1_new.wav'));
      ff('-f', 'lavfi', '-i', 'sine=f=110:r=44100:d=6', '-af', 'volume=+3dB', path.join(inbox, 'track_t1_new.wav'));

      const shotlist = path.join(tmp, 'shotlist.json');
      fs.writeFileSync(shotlist, JSON.stringify({
        schemaVersion: 2,
        scenes: {
          SCENE_T1_NEW: {
            chapterTitle: 'A NEW CHAPTER',
            chapterSubtitle: 'ADDED BY INGEST',
            nodeId: 'NODE_05',
            musicTrack: 'track_t1_new',
            trigger: { type: 'PRE_FIGHT', nodeId: 'NODE_05' },
            audioTransition: { nextTrackId: 'track_t1_new', nextNodeId: 'NODE_05' },
          },
        },
        entries: [
          { id: 'scene_t1_new_01', kind: 'cutscene_shot', scene: 'SCENE_T1_NEW', order: 1, prompt: 'synthetic', durationSec: 2.5, subtitle: { s: 'Renn', e: 'A line under the first shot.' } },
          { id: 'scene_t1_new_02', kind: 'cutscene_shot', scene: 'SCENE_T1_NEW', order: 2, prompt: 'synthetic', durationSec: 2.0 },
          { id: 'vo_t1_new_line', kind: 'vo', prompt: 'synthetic', durationSec: 1.5, speaker: 'KEEPER_VOICE', text: 'A new line.', subtitle: 'A new line.' },
          { id: 'sfx_t1_new', kind: 'sfx', prompt: 'synthetic', durationSec: 0.4, mixer: { bus: 'ui', priority: 0.9 } },
          { id: 'track_t1_new', kind: 'music', prompt: 'synthetic', durationSec: 5.0, loopCrossfadeSec: 1.0, trackTitle: 'New Bed', bpm: 64 },
        ],
      }));

      const run = spawnSync('python3', [path.join(ROOT, 'tools/google_import/ingest.py'), '--shotlist', shotlist, '--inbox', inbox, '--out-root', pub, '--json'], {
        cwd: ROOT, encoding: 'utf8', timeout: 170000,
      });
      assert.equal(run.status, 0, `ingest failed:\n${run.stderr}\n${run.stdout}`);
      const report = JSON.parse(run.stdout.slice(run.stdout.indexOf('{')));
      assert.deepEqual(report.errors, []);
      assert.deepEqual(report.notes, []);
      assert.deepEqual(
        report.registry.changes.map((c) => `${c.action} ${c.section}.${c.id}`).sort(),
        ['added cutscenes.SCENE_T1_NEW', 'added music.track_t1_new', 'added sfx.sfx_t1_new', 'added voiceLines.vo_t1_new_line']
      );
      assert.deepEqual(hashTree(path.join(pub, 'js')), jsBefore, 'ingest must not edit any file under js/');

      // The scratch game now knows the new ids, purely from its registry.
      const imp = (rel) => import(pathToFileURL(path.join(pub, rel)).href);
      const dlg = await imp('js/data/dialogue_skerrant.js');
      const player = await imp('js/ui/cutscene_player.js');
      const director = await imp('js/game/cutscene_director.js');
      const mixer = await imp('js/audio/webaudio_mixer.js');
      const regMod = await imp('js/data/media_registry.js');
      const main = await imp('js/main.js');

      const spec = dlg.CUTSCENES.SCENE_T1_NEW;
      assert.ok(spec, 'CUTSCENES has the new scene');
      assert.equal(Object.keys(dlg.CUTSCENES).length, MEDIA_COUNTS.cutscenes + 1);
      assert.equal(director.ALL_18_CUTSCENE_IDS.length, MEDIA_COUNTS.directedCutscenes, 'the directed story order is untouched');
      assert.ok(director.ALL_CUTSCENE_IDS.includes('SCENE_T1_NEW'));
      assert.equal(player.resolveCinemaVideoSceneId('SCENE_T1_NEW'), 'SCENE_T1_NEW');
      assert.equal(player.hasNativeCinemaAudio('SCENE_T1_NEW'), true);
      assert.deepEqual({ ...player.CANONICAL_CHAPTER_PLATES.SCENE_T1_NEW }, { chapterTitle: 'A NEW CHAPTER', chapterSubtitle: 'ADDED BY INGEST' });
      assert.equal(player.CINEMA_AUDIO_TRANSITIONS.SCENE_T1_NEW.nextTrackId, 'track_t1_new');
      assert.equal(director.resolveCinemaCutsceneVideoPath('SCENE_T1_NEW'), 'assets/video/cutscenes/SCENE_T1_NEW.mp4');
      assert.ok(fs.existsSync(path.join(pub, 'assets/video/cutscenes/SCENE_T1_NEW.mp4')));
      assert.ok(fs.existsSync(path.join(pub, 'assets/audio/cutscenes/SCENE_T1_NEW.m4a')));

      // beat timings come from the shot list / the built video
      assert.deepEqual(player.VEO_CINEMA_BEAT_DURATIONS.SCENE_T1_NEW, [2.5, 2.0]);
      assert.equal(player.VEO_CINEMA_VIDEO_DURATIONS.SCENE_T1_NEW, 4.5);
      const sched = director.compileCinemaVideoBeatSchedule('SCENE_T1_NEW');
      assert.deepEqual(sched.beats.map((b) => [b.startSec, b.endSec, b.subtitle]), [[0, 2.5, 'Renn: A line under the first shot.'], [2.5, 4.5, '']]);
      assert.equal(sched.videoDurationSec, 4.5);
      const compiled = main.compileCutsceneForUI(spec);
      assert.equal(compiled.id, 'SCENE_T1_NEW');
      assert.equal(compiled.musicTrack, 'track_t1_new');
      assert.deepEqual(compiled.lines.map((l) => [l.durationSec, l.speaker, l.english, l.voiceId]), [[2.5, 'Renn', 'A line under the first shot.', null], [2.0, '', '', null]]);

      // trigger: found at the PRE_FIGHT hook for its node, and nowhere else
      assert.deepEqual(regMod.findTriggeredCutsceneIds('PRE_FIGHT', 'NODE_05'), ['SCENE_T1_NEW']);
      assert.deepEqual(regMod.findTriggeredCutsceneIds('PRE_FIGHT', 'NODE_06'), []);

      // voice line with its measured duration, music and sfx rows
      const vl = dlg.VOICE_LINES.vo_t1_new_line;
      assert.equal(vl.audioPath, 'assets/audio/vo/vo_t1_new_line.m4a');
      assert.equal(vl.speakerName, dlg.VOICE_PROFILES.KEEPER_VOICE.characterName);
      assert.equal(vl.englishSubtitle, 'A new line.');
      assert.ok(vl.durationSec > 1.6 && vl.durationSec < 2.0, `measured VO duration + pad, got ${vl.durationSec}`);
      assert.deepEqual({ ...mixer.GAME_MUSIC_TRACKS.track_t1_new }, { id: 'track_t1_new', title: 'New Bed', bpm: 64, loop: true, url: 'assets/audio/music/track_t1_new.m4a', baseHz: 73.42 });
      assert.deepEqual({ ...mixer.GAME_SFX_MANIFEST.sfx_t1_new }, { pitchVar: 0.03, priority: 0.9, kind: 'sfx', bus: 'ui', sidechainDb: 0 });
      assert.equal(Object.keys(mixer.GAME_SFX_MANIFEST).length, MEDIA_COUNTS.sfx + 1);

      // derived catalog and offline manifest were refreshed by the same run
      const catalog = JSON.parse(fs.readFileSync(path.join(pub, 'assets/data/voice_lines.json'), 'utf8'));
      assert.ok(catalog.voiceLines.vo_t1_new_line && catalog.cutscenes.SCENE_T1_NEW);
      const manifest = JSON.parse(fs.readFileSync(path.join(pub, 'assets/asset_manifest.json'), 'utf8'));
      for (const rel of ['assets/data/media_registry.json', 'assets/audio/vo/vo_t1_new_line.m4a']) {
        assert.ok(manifest.files.some((f) => f.path === rel), `asset manifest lists ${rel}`);
      }
      // cutscene films are streamed on demand: listed with a hash under onDemand, never in the precached files
      assert.ok((manifest.onDemand || []).some((f) => f.path === 'assets/video/cutscenes/SCENE_T1_NEW.mp4' && /^[0-9a-f]{16}$/.test(f.hash)), 'film listed as on-demand media');
      assert.ok(!manifest.files.some((f) => f.path === 'assets/video/cutscenes/SCENE_T1_NEW.mp4'), 'film is not precached');

      // a second run changes nothing
      const again = spawnSync('python3', [path.join(ROOT, 'tools/google_import/ingest.py'), '--shotlist', shotlist, '--inbox', inbox, '--out-root', pub, '--json'], {
        cwd: ROOT, encoding: 'utf8', timeout: 170000,
      });
      assert.equal(again.status, 0, again.stderr);
      const rep2 = JSON.parse(again.stdout.slice(again.stdout.indexOf('{')));
      assert.equal(rep2.registry, null);
      assert.equal(rep2.manifest, null);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
);

function hashTree(dir) {
  const out = {};
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = `${fs.statSync(p).size}:${fs.readFileSync(p).length}:${simpleHash(fs.readFileSync(p))}`;
    }
  };
  walk(dir);
  return out;
}

function simpleHash(buf) {
  let h = 2166136261;
  for (let i = 0; i < buf.length; i += 1) h = Math.imul(h ^ buf[i], 16777619);
  return (h >>> 0).toString(16);
}
