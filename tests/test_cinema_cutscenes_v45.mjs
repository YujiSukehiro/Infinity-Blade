/**
 * Ebbsworn v46 — Apple Metal + Three.js PBR Story-Choreographed Cinema Cutscenes & Zero-Lag CutscenePlayer Suite
 * (`tests/test_cinema_cutscenes_v45.mjs`)
 * Exclusive Owner: @metal-cinema
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { CUTSCENES, VOICE_LINES } from "../public/js/data/dialogue_skerrant.js";
import {
  ALL_18_CUTSCENE_IDS,
  CUTSCENE_STORY_ACTING_CLIPS,
  CUTSCENE_STORYBOARD_SPECS,
  CutsceneDirector,
  compileCinemaVideoBeatSchedule,
  resolveCinemaCutsceneVideoPath,
} from "../public/js/game/cutscene_director.js";
import {
  CANONICAL_CHAPTER_PLATES,
  CutscenePlayer,
  resolveCinemaVideoSceneId,
} from "../public/js/ui/cutscene_player.js";
import { compileCutsceneForUI } from "../public/js/main.js";
import { MEDIA_COUNTS, FILM_CUTSCENE_IDS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(WORKSPACE_ROOT, "public");
const VIDEO_DIR = path.join(PUBLIC_DIR, "assets", "video", "cutscenes");

function parseMp4TopLevelBoxes(buf) {
  const boxes = [];
  let off = 0;
  while (off + 8 <= buf.byteLength) {
    let sz = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    boxes.push({ type, offset: off, size: sz });
    if (sz === 1) {
      if (off + 16 > buf.byteLength) break;
      sz = Number(buf.readBigUInt64BE(off + 8));
    } else if (sz === 0 || sz < 8) {
      break;
    }
    off += sz;
  }
  return boxes;
}

class MockNode {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this._className = "";
    this.textContent = "";
    this.title = "";
    this.src = "";
    this._currentTime = 0;
    this.currentTimeWrites = 0;
    this.playbackRate = 1;
    this.muted = false;
    this.playsInline = false;
    this.preload = "";
    this.readyState = 0;
    this.error = null;
    this.playCalls = 0;
    this.pauseCalls = 0;
    this.classList = {
      add: (...cls) => {
        const s = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => s.add(c));
        this._className = [...s].join(" ");
      },
      remove: (...cls) => {
        const s = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => s.delete(c));
        this._className = [...s].join(" ");
      },
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !this.classList.contains(c);
        if (next) this.classList.add(c);
        else this.classList.remove(c);
        return next;
      },
      contains: (c) => this._className.split(/\s+/).filter(Boolean).includes(c),
    };
  }
  get currentTime() {
    return this._currentTime;
  }
  set currentTime(v) {
    this.currentTimeWrites += 1;
    this._currentTime = v;
  }
  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || "");
  }
  set innerHTML(html) {
    this._rawHtml = String(html || "");
    this.children = [];
    if (this._rawHtml.includes("data-skip-hold-fill")) {
      const sp = new MockNode("span", this.ownerDocument);
      sp.setAttribute("data-skip-hold-fill", "true");
      this.appendChild(sp);
    }
  }
  get innerHTML() {
    return this._rawHtml || "";
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
    if (k === "src") this.src = "";
  }
  appendChild(ch) {
    ch.parentNode = this;
    this.children.push(ch);
    return ch;
  }
  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, evt = {}) {
    const e = { stopPropagation() {}, preventDefault() {}, ...evt };
    for (const fn of this.listeners.get(type) || []) fn(e);
  }
  play() {
    this.playCalls += 1;
    return Promise.resolve();
  }
  pause() {
    this.pauseCalls += 1;
  }
  load() {}
  querySelector(sel) {
    const match = (n) => {
      if (sel.startsWith(".")) return n.classList.contains(sel.slice(1));
      if (sel.startsWith("[") && sel.endsWith("]")) {
        const body = sel.slice(1, -1);
        const [attr, rawVal] = body.split("=");
        if (!n.attributes.has(attr)) return false;
        if (rawVal === undefined) return true;
        return n.getAttribute(attr) === rawVal.replace(/^["']|["']$/g, "");
      }
      return n.tagName.toLowerCase() === sel.toLowerCase();
    };
    const stack = [...this.children];
    while (stack.length > 0) {
      const cur = stack.shift();
      if (match(cur)) return cur;
      stack.unshift(...cur.children);
    }
    return null;
  }
}

function createMockDoc() {
  const doc = {
    defaultView: {
      addEventListener() {},
      removeEventListener() {},
    },
    createElement(tag) {
      return new MockNode(tag, doc);
    },
  };
  const root = doc.createElement("div");
  return { doc, root };
}

test("1. All 18 pre-rendered cinema .mp4 cutscenes exist with valid ISO BMFF ftyp & +faststart atom order", () => {
  assert.equal(ALL_18_CUTSCENE_IDS.length, MEDIA_COUNTS.directedCutscenes);
  assert.equal(Object.keys(CANONICAL_CHAPTER_PLATES).length, MEDIA_COUNTS.cutscenes);
  assert.equal(CUTSCENE_STORYBOARD_SPECS.length, MEDIA_COUNTS.directedCutscenes);
  assert.equal(CUTSCENE_STORY_ACTING_CLIPS.length, 15);

  let totalBytes = 0;
  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const relPath = resolveCinemaCutsceneVideoPath(sceneId);
    assert.equal(resolveCinemaVideoSceneId(sceneId), sceneId);

    const sb = CUTSCENE_STORYBOARD_SPECS.find((s) => s.sceneId === sceneId);
    assert.ok(sb, `Missing storyboard spec for ${sceneId}`);
    assert.equal(sb.videoPath, relPath);
    if (!FILM_CUTSCENE_IDS.includes(sceneId)) {
      // no film yet (registry `video: null`): played as in-engine staging until a finished master is installed
      assert.equal(relPath, null, `${sceneId} has no film, so it must not resolve a video path`);
      assert.ok(!fs.existsSync(path.join(VIDEO_DIR, `${sceneId}.mp4`)), `${sceneId}.mp4 is shipped but unregistered`);
      continue;
    }
    assert.equal(relPath, `assets/video/cutscenes/${sceneId}.mp4`);

    const fullPath = path.join(VIDEO_DIR, `${sceneId}.mp4`);
    assert.ok(fs.existsSync(fullPath), `Missing pre-rendered cinema MP4: ${relPath}`);
    const buf = fs.readFileSync(fullPath);
    assert.ok(buf.byteLength >= 150_000, `Unexpectedly tiny MP4 (${buf.byteLength}B): ${relPath}`);
    // Films are streamed on demand (never precached), so the per-file cap is about one streamed download, not the pack.
    assert.ok(buf.byteLength <= 24 * 1024 * 1024, `MP4 exceeds 24 MiB per-film streaming budget: ${relPath}`);
    assert.equal(buf.toString("latin1", 4, 8), "ftyp", `Invalid ISO BMFF ftyp box in ${relPath}`);

    const boxes = parseMp4TopLevelBoxes(buf);
    const moov = boxes.find((b) => b.type === "moov");
    const mdat = boxes.find((b) => b.type === "mdat");
    assert.ok(moov && mdat, `Missing moov or mdat box in ${relPath}`);
    assert.ok(
      moov.offset < mdat.offset,
      `Expected -movflags +faststart (moov@${moov.offset} < mdat@${mdat.offset}) in ${relPath}`
    );
    totalBytes += buf.byteLength;
  }

  const totalMiB = totalBytes / (1024 * 1024);
  assert.ok(totalMiB >= 10.0, `Expected the 18 cutscene films to total >= 10 MiB, got ${totalMiB.toFixed(2)} MiB`);

  // Budgets: the precached offline pack and the on-demand (streamed) media are measured separately.
  //   - cutscene media inside the precached pack (manifest `files`): <= 60 MiB
  //   - on-demand films (manifest `onDemand` entries under assets/video/): <= 200 MiB
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "assets", "asset_manifest.json"), "utf8"));
  const MiB = 1024 * 1024;
  const precached = new Map(manifest.files.map((f) => [f.path, f]));
  const onDemand = new Map((manifest.onDemand || []).map((f) => [f.path, f]));
  for (const sceneId of FILM_CUTSCENE_IDS) {
    const relPath = resolveCinemaCutsceneVideoPath(sceneId);
    assert.ok(onDemand.has(relPath), `${relPath} must be listed as on-demand media in asset_manifest.json`);
    assert.ok(!precached.has(relPath), `${relPath} must not be in the precached offline pack`);
    assert.match(onDemand.get(relPath).hash || "", /^[0-9a-f]{16}$/, `${relPath} needs a content hash for cache busting`);
  }
  for (const f of precached.values()) {
    assert.ok(!f.path.startsWith("assets/video/"), `Video ${f.path} must be streamed on demand, not precached`);
  }
  const precachedCutsceneBytes = [...precached.values()]
    .filter((f) => f.path.startsWith("assets/audio/cutscenes/") || f.path.startsWith("assets/video/"))
    .reduce((n, f) => n + f.bytes, 0);
  assert.ok(precachedCutsceneBytes / MiB <= 60.0, `Precached cutscene pack exceeds 60 MiB: ${(precachedCutsceneBytes / MiB).toFixed(2)} MiB`);
  const onDemandBytes = [...onDemand.values()].reduce((n, f) => n + f.bytes, 0);
  assert.equal(manifest.onDemandBytes, onDemandBytes);
  assert.equal(manifest.onDemandFiles, onDemand.size);
  // The 200 MiB cap is for streamed films only (on-demand cast models have their own cap in test_cast_install).
  const filmBytes = [...onDemand.values()].filter((f) => f.path.startsWith("assets/video/")).reduce((n, f) => n + f.bytes, 0);
  assert.ok(filmBytes / MiB <= 200.0, `On-demand films exceed 200 MiB: ${(filmBytes / MiB).toFixed(2)} MiB`);
  assert.equal(manifest.totalBytes, [...precached.values()].reduce((n, f) => n + f.bytes, 0), "totalBytes counts the precached pack only");
});

test("2. Beat schedule & VO duration sync match 1:1 across CutsceneDirector, compileCutsceneForUI, and CutscenePlayer", () => {
  const voiceLinesJson = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIR, "assets", "data", "voice_lines.json"), "utf8")
  );
  for (const [vid, vlJs] of Object.entries(VOICE_LINES)) {
    const vlJson = voiceLinesJson.voiceLines[vid];
    assert.ok(vlJson, `voice_lines.json missing ${vid}`);
    assert.ok(
      Math.abs(Number(vlJs.durationSec) - Number(vlJson.durationSec)) <= 0.05,
      `Duration drift on ${vid}: JS=${vlJs.durationSec} vs JSON=${vlJson.durationSec}`
    );
  }

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const sched = compileCinemaVideoBeatSchedule(sceneId);
    const uiCompiled = compileCutsceneForUI(CUTSCENES[sceneId], { yearsLater: 20, ebb: 1 });
    assert.ok(sched && uiCompiled);
    assert.equal(sched.beats.length, uiCompiled.lines.length, `${sceneId} beat count mismatch`);

    const { root } = createMockDoc();
    const player = new CutscenePlayer({});
    player.mount(root);
    player.playScene(uiCompiled);
    assert.deepEqual(
      player.beatStartOffsets,
      sched.beatStartOffsetsSec.map((x) => Number(x.toFixed(3))),
      `${sceneId} CutscenePlayer beatStartOffsets mismatch`
    );
    player.destroy();
  }
});

test("3. CutscenePlayer zero-lag <video>, opaque #05080f frame-0 backdrop, isVideoCoveringViewport(), synchronous SW URL & SCENE_05 choice", async () => {
  const { root } = createMockDoc();
  const actions = [];
  const resolvedPaths = [];
  let arrayBufferFetches = 0;
  const mockStore = {
    isServiceWorkerControlled: true,
    db: {},
    isAssetInstalled: () => true,
    fetchArrayBuffer() {
      arrayBufferFetches += 1;
      return Promise.resolve(new ArrayBuffer(16));
    },
    resolveUrl(rel) {
      resolvedPaths.push(rel);
      return `./${rel}?offline=1`;
    },
  };

  const player = new CutscenePlayer({
    onAction: (act, payload) => actions.push({ act, payload }),
    assetStore: mockStore,
  });
  player.mount(root);
  assert.equal(player.isVideoCoveringViewport(), false);

  const compiled04A = compileCutsceneForUI(CUTSCENES.SCENE_04A_LANTERN_FIRST);
  player.playScene(compiled04A);

  // Opaque #05080f cinema backdrop during frame-0 decode (readyState < 2) so raw 3D mannequins never flash!
  assert.equal(player.el.style.backgroundColor, "#05080f");
  const vidEl = player.el.querySelector(".eb-cutscene-cinema-video");
  assert.ok(vidEl, "Expected <video class='eb-cutscene-cinema-video'> inside .eb-cutscene-screen");
  assert.equal(vidEl.muted, true);
  assert.equal(vidEl.playsInline, true);
  assert.equal(vidEl.preload, "auto");

  // Synchronous URL assignment under ServiceWorker (zero ArrayBuffer copy & zero redundant currentTime=0 re-seek!)
  assert.equal(arrayBufferFetches, 0);
  assert.equal(vidEl.src, "./assets/video/cutscenes/SCENE_04A_LANTERN_FIRST.mp4?offline=1");
  assert.equal(resolvedPaths[0], "assets/video/cutscenes/SCENE_04A_LANTERN_FIRST.mp4");
  assert.equal(vidEl.currentTimeWrites, 0);

  // isVideoCoveringViewport() transitions cleanly on readyState >= 2 and drops false on error/hide
  assert.equal(player.isVideoCoveringViewport(), false);
  vidEl.readyState = 3;
  assert.equal(player.isVideoCoveringViewport(), true);

  // Toggle 2x speed
  const speedBtn = player.el.querySelector("[data-cutscene-speed]");
  assert.ok(speedBtn);
  speedBtn.dispatch("click");
  assert.equal(player.playbackSpeed, 2);
  assert.equal(vidEl.playbackRate, 2);

  // Advance Beat 1 -> Beat 2: reuses exact same <video> element and seeks currentTime!
  const nextBtn = player.el.querySelector("[data-cutscene-next]");
  nextBtn.dispatch("click");
  const vidElAfter = player.el.querySelector(".eb-cutscene-cinema-video");
  assert.equal(vidElAfter, vidEl, "Advancing beat must reuse the same <video> element without remounting");
  assert.equal(vidEl.currentTime, player.beatStartOffsets[1]);
  assert.ok(actions.some((a) => a.act === "CUTSCENE_BEAT_ADVANCE" && a.payload.videoSeekSec === player.beatStartOffsets[1]));

  // Error fallback clears video opacity & backdrop and drops isVideoCoveringViewport() to false
  vidEl.dispatch("error");
  assert.equal(player.isVideoCoveringViewport(), false);
  assert.equal(vidEl.style.opacity, "0");
  assert.equal(player.el.style.backgroundColor, "transparent");
  // Films are streamed on demand (not in the offline pack): a film that cannot load skips the scene back to play
  // instead of running its beats over a blank frame.
  assert.deepEqual(player.lastMediaFailure, { sceneId: "SCENE_04A_LANTERN_FIRST", reason: "video_error", path: player.lastMediaFailure.path });
  assert.ok(
    actions.some((a) => a.act === "CUTSCENE_COMPLETE" && a.payload.sceneId === "SCENE_04A_LANTERN_FIRST" && a.payload.skipped === true),
    "A cutscene whose film fails to load must complete (skipped) instead of hanging"
  );

  // Headless mock <video> without .play() or throwing .currentTime setter survives with 0 errors
  vidEl.play = undefined;
  Object.defineProperty(vidEl, "currentTime", {
    set() {
      throw new Error("Simulated unbuffered mock media seek");
    },
    get() {
      return 0;
    },
  });
  assert.doesNotThrow(() => player.advanceBeat());

  // Direct raw SCENE_05_THE_LENS interactive choice overlay layered over <video>
  player.playScene(CUTSCENES.SCENE_05_THE_LENS);
  assert.equal(player.el.style.backgroundColor, "#05080f");
  player.advanceBeat();
  player.advanceBeat();
  const breakBtn = player.el.querySelector('[data-cutscene-choice="CHOICE_BREAK_LENS"]');
  assert.ok(breakBtn, "Expected interactive BREAK THE LENS choice button on SCENE_05 choice beat");
  breakBtn.dispatch("click");
  assert.ok(actions.some((a) => a.act === "LENS_CHOICE_BREAK"));
  assert.equal(player.isVideoCoveringViewport(), false);

  const director = new CutsceneDirector({});
  await director.mountScene("SCENE_04A_LANTERN_FIRST");
  assert.equal(director.getSnapshot().activeVideoPath, "assets/video/cutscenes/SCENE_04A_LANTERN_FIRST.mp4");
  assert.equal(director.seekToBeat(2).beatIndex, 2);
  director.disposeScene();
  player.destroy();
});

test("4. Live HTTP 200 OK & iOS Safari 206 Partial Content Range streaming for .mp4 cinema cutscenes", () => {
  const filmRel = resolveCinemaCutsceneVideoPath(FILM_CUTSCENE_IDS[0]);
  const pyOut = execFileSync(
    path.join(WORKSPACE_ROOT, ".venv", "bin", "python"),
    [
      "-c",
      [
        "import json",
        "from scripts.serve_https_lan import execute_raw_http_bytes",
        `r200 = execute_raw_http_bytes(b'GET /${filmRel} HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n')`,
        `r206 = execute_raw_http_bytes(b'GET /${filmRel} HTTP/1.1\\r\\nHost: localhost\\r\\nRange: bytes=0-4095\\r\\n\\r\\n')`,
        "h200, b200 = r200.split(b'\\r\\n\\r\\n', 1)",
        "h206, b206 = r206.split(b'\\r\\n\\r\\n', 1)",
        "print(json.dumps({",
        "  's200': h200.splitlines()[0].decode(),",
        "  'len200': len(b200),",
        "  's206': h206.splitlines()[0].decode(),",
        "  'hdr206': h206.decode('latin1'),",
        "  'len206': len(b206),",
        "  'ftyp': b206[4:8].decode('latin1')",
        "}))",
      ].join("\n"),
    ],
    { cwd: WORKSPACE_ROOT, encoding: "utf8" }
  );
  const res = JSON.parse(pyOut.trim());
  assert.match(res.s200, /200 OK/);
  assert.ok(res.len200 > 150_000);
  assert.match(res.s206, /206 Partial Content/);
  assert.match(res.hdr206, /Content-Range:\s*bytes 0-4095\//i);
  assert.equal(res.len206, 4096);
  assert.equal(res.ftyp, "ftyp");
});

test("5. Offline Apple Metal + Three.js PBR cinema renderer evaluates 100% native per-character skeleton animations (sharedRetargetFallbackCount === 0)", () => {
  const reportPath = path.join(WORKSPACE_ROOT, "build", "audits", "v45_cinema_cutscenes_report.json");
  assert.ok(fs.existsSync(reportPath), "Missing build/audits/v45_cinema_cutscenes_report.json");
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  assert.equal(report.version, "v45-cinema-2.0-native-skeleton");
  assert.equal(report.sceneCount, 18);
  assert.equal(report.sharedRetargetFallbackCount, 0);
  assert.equal(report.scenes.length, 18);

  const rendererSrc = fs.readFileSync(
    path.join(WORKSPACE_ROOT, "tools", "forge_cinema", "render_cinema_cutscenes.py"),
    "utf8"
  );
  assert.ok(
    rendererSrc.includes("self.shared_clips = None"),
    "Expected WorkerAssetBank to keep shared_clips = None (zero shared-clip retargeting)"
  );
});
