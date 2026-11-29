/**
 * Infinity Blade (2010, v1.0-v1.4) — Canonical 3D Character Animation Manifest &
 * Directional Hit-React / Clash-Strain Routing (`public/js/game/animation_manifest.js`).
 *
 * Maps incoming 8-way strike vectors (`LEFT` / `RIGHT` / `OVERHEAD` / `HEAVY`) to
 * biomechanically distinct directional hit-recoil clips (`Hit_React_Left`, `Hit_React_Right`,
 * `Hit_React_Heavy`) and locked-blade `Clash_Strain_Loop` with graceful fallback chains.
 */

export const ANIMATION_MANIFEST = Object.freeze({
  // Directional Hit-Recoil Clips (Cycle 09)
  Hit_React_Left: Object.freeze({
    name: 'Hit_React_Left',
    durationSec: 0.62,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Left', 'Hit_React_Light', 'Hit_React']),
  }),
  Hit_React_Right: Object.freeze({
    name: 'Hit_React_Right',
    durationSec: 0.62,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Right', 'Hit_React_Light', 'Hit_React']),
  }),
  Hit_React_Heavy: Object.freeze({
    name: 'Hit_React_Heavy',
    durationSec: 0.84,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Heavy', 'Hit_React', 'Hit_React_Light']),
  }),
  Hit_React_Light: Object.freeze({
    name: 'Hit_React_Light',
    durationSec: 0.54,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Light', 'Hit_React']),
  }),
  Hit_React: Object.freeze({
    name: 'Hit_React',
    durationSec: 0.58,
    loop: false,
    fallbacks: Object.freeze(['Hit_React', 'Hit_React_Light']),
  }),

  // Sword-Clash Tug-of-War Strain Loop (Cycle 09)
  Clash_Strain_Loop: Object.freeze({
    name: 'Clash_Strain_Loop',
    durationSec: 0.90,
    loop: true,
    fallbacks: Object.freeze(['Clash_Strain_Loop', 'Blade_Clash_Loop', 'Block_Idle']),
  }),
  Blade_Clash_Loop: Object.freeze({
    name: 'Blade_Clash_Loop',
    durationSec: 0.90,
    loop: true,
    fallbacks: Object.freeze(['Blade_Clash_Loop', 'Block_Idle']),
  }),

  // Bespoke Boss Entrance Choreographies & Standard Taunt Fallback (Cycle 11)
  Intro_Taunt: Object.freeze({
    name: 'Intro_Taunt',
    durationSec: 1.20,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Raidriar: Object.freeze({
    name: 'Intro_Taunt_Raidriar',
    titanId: 'titan_07',
    durationSec: 1.52,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Raidriar', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_ZeroMech: Object.freeze({
    name: 'Intro_Taunt_ZeroMech',
    titanId: 'titan_28',
    durationSec: 1.56,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_ZeroMech', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Gortoel: Object.freeze({
    name: 'Intro_Taunt_Gortoel',
    titanId: 'titan_25',
    durationSec: 1.50,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Gortoel', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Kuero: Object.freeze({
    name: 'Intro_Taunt_Kuero',
    titanId: 'titan_21',
    durationSec: 1.46,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Kuero', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Ealoseum: Object.freeze({
    name: 'Intro_Taunt_Ealoseum',
    titanId: 'titan_18',
    durationSec: 1.50,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Ealoseum', 'Intro_Taunt', 'Idle_Combat']),
  }),
});

export const CLASH_STRAIN_CLIP_CANDIDATES = ANIMATION_MANIFEST.Clash_Strain_Loop.fallbacks;

export const BOSS_INTRO_TAUNT_BY_TITAN_ID = Object.freeze({
  titan_07: 'Intro_Taunt_Raidriar',
  titan_28: 'Intro_Taunt_ZeroMech',
  titan_25: 'Intro_Taunt_Gortoel',
  titan_21: 'Intro_Taunt_Kuero',
  titan_18: 'Intro_Taunt_Ealoseum',
});

/**
 * Resolves ordered boss entrance animation clip candidates for a given Titan ID or spec,
 * prioritizing the 5 bespoke Cycle 11 Deathless/Mech intros with graceful fallback to
 * `'Intro_Taunt'` and `'Idle_Combat'`.
 */
export function resolveBossIntroTauntCandidates(titanOrId) {
  const titanId = String(
    typeof titanOrId === 'string'
      ? titanOrId
      : titanOrId?.id || titanOrId?.titanId || ''
  ).trim();
  const bespokeClip = BOSS_INTRO_TAUNT_BY_TITAN_ID[titanId];
  if (bespokeClip && ANIMATION_MANIFEST[bespokeClip]) {
    return ANIMATION_MANIFEST[bespokeClip].fallbacks;
  }
  return ANIMATION_MANIFEST.Intro_Taunt.fallbacks;
}

/**
 * Resolves ordered clip candidates (`Hit_React_Left` / `Hit_React_Right` / `Hit_React_Heavy`)
 * from an incoming strike's 2D screen-space travel vector `(slashDirX, slashDirY)` and heaviness.
 *
 * - Heavy finishers, chops, unblockables, or vertical overhead cleaves (`slashDirY < -0.5 && |slashDirX| <= 0.25`)
 *   buckle the defender via `Hit_React_Heavy`.
 * - Strikes traveling toward `-X` (`slashDirX < -0.25`, e.g., `R -> L` / `UR -> DL` / `DR -> UL`)
 *   whip the defender via `Hit_React_Left`.
 * - Strikes traveling toward `+X` (`slashDirX > +0.25`, e.g., `L -> R` / `UL -> DR` / `DL -> UR`)
 *   whip the defender via `Hit_React_Right`.
 */
export function resolveDirectionalHitReactCandidates({
  slashDirX = 0,
  slashDirY = 0,
  isHeavy = false,
} = {}) {
  const dx = Number(slashDirX) || 0;
  const dy = Number(slashDirY) || 0;
  const isVerticalOverhead = Math.abs(dx) <= 0.25 && dy < -0.5;

  if (isHeavy || isVerticalOverhead) {
    if (dx < -0.25) {
      return ['Hit_React_Heavy', 'Hit_React_Left', 'Hit_React', 'Hit_React_Light'];
    }
    if (dx > 0.25) {
      return ['Hit_React_Heavy', 'Hit_React_Right', 'Hit_React', 'Hit_React_Light'];
    }
    return ['Hit_React_Heavy', 'Hit_React', 'Hit_React_Light'];
  }

  if (dx < -0.25) {
    return ['Hit_React_Left', 'Hit_React_Light', 'Hit_React'];
  }
  if (dx > 0.25) {
    return ['Hit_React_Right', 'Hit_React_Light', 'Hit_React'];
  }
  return ['Hit_React_Light', 'Hit_React'];
}
