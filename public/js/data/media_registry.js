/**
 * Ebbsworn — media registry loader (`media_registry.js`)
 *
 * `public/assets/data/media_registry.json` is the single list of every cutscene, voice line, music track
 * and sound effect the game can play. It is read once, at module load (top-level await), and the tables
 * the rest of the game imports are built from it:
 *
 *   - `CUTSCENES`, `VOICE_LINES`, `FOE_TAUNT_VOICE_IDS`                      (js/data/dialogue_skerrant.js)
 *   - `CANONICAL_CHAPTER_PLATES`, `NATIVE_AUDIO_VIDEO_SCENES`, `VEO_CINEMA_BEAT_DURATIONS`,
 *     `VEO_CINEMA_VIDEO_DURATIONS`, `VEO_CINEMA_SUBTITLES`, `CINEMA_AUDIO_TRANSITIONS`   (js/ui/cutscene_player.js)
 *   - `ALL_18_CUTSCENE_IDS`, `ALL_CUTSCENE_IDS`, `TOTAL_CANONICAL_CUTSCENE_BEATS`       (js/game/cutscene_director.js)
 *   - `GAME_MUSIC_TRACKS`, `GAME_SFX_MANIFEST`                                (js/audio/webaudio_mixer.js)
 *
 * Adding an entry to the JSON (by hand or with `tools/google_import/ingest.py`) is enough for it to play:
 * no table in `public/js` has to be edited. The schema is described in `tools/google_import/README.md`.
 */

export const MEDIA_REGISTRY_PATH = 'assets/data/media_registry.json';
export const MEDIA_REGISTRY_SCHEMA_VERSION = 1;

/** Trigger types a cutscene entry may declare. `ENGINE`: played by the story code in main.js. */
export const CUTSCENE_TRIGGER_TYPES = Object.freeze(['ENGINE', 'PRE_FIGHT', 'MANUAL']);

const DEFAULT_AUDIO_TRANSITION = Object.freeze({
  headFadeSec: 0.22,
  tailFadeSec: 0.26,
  leadInSec: 0.25,
  nextTrackId: null,
  nextFadeSec: 0.3,
  nextNodeId: null,
  nextZone: null,
  nextInCombat: false,
});

const DEFAULT_SFX_ENTRY = Object.freeze({ pitchVar: 0.03, priority: 0.8, kind: 'sfx', bus: 'combat', sidechainDb: 0 });

