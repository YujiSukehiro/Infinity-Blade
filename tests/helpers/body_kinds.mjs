/**
 * The two fighter / hero body kinds the game can show (cast bodies are the default; ?cast=0&hero=0 is the fallback)
 * and the gameplay facts tests assert the same way for both.
 */
import { getFoeById } from '../../public/js/data/enemies_db.js';
import { HERO_CAST_BODY } from '../../public/js/data/hero_body.js';

export const BODY_KINDS = Object.freeze([
  Object.freeze({ name: 'cast', query: '' }),
  Object.freeze({ name: 'legacy', query: '&cast=0&hero=0' }),
]);

const urlOf = (inst) => String(inst?.url || inst?._assetRef?.url || '');

/** The instance is fighter `foeId`, drawn with one of that fighter's bodies (old modelPath or cast castModelPath). */
export function isFoeBody(inst, foeId) {
  const db = getFoeById(foeId);
  const url = urlOf(inst);
  return Boolean(inst && db && (inst.foeId === foeId || url === db.modelPath || url === db.castModelPath) && (url === db.modelPath || url === db.castModelPath));
}

/** Every fighter instance on stage, whatever its body kind. */
export function fighterInstances(game) {
  return [...game.renderer.instances].filter((inst) => inst !== game.sceneActors?.hero && urlOf(inst) !== HERO_CAST_BODY.modelPath
    && (Boolean(inst.foeId) || /foe_\d+/.test(urlOf(inst)) || /characters\/cast\//.test(urlOf(inst))));
}

/** The hero wears the equipped helmet: attached, unless her body wears its own head (hero_body.js wearsHelmet:false). */
export function heroWearsEquippedHelmet(hero) {
  return Boolean(hero?._spawnedEquippedIds?.helmet) && (hero._wearsHelmet === false || hero.attachments.has('helmet'));
}

/** The actor holds a weapon in `slot`: an attached item or a weapon declared as part of its body (asset.extras.weapons). */
export function holdsWeapon(actor, slot = 'weapon') {
  return typeof actor?.hasWeaponSegment === 'function' ? actor.hasWeaponSegment(slot) : Boolean(actor?.attachments?.has(slot));
}
