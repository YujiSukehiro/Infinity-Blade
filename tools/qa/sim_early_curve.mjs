#!/usr/bin/env node
/**
 * Headless difficulty probe for the early climb: plays each node's real encounter
 * (computeNodeEncounterSpec + CombatFSM via EbbGame.enterNode) with a scripted
 * "average player" and reports win rate, fight length and HP left.
 *
 *   node tools/qa/sim_early_curve.mjs [--skill 0.55] [--runs 20] [--nodes NODE_01,NODE_02,NODE_04]
 *
 * The player model: for each foe swing, with probability `skill` it answers
 * correctly (parry the opposing direction if parryable, else dodge a valid side,
 * else hold block) at a reaction-delayed time inside the parry window; otherwise it
 * does nothing and takes the blow. During break/stun windows it attacks every
 * 0.22-0.34 s. Exported as `simulateFight` for tests.
 */
import { pathToFileURL } from 'node:url';
import { EbbGame, resolveEnemySwingTrajectory } from '../../public/js/main.js';
import { DUEL_STATES, FIXED_DT } from '../../public/js/combat/combat_fsm.js';
import { DIR, DIR_VECTORS, oppositeDir } from '../../public/js/combat/gestures.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parryDir(sw) {
  const p = resolveEnemySwingTrajectory(sw);
  return typeof p?.travelDir === 'number' ? oppositeDir(p.travelDir) : DIR.L;
}

export async function simulateFight(nodeId, { skill = 0.55, seed = 1, maxSec = 180 } = {}) {
  const rng = mulberry32(seed);
  const game = new EbbGame({ storageBackend: memStorage(), rng: mulberry32(seed * 7 + 3) });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  if (nodeId !== 'NODE_01') {
    game.slot.currentNodeId = nodeId;
    await game.enterNode(nodeId, { autoEngage: true, skipIntro: true });
  }
  const fsm0 = game.combatFSM;
  if (!fsm0 || game.phase !== 'COMBAT') {
    game.destroy();
    return { nodeId, noFight: true };
  }
  const foe = { id: fsm0.foe.id, level: fsm0.foe.level, maxHP: fsm0.foe.maxHP, slash: fsm0.foe.slashDamage };
  const playerMaxHP = fsm0.player.maxHP;
  let handled = null;
  let plan = null; // {at, act}
  let nextAttack = 0;
  let t = 0;
  let blockUntil = -1;
  let won = false;
  let lost = false;
  game.combatFSM.onEvent = ((orig) => (e) => {
    if (e.type === 'BATTLE_VICTORY' || e.type === 'FOE_DEFEATED') won = true;
    if (e.type === 'BATTLE_DEFEAT') lost = true;
    return orig?.(e);
  })(game.combatFSM.onEvent);
  while (t < maxSec && game.phase === 'COMBAT' && !lost) {
    const fsm = game.combatFSM;
    if (!fsm) break;
    const st = fsm.state;
    if (st === DUEL_STATES.FINISHING_BONUS_PHASE) won = true;
    const sw = fsm.currentSwing;
    if ((st === DUEL_STATES.FOE_WINDUP || st === DUEL_STATES.FOE_ACTIVE_SWING) && sw && sw !== handled) {
      handled = sw;
      const remaining = (sw.scaledWindupSec || 0.55) - fsm.swingElapsedSec;
      const lead = sw.lateWindupParryLeadSec ?? 0.38;
      // reaction lands somewhere in the window [remaining - lead, remaining) with human jitter
      const at = t + Math.max(0, remaining - lead) + rng() * Math.min(lead, 0.3);
      if (rng() < skill) {
        if (sw.parryable !== false) plan = { at, act: 'parry', sw };
        else if (sw.validDodges?.length) plan = { at: t + Math.max(0, remaining - 0.3), act: 'dodge', sw };
        else plan = { at: t, act: 'block', sw };
      } else plan = null;
    }
    if (plan && t >= plan.at && fsm.currentSwing === plan.sw) {
      if (plan.act === 'parry') {
        const d = parryDir(plan.sw);
        fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
      } else if (plan.act === 'dodge') {
        fsm.handleIntent({ type: 'DODGE_START', side: plan.sw.validDodges[0] });
      } else {
        fsm.handleIntent({ type: 'BLOCK_START' });
        blockUntil = t + 0.9;
      }
      plan = null;
    }
    if (blockUntil > 0 && t > blockUntil) {
      fsm.handleIntent({ type: 'BLOCK_END' });
      blockUntil = -1;
    }
    if (st === DUEL_STATES.SWORD_CLASH_QTE && rng() < 0.25) fsm.handleIntent({ type: 'CLASH_TAP' });
    if (st === DUEL_STATES.STAB_OPPORTUNITY && fsm.stabManager?.activeReticle && rng() < 0.1) {
      const r = fsm.stabManager.activeReticle;
      fsm.handleIntent({ type: 'STAB_KEY_TAP', x: r.x, yUp: r.yUp });
    }
    if ((st === DUEL_STATES.BREAK_STUN_WINDOW || st === DUEL_STATES.FINISHING_BONUS_PHASE) && t >= nextAttack) {
      const d = Math.floor(rng() * 8);
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
      nextAttack = t + 0.22 + rng() * 0.12;
    }
    game.stepFrame(FIXED_DT);
    t += FIXED_DT;
  }
  const fsm = game.combatFSM;
  const res = {
    nodeId,
    foe,
    won: won || (game.phase !== 'COMBAT' && !lost && game.phase !== 'MODAL') || (fsm?.foe?.hp ?? 1) <= 0,
    lost,
    sec: +t.toFixed(1),
    hpLeftFrac: fsm ? +(fsm.player.hp / playerMaxHP).toFixed(2) : null,
    phase: game.phase,
  };
  if (game.ui?.activeScreen === 'DEFEAT') res.lost = true;
  game.destroy();
  return res;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : d;
  };
  const skill = Number(opt('skill', 0.55));
  const runs = Number(opt('runs', 12));
  const nodes = String(opt('nodes', 'NODE_01,NODE_02,NODE_04')).split(',');
  const out = {};
  for (const n of nodes) {
    const rs = [];
    for (let s = 1; s <= runs; s += 1) rs.push(await simulateFight(n, { skill, seed: s }));
    const fights = rs.filter((r) => !r.noFight);
    const wins = fights.filter((r) => r.won && !r.lost);
    out[n] = {
      foes: [...new Set(fights.map((r) => `${r.foe.id} L${r.foe.level} hp${r.foe.maxHP} dmg${r.foe.slash}`))],
      winRate: fights.length ? +(wins.length / fights.length).toFixed(2) : null,
      meanSec: fights.length ? +(fights.reduce((a, r) => a + r.sec, 0) / fights.length).toFixed(1) : null,
      meanHpLeftOnWin: wins.length ? +(wins.reduce((a, r) => a + r.hpLeftFrac, 0) / wins.length).toFixed(2) : null,
      noFight: rs.length - fights.length,
    };
  }
  console.log(JSON.stringify({ skill, runs, nodes: out }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