async function readRegistryJson() {
  const url = new URL(`../../${MEDIA_REGISTRY_PATH}`, import.meta.url);
  if (url.protocol === 'file:') {
    // Node (tests, tools): read from disk through the runtime's built-in module table, so that the browser
    // module graph carries no bare specifier.
    const fs = globalThis.process?.getBuiltinModule?.('fs');
    if (!fs) throw new Error('media registry: reading from file: URLs needs Node 22.3 or newer');
    return JSON.parse(fs.readFileSync(url, 'utf8'));
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url.href, { cache: attempt === 0 ? 'default' : 'reload' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`media registry failed to load (${url.href}): ${lastErr?.message || lastErr}`);
}

/** Checks the parts of the registry the game cannot run without. Returns a list of problems (empty = valid). */
export function validateMediaRegistry(reg) {
  const problems = [];
  if (!reg || typeof reg !== 'object') return ['registry is not an object'];
  if (reg.schemaVersion !== MEDIA_REGISTRY_SCHEMA_VERSION) problems.push(`schemaVersion ${reg.schemaVersion} is not ${MEDIA_REGISTRY_SCHEMA_VERSION}`);
  for (const key of ['cutscenes', 'voiceLines', 'music', 'sfx']) {
    if (!reg[key] || typeof reg[key] !== 'object' || Array.isArray(reg[key])) problems.push(`${key} must be an object keyed by id`);
  }
  if (problems.length) return problems;
  if (!Array.isArray(reg.cutsceneOrder)) problems.push('cutsceneOrder must be an array of cutscene ids');
  for (const id of reg.cutsceneOrder || []) {
    if (!reg.cutscenes[id]) problems.push(`cutsceneOrder names ${id}, which is not in cutscenes`);
  }
  for (const [id, cs] of Object.entries(reg.cutscenes)) {
    if (cs.id !== id) problems.push(`cutscene ${id}: id field is ${cs.id}`);
    if (!cs.spec || !Array.isArray(cs.spec.beats) || cs.spec.beats.length === 0) problems.push(`cutscene ${id}: spec.beats must be a non-empty array`);
    if (cs.spec && cs.spec.id !== id) problems.push(`cutscene ${id}: spec.id is ${cs.spec.id}`);
    if (!cs.plate || typeof cs.plate.chapterTitle !== 'string') problems.push(`cutscene ${id}: plate.chapterTitle is required`);
    // `video: null` = no film yet: the scene plays as in-engine staging (spec beats, voice lines, subtitles)
    if (cs.video !== null && (typeof cs.video !== 'object' || Array.isArray(cs.video))) problems.push(`cutscene ${id}: video must be an object or null`);
    if (cs.video === null && (cs.shots != null || cs.subtitleCues != null)) problems.push(`cutscene ${id}: a scene without a film cannot have shots or subtitleCues`);
    if (cs.shots != null) {
      if (!Array.isArray(cs.shots) || cs.shots.length === 0) problems.push(`cutscene ${id}: shots must be null or a non-empty array`);
      else if (cs.shots.some((s) => !(Number(s?.durationSec) > 0))) problems.push(`cutscene ${id}: every shot needs durationSec > 0`);
    }
    if (cs.subtitleCues != null) {
      const cues = cs.subtitleCues;
      if (!Array.isArray(cues) || cues.some((c) => !(Number(c?.atSec) >= 0) || typeof (c.e ?? '') !== 'string')) {
        problems.push(`cutscene ${id}: subtitleCues must be [{ atSec >= 0, e, s?, c? }]`);
      } else if (cues.some((c, i) => i > 0 && Number(c.atSec) < Number(cues[i - 1].atSec))) {
        problems.push(`cutscene ${id}: subtitleCues must be sorted by atSec`);
      }
    }
    const trig = cs.trigger?.type || 'ENGINE';
    if (!CUTSCENE_TRIGGER_TYPES.includes(trig)) problems.push(`cutscene ${id}: unknown trigger type ${trig}`);
    if (trig === 'PRE_FIGHT' && !cs.trigger.nodeId) problems.push(`cutscene ${id}: trigger ${trig} needs nodeId`);
    for (const beat of cs.spec?.beats || []) {
      if (beat.voiceLineId && !reg.voiceLines[beat.voiceLineId]) problems.push(`cutscene ${id}: beat names unknown voice line ${beat.voiceLineId}`);
    }
  }
  for (const [id, vl] of Object.entries(reg.voiceLines)) {
    if (vl.id !== id) problems.push(`voice line ${id}: id field is ${vl.id}`);
    if (!(Number(vl.durationSec) > 0)) problems.push(`voice line ${id}: durationSec must be > 0`);
    if (typeof vl.cantText !== 'string') problems.push(`voice line ${id}: cantText is required`);
  }
  for (const [id, tr] of Object.entries(reg.music)) {
    if (tr.id !== id) problems.push(`music ${id}: id field is ${tr.id}`);
    if (typeof tr.url !== 'string' || !tr.url) problems.push(`music ${id}: url is required`);
  }
  for (const id of reg.foeTauntVoiceIds || []) {
    if (!reg.voiceLines[id]) problems.push(`foeTauntVoiceIds names unknown voice line ${id}`);
  }
  return problems;
}

const rawRegistry = await readRegistryJson();
{
  const problems = validateMediaRegistry(rawRegistry);
  if (problems.length) throw new Error(`media registry is invalid:\n  ${problems.join('\n  ')}`);
}

/** The parsed registry. Treat as read-only; the table builders below hand out copies. */
export const MEDIA_REGISTRY = rawRegistry;

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

/** Ids of the directed story cutscenes (full 3D staging), in story order. */
export function getDirectedCutsceneIds(reg = MEDIA_REGISTRY) {
  return [...reg.cutsceneOrder];
}

/** Every cutscene id: the directed ones in story order, then any others in file order. */
export function getAllCutsceneIds(reg = MEDIA_REGISTRY) {
  const directed = getDirectedCutsceneIds(reg);
  const seen = new Set(directed);
  return [...directed, ...Object.keys(reg.cutscenes).filter((id) => !seen.has(id))];
}

/** `CUTSCENES` table: id -> spec (beats, title card, node, music). Inner objects are fresh copies. */
export function buildCutsceneSpecTable(reg = MEDIA_REGISTRY) {
  const out = {};
  for (const id of getAllCutsceneIds(reg)) out[id] = clone(reg.cutscenes[id].spec);
  return out;
}

/** Voice line rows as stored: `{ id, speakerProfileId, cantText, englishSubtitle, durationSec, file, speakerName? }`. */
export function getVoiceLineRows(reg = MEDIA_REGISTRY) {
  return Object.values(reg.voiceLines).map((v) => ({ ...v }));
}

export function buildCutscenePlayerTables(reg = MEDIA_REGISTRY) {
  const plates = {};
  const nativeAudio = [];
  const beatDurations = {};
  const videoDurations = {};
  const subtitles = {};
  const transitions = {};
  const cantBeatIndex = {};
  const subtitleCues = {};
  const inEngine = [];
  for (const id of getAllCutsceneIds(reg)) {
    const cs = reg.cutscenes[id];
    if (!hasCutsceneFilm(id, reg)) inEngine.push(id);
    plates[id] = { chapterTitle: cs.plate.chapterTitle, chapterSubtitle: cs.plate.chapterSubtitle ?? '' };
    if (cs.video?.nativeAudio) nativeAudio.push(id);
    if (Array.isArray(cs.shots) && cs.shots.length > 0) {
      beatDurations[id] = cs.shots.map((s) => Number(s.durationSec));
      subtitles[id] = cs.shots.map((s) => clone(s.subtitle) || { e: '' });
    }
    if (Number.isFinite(cs.video?.durationSec) && cs.video.durationSec > 0) videoDurations[id] = Number(cs.video.durationSec);
    transitions[id] = Object.freeze({ ...DEFAULT_AUDIO_TRANSITION, ...(cs.audioTransition || {}) });
    if (Number.isInteger(cs.cantBeatIndex)) cantBeatIndex[id] = cs.cantBeatIndex;
    // timed subtitles in film time: a beat may run across cuts, and the line on screen follows the film
    if (Array.isArray(cs.subtitleCues) && cs.subtitleCues.length > 0) subtitleCues[id] = clone(cs.subtitleCues);
  }
  return {
    plates,
    nativeAudio,
    beatDurations,
    videoDurations,
    subtitles,
    transitions,
    cantBeatIndex,
    subtitleCues,
    inEngine,
    aliases: { ...(reg.cutsceneAliases || {}) },
  };
}

/** True when the scene has a film; false for `video: null` (played as in-engine staging until a master exists). */
export function hasCutsceneFilm(id, reg = MEDIA_REGISTRY) {
  const cs = reg.cutscenes[id];
  return Boolean(cs) && cs.video !== null;
}

/** The scene's film path (relative to public/), or null when it has none. */
export function getCutsceneFilmPath(id, reg = MEDIA_REGISTRY) {
  const cs = reg.cutscenes[id];
  if (!cs || cs.video === null) return null;
  return cs.video?.file || `${reg.paths?.video || 'assets/video/cutscenes'}/${id}.mp4`;
}

/** Sum of spec beats over the directed cutscenes. */
export function countDirectedCutsceneBeats(reg = MEDIA_REGISTRY) {
  return getDirectedCutsceneIds(reg).reduce((n, id) => n + reg.cutscenes[id].spec.beats.length, 0);
}

export function buildMusicTrackTable(reg = MEDIA_REGISTRY) {
  const out = {};
  for (const [id, tr] of Object.entries(reg.music)) out[id] = { ...tr };
  return out;
}

/** `GAME_SFX_MANIFEST` rows: mixer parameters only (the file is always `<paths.sfx>/<id>.m4a`). */
export function buildSfxManifestTable(reg = MEDIA_REGISTRY) {
  const out = {};
  for (const [id, row] of Object.entries(reg.sfx)) {
    const { pitchVar, priority, kind, bus, sidechainDb } = { ...DEFAULT_SFX_ENTRY, ...row };
    out[id] = { pitchVar, priority, kind, bus, sidechainDb };
  }
  return out;
}

/** Counts used by tests and audits so that they follow the registry instead of literals. */
export function getMediaCounts(reg = MEDIA_REGISTRY) {
  return Object.freeze({
    cutscenes: Object.keys(reg.cutscenes).length,
    directedCutscenes: reg.cutsceneOrder.length,
    directedCutsceneBeats: countDirectedCutsceneBeats(reg),
    voiceLines: Object.keys(reg.voiceLines).length,
    music: Object.keys(reg.music).length,
    sfx: Object.keys(reg.sfx).length,
    audioFiles: Object.keys(reg.voiceLines).length + Object.keys(reg.music).length + Object.keys(reg.sfx).length,
    nativeAudioCutscenes: Object.values(reg.cutscenes).filter((c) => c.video?.nativeAudio).length,
    cutsceneFilms: Object.values(reg.cutscenes).filter((c) => c.video !== null).length,
  });
}

/**
 * Cutscenes the registry asks the engine to play at a hook point.
 * `type`: 'PRE_FIGHT' (before the encounter at `nodeId` starts, ahead of the engine's own pre-fight scene).
 * Entries with trigger type ENGINE or MANUAL are never returned. Returned in file order.
 */
export function findTriggeredCutsceneIds(type, nodeId, reg = MEDIA_REGISTRY) {
  const wantNode = String(nodeId || '').trim().toUpperCase();
  const out = [];
  for (const [id, cs] of Object.entries(reg.cutscenes)) {
    const t = cs.trigger;
    if (!t || t.type !== type) continue;
    if (String(t.nodeId || '').trim().toUpperCase() !== wantNode) continue;
    out.push(id);
  }
  return out;
}

/** Every media file the registry refers to (relative to `public/`), for precache lists and audits. */
export function listRegistryMediaFiles(reg = MEDIA_REGISTRY) {
  const files = new Set();
  const p = reg.paths || {};
  for (const [id, cs] of Object.entries(reg.cutscenes)) {
    if (cs.video === null) continue;
    files.add(cs.video?.file || `${p.video}/${id}.mp4`);
    if (cs.video?.nativeAudio) files.add(cs.video?.masterAudio || `${p.cutsceneMasterAudio}/${id}.m4a`);
  }
  for (const [id, vl] of Object.entries(reg.voiceLines)) files.add(vl.file || `${p.vo}/${id}.m4a`);
  for (const tr of Object.values(reg.music)) files.add(tr.url);
  for (const id of Object.keys(reg.sfx)) files.add(`${p.sfx}/${id}.m4a`);
  return [...files];
}
