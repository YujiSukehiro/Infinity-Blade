#!/usr/bin/env node
/**
 * Keeps the files derived from public/assets/data/media_registry.json in step with it.
 *
 *   node tools/media_registry/sync_catalogs.mjs            # validate the registry, rewrite the derived files
 *   node tools/media_registry/sync_catalogs.mjs --check    # exit 1 if anything is invalid, missing or out of date
 *   node tools/media_registry/sync_catalogs.mjs --public-root DIR   # work on DIR/assets/... instead of public/
 *
 * Derived file: assets/data/voice_lines.json, the catalog (voice profiles, voice lines with their Klatt cues,
 * cutscene specs) that audits and tests read. It is produced by importing the game's own modules, so it is
 * exactly what the game builds from the registry at boot.
 *
 * The check also reports registry entries whose media file is not on disk. tools/google_import/ingest.py runs
 * this after it changes the registry.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const rootIdx = args.indexOf('--public-root');
const publicRoot = rootIdx >= 0 ? path.resolve(args[rootIdx + 1]) : path.join(REPO_ROOT, 'public');

const registryFile = path.join(publicRoot, 'assets', 'data', 'media_registry.json');
if (!fs.existsSync(registryFile)) {
  console.error(`media registry not found: ${registryFile}`);
  process.exit(2);
}
// The modules always live in the repository; with --public-root only the data files come from elsewhere.
const modulesRoot = fs.existsSync(path.join(publicRoot, 'js', 'data', 'media_registry.js')) ? publicRoot : path.join(REPO_ROOT, 'public');
if (modulesRoot !== publicRoot) {
  console.error('--public-root needs its own copy of js/ (the modules read the registry that sits next to them)');
  process.exit(2);
}
const imp = (rel) => import(pathToFileURL(path.join(modulesRoot, rel)).href);

let registryModule;
let dialogue;
try {
  registryModule = await imp('js/data/media_registry.js');
  dialogue = await imp('js/data/dialogue_skerrant.js');
} catch (err) {
  console.error(`media registry failed to load: ${err.message}`);
  process.exit(1);
}

const problems = [];
const notes = [];
const reg = registryModule.MEDIA_REGISTRY;
// A missing media file fails --check; a plain sync only counts them (a scratch root may hold no media at all).
let missingMedia = 0;
for (const rel of registryModule.listRegistryMediaFiles(reg)) {
  if (fs.existsSync(path.join(publicRoot, rel))) continue;
  missingMedia += 1;
  if (check) problems.push(`missing media file: ${rel}`);
}
if (!check && missingMedia > 0) notes.push(`${missingMedia} registered media files are not on disk (run with --check to list them)`);
for (const [id, cs] of Object.entries(reg.cutscenes)) {
  if (Array.isArray(cs.shots) && Number.isFinite(cs.video?.durationSec)) {
    const sum = cs.shots.reduce((n, s) => n + Number(s.durationSec), 0);
    if (Math.abs(sum - cs.video.durationSec) > 0.25) {
      problems.push(`cutscene ${id}: shots add up to ${sum.toFixed(3)}s but video.durationSec is ${cs.video.durationSec}`);
    }
  }
  const mt = cs.spec?.musicTrack;
  if (mt && !reg.music[mt]) problems.push(`cutscene ${id}: musicTrack ${mt} is not in music`);
  const nt = cs.audioTransition?.nextTrackId;
  if (nt && !reg.music[nt]) problems.push(`cutscene ${id}: audioTransition.nextTrackId ${nt} is not in music`);
}

const voiceLinesFile = path.join(publicRoot, 'assets', 'data', 'voice_lines.json');
const catalogText = `${JSON.stringify(JSON.parse(JSON.stringify(dialogue.VOICE_LINES_CATALOG)), null, 2)}\n`;
const oldText = fs.existsSync(voiceLinesFile) ? fs.readFileSync(voiceLinesFile, 'utf8') : null;
if (oldText !== catalogText) {
  if (check) problems.push('assets/data/voice_lines.json is out of date: run node tools/media_registry/sync_catalogs.mjs');
  else {
    fs.writeFileSync(voiceLinesFile, catalogText);
    notes.push('rewrote assets/data/voice_lines.json');
  }
}

const counts = registryModule.getMediaCounts(reg);
console.log(
  `media registry: ${counts.cutscenes} cutscenes (${counts.directedCutscenes} directed, ${counts.directedCutsceneBeats} beats), ` +
    `${counts.voiceLines} voice lines, ${counts.music} music tracks, ${counts.sfx} sfx`
);
for (const n of notes) console.log(n);
for (const p of problems) console.error(`PROBLEM: ${p}`);
process.exit(problems.length ? 1 : 0);
