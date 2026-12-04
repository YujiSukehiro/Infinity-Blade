// Media counts for assertions, read straight from public/assets/data/media_registry.json (not through the
// game's JS tables), so tests follow the registry when content is added and still catch a table that drifts
// from it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MEDIA_REGISTRY_FILE = path.resolve(HERE, '..', '..', 'public', 'assets', 'data', 'media_registry.json');
export const MEDIA_REGISTRY_JSON = JSON.parse(fs.readFileSync(MEDIA_REGISTRY_FILE, 'utf8'));

const reg = MEDIA_REGISTRY_JSON;
const voiceLines = Object.keys(reg.voiceLines).length;
const music = Object.keys(reg.music).length;
const sfx = Object.keys(reg.sfx).length;

/** ids of the cutscenes that have a film, in registry order */
export const FILM_CUTSCENE_IDS = Object.freeze(Object.keys(reg.cutscenes).filter((id) => reg.cutscenes[id].video !== null));
/** ids of the cutscenes without a film (in-engine staging) */
export const IN_ENGINE_CUTSCENE_IDS = Object.freeze(Object.keys(reg.cutscenes).filter((id) => reg.cutscenes[id].video === null));

export const MEDIA_COUNTS = Object.freeze({
  /** every registered cutscene */
  cutscenes: Object.keys(reg.cutscenes).length,
  /** the directed story scenes (`cutsceneOrder`) */
  directedCutscenes: reg.cutsceneOrder.length,
  /** spec beats summed over the directed story scenes */
  directedCutsceneBeats: reg.cutsceneOrder.reduce((n, id) => n + reg.cutscenes[id].spec.beats.length, 0),
  /** cutscenes whose sound is a continuous master track */
  nativeAudioCutscenes: Object.values(reg.cutscenes).filter((c) => c.video && c.video.nativeAudio).length,
  /** cutscenes that have a film (`video` not null); the rest play as in-engine staging until a master exists */
  cutsceneFilms: Object.values(reg.cutscenes).filter((c) => c.video !== null).length,
  voiceLines,
  music,
  sfx,
  /** VO + SFX + music files (cutscene masters not included) */
  audioFiles: voiceLines + music + sfx,
});
