// Written by tools/character_contract/install_character.py --role hero --target hero (via install_cast.py).
// The player character's own body. The game wears it whatever armour is equipped (armour keeps its stats);
// ?hero=0 falls back to the per-armour hero_arm_NN bodies, and so does a failed load.
export const HERO_CAST_BODY = Object.freeze({
  id: 'odalie_renn',
  name: 'Odalie Renn',
  modelPath: 'assets/models/characters/cast/odalie_renn.glb',
  source: 'odalie_renn_cast_animated.glb',
  // the body wears its own head and hair: no helmet item is attached; the shield and weapon items still are
  wearsHelmet: false,
});
