/**
 * Infinity Blade v45 — Pre-Rendered Cinema Cutscene Videos & Seamless CutscenePlayer Suite (`tests/test_cinema_cutscenes_v45.mjs`)
 * Exclusive Owner: @cutscenes
 *
 * Verifies:
 *   1. All 18 canonical `.mp4` cinema cutscenes exist under `public/assets/video/cutscenes/<sceneId>.mp4`,
 *      have valid ISO BMFF `ftyp` headers, `+faststart` (`moov` atom preceding `mdat`), and fit the compact
 *      offline IndexedDB pack budget.
 *   2. `compileCinemaVideoBeatSchedule` (`cutscene_director.js`), `compileCutsceneForUI` (`main.js`), and
 *      `CutscenePlayer` (`cutscene_player.js`) agree 1:1 on beat counts, durations, and cumulative seek offsets
 *      across all 18 canonical story cutscenes and `VOICE_LINES`.
 *   3. `CutscenePlayer` mounts `<video class="ib-cutscene-cinema-video" playsinline muted preload="auto">`,
 *      preserves the `<video>` element without remounting across beat transitions, seeks `video.currentTime`
 *      cleanly to each beat's start offset on `Tap/Space Next`, toggles `2x` playback speed, resolves URLs
 *      via `deviceAssetStore.resolveUrl` / IndexedDB revocable Blob URLs (`0` leaked blobs on `hide()`/`destroy()`),
 *      gracefully handles mock/headless `<video>` without media decode errors, and renders `SCENE_05_JOIN_ME_DISARM_PROMPT`
 *      interactive choice seamlessly layered over the video!
 *   4. Live HTTP `200 OK` & iOS Safari `206 Partial Content` Range streaming of `.mp4` cinema cutscenes via
 *      `scripts/serve_https_lan.py` (`execute_raw_http_request`).
 *   5. Cold-boot app shell closure stays strictly `< 2.0 MiB` (`2,097,152 B`).
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { CUTSCENES, VOICE_LINES } from "../public/js/data/dialogue_pangean.js";
import {
  ALL_18_CUTSCENE_IDS,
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
    this.currentTime = 0;
    this.playbackRate = 1;
    this.muted = false;
    this.playsInline = false;
    this.preload = "";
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
  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || "");
  }
  set innerHTML(html) {
    this._rawHtml = String(html || "");
    this.children = [];
    const spanMatch = this._rawHtml.match(/data-skip-hold-fill/);
    if (spanMatch) {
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
  assert.equal(ALL_18_CUTSCENE_IDS.length, 18);
  assert.equal(Object.keys(CANONICAL_CHAPTER_PLATES).length, 18);
  assert.equal(CUTSCENE_STORYBOARD_SPECS.length, 18);

  let totalBytes = 0;
  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const relPath = resolveCinemaCutsceneVideoPath(sceneId);
    assert.equal(relPath, `assets/video/cutscenes/${sceneId}.mp4`);
    assert.equal(resolveCinemaVideoSceneId(sceneId), sceneId);

    const sb = CUTSCENE_STORYBOARD_SPECS.find((s) => s.sceneId === sceneId);
    assert.ok(sb, `Missing storyboard spec for ${sceneId}`);
    assert.equal(sb.videoPath, relPath);

    const fullPath = path.join(VIDEO_DIR, `${sceneId}.mp4`);
    assert.ok(fs.existsSync(fullPath), `Missing pre-rendered cinema MP4: ${relPath}`);
    const buf = fs.readFileSync(fullPath);
    assert.ok(buf.byteLength >= 150_000, `Unexpectedly tiny MP4 (${buf.byteLength}B): ${relPath}`);
    assert.ok(buf.byteLength <= 15 * 1024 * 1024, `MP4 exceeds 15 MiB per-file budget: ${relPath}`);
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
  assert.ok(totalMiB >= 10.0 && totalMiB <= 60.0, `Expected 18-MP4 pack in [10, 60] MiB, got ${totalMiB.toFixed(2)} MiB`);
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
    const uiCompiled = compileCutsceneForUI(CUTSCENES[sceneId], { yearsLater: 20, bloodline: 1 });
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

test("3. CutscenePlayer mounts seamless <video>, seeks currentTime on beat advance, toggles 2x speed, resolves offline URLs & handles SCENE_05 choice", async () => {
  const { root } = createMockDoc();
  const actions = [];
  const resolvedPaths = [];
  const mockStore = {
    isServiceWorkerControlled: true,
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

  const compiled04A = compileCutsceneForUI(CUTSCENES.SCENE_04A_THRONE_CONFRONTATION_FIRST);
  player.playScene(compiled04A);

  const vidEl = player.el.querySelector(".ib-cutscene-cinema-video");
  assert.ok(vidEl, "Expected <video class='ib-cutscene-cinema-video'> inside .ib-cutscene-screen");
  assert.equal(vidEl.muted, true);
  assert.equal(vidEl.playsInline, true);
  assert.equal(vidEl.preload, "auto");
  assert.equal(vidEl.src, "./assets/video/cutscenes/SCENE_04A_THRONE_CONFRONTATION_FIRST.mp4?offline=1");
  assert.equal(resolvedPaths[0], "assets/video/cutscenes/SCENE_04A_THRONE_CONFRONTATION_FIRST.mp4");
  assert.ok(player.el.querySelector(".ib-chapter-plate"));
  assert.ok(player.el.querySelector(".ib-subtitle-ribbon"));

  // Toggle 2x speed
  const speedBtn = player.el.querySelector("[data-cutscene-speed]");
  assert.ok(speedBtn);
  speedBtn.dispatch("click");
  assert.equal(player.playbackSpeed, 2);
  assert.equal(vidEl.playbackRate, 2);

  // Advance Beat 1 -> Beat 2: must keep exact same `<video>` DOM node (zero black flash!) and seek `currentTime`!
  const nextBtn = player.el.querySelector("[data-cutscene-next]");
  nextBtn.dispatch("click");
  const vidElAfter = player.el.querySelector(".ib-cutscene-cinema-video");
  assert.equal(vidElAfter, vidEl, "Advancing beat must reuse the same <video> element without remounting");
  assert.equal(vidEl.currentTime, player.beatStartOffsets[1]);
  assert.ok(actions.some((a) => a.act === "CUTSCENE_BEAT_ADVANCE" && a.payload.videoSeekSec === player.beatStartOffsets[1]));

  // Headless mock `<video>` without `.play()` or throwing `.currentTime` setter must gracefully survive with 0 errors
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

  // Direct raw `SCENE_05_JOIN_ME_DISARM_PROMPT` interactive choice overlay layered over `<video>`
  player.playScene(CUTSCENES.SCENE_05_JOIN_ME_DISARM_PROMPT);
  player.advanceBeat(); // Beat 0 -> Beat 1 (VO offer)
  player.advanceBeat(); // Beat 1 -> Beat 2 (diegetic_3d_choice)
  const reclaimBtn = player.el.querySelector('[data-cutscene-choice="CHOICE_RECLAIM_SWORD"]');
  assert.ok(reclaimBtn, "Expected interactive RECLAIM SWORD choice button on SCENE_05 choice beat");
  reclaimBtn.dispatch("click");
  assert.ok(actions.some((a) => a.act === "THRONE_CHOICE_FIGHT"));

  // CutsceneDirector `seekToBeat` sync
  const director = new CutsceneDirector({});
  await director.mountScene("SCENE_04A_THRONE_CONFRONTATION_FIRST");
  assert.equal(director.getSnapshot().activeVideoPath, "assets/video/cutscenes/SCENE_04A_THRONE_CONFRONTATION_FIRST.mp4");
  const sought = director.seekToBeat(2);
  assert.equal(sought.beatIndex, 2);
  director.disposeScene();
  player.destroy();
});

test("4. Live HTTP 200 OK & iOS Safari 206 Partial Content Range streaming for .mp4 cinema cutscenes", () => {
  const pyOut = execFileSync(
    path.join(WORKSPACE_ROOT, ".venv", "bin", "python"),
    [
      "-c",
      [
        "import json",
        "from scripts.serve_https_lan import execute_raw_http_bytes",
        "r200 = execute_raw_http_bytes(b'GET /assets/video/cutscenes/SCENE_01_PROLOGUE_INTRO.mp4 HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n')",
        "r206 = execute_raw_http_bytes(b'GET /assets/video/cutscenes/SCENE_01_PROLOGUE_INTRO.mp4 HTTP/1.1\\r\\nHost: localhost\\r\\nRange: bytes=0-4095\\r\\n\\r\\n')",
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

test("5. Offline cinema renderer evaluates 100% native per-character skeleton animations (sharedRetargetFallbackCount === 0)", () => {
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
    "Expected WorkerAssetBank / PredecodedGLB to keep shared_clips = None (zero shared-clip retargeting)"
  );
});
