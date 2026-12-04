#!/usr/bin/env node
/**
 * Headless difficulty probe for the climb: plays each node's real encounter
 * (computeNodeEncounterSpec + CombatFSM via EbbGame.enterNode) with a scripted
 * "average player" and reports win rate, fight length and HP left.
 *
 *   node tools/qa/sim_early_curve.mjs [--skill 0.55] [--runs 20] [--nodes NODE_01,NODE_05] [--fresh]
 *
 * Nodes default to every climb node (`climbNodes()`: the encounter nodes an Ebb-1 run can reach from NODE_01
 * up to and including the first boss, ordered by encounter index).
 *
 * Player state: by default each node is fought with the *expected* character a player has on arriving there
 * (`expectedSlotBefore`): the same scripted player wins every earlier fight of the full-clear Ebb-1 route
 * (retrying a lost fight with the next seed, rewards only from wins), and after each win the game's own victory
 * code pays XP / gold / level-ups; then the player spends skill points (alternating health / attack) and buys the
 * best stat-per-gold store upgrades it can afford (`spendLikeAPlayer`). Every fight starts at full HP (level-ups,
 * armour purchases and potions heal in the game). `--fresh` fights every node with the level-1 starting character.
 *
 * The player model: for each foe swing, with probability `skill` it answers
 * correctly (parry the opposing direction if parryable, else dodge a valid side,
 * else hold block) at a reaction-delayed time inside the parry window; otherwise it
 * does nothing and takes the blow. During break/stun windows it attacks every
 * 0.22-0.34 s. Each seed is a different run (runSeed), so the foe pool and level jitter are sampled.
 * Exported: `simulateFight`, `climbNodes`, `expectedSlotBefore`, `simulateNode`.
 */
import { pathToFileURL } from 'node:url';
import { EbbGame, resolveEnemySwingTrajectory } from '../../public/js/main.js';
import { DUEL_STATES, FIXED_DT } from '../../public/js/combat/combat_fsm.js';
import { DIR, DIR_VECTORS, oppositeDir } from '../../public/js/combat/gestures.js';
import { CASTLE_NODES } from '../../public/js/data/castle_graph.js';
import { ALL_ITEMS, getEffectiveItemSpec, isItemUnlockedInStore } from '../../public/js/data/items_db.js';
import { allocateSkillPoint, buyStoreItem, computePlayerTotals } from '../../public/js/game/progression_xp.js';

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

/** Link conditions an Ebb-1 run can satisfy on its way to the first boss. */
const EBB1_CONDITIONS = new Set(['always', 'auto_after_victory', 'balcony1_not_visited_this_run']);

/**
 * Climb nodes: encounter nodes reachable from NODE_01 on Ebb 1 without passing a boss, plus the first boss(es)
 * reached, ordered by encounter index. `route` is a full-clear order through them (every climb fight once, the
 * boss last), used for the expected character.
 */
export function climbNodes() {
  const seen = new Set(['NODE_01']);
  const queue = ['NODE_01'];
  const out = [];
  while (queue.length) {
    const id = queue.shift();
    const n = CASTLE_NODES[id];
    if (n?.encounter) out.push({ id, encounterIndex: n.encounter.encounterIndex, isBoss: Boolean(n.encounter.isBoss) });
    if (n?.encounter?.isBoss) continue;
    for (const l of n?.outgoingLinks || []) {
      if (!EBB1_CONDITIONS.has(l.condition) || seen.has(l.targetNodeId)) continue;
      seen.add(l.targetNodeId);
      queue.push(l.targetNodeId);
    }
  }
  out.sort((a, b) => a.encounterIndex - b.encounterIndex);
  // bosses last (they end the climb); NODE_14B (Weeded Stair) is fought between NODE_09 and the boss
  return [...out.filter((n) => !n.isBoss), ...out.filter((n) => n.isBoss)];
}

/** Skill points alternate health / attack; then buy the best stat-per-gold upgrade while gold allows. */
export function spendLikeAPlayer(slot) {
  let k = 0;
  while (slot.unspentSkillPoints > 0) {
    allocateSkillPoint(slot, k % 2 === 0 ? 'health' : 'attack', 1);
    k += 1;
  }
  const bought = [];
  const unlock = { ngPlusCycle: slot.ngPlusCycle, ...slot.unlockFlags };
  const value = (st) => (st ? st.health * 1.0 + st.attack * 1.0 + st.shield * 0.25 : 0);
  for (let guard = 0; guard < 8; guard += 1) {
    let best = null;
    for (const item of ALL_ITEMS) {
      if (!item.slot || item.slot === 'ring' || slot.itemProgress[item.id]?.owned || item.price > slot.gold) continue;
      if (!isItemUnlockedInStore(item, unlock)) continue;
      const cur = slot.equipped[item.slot] ? getEffectiveItemSpec(slot.equipped[item.slot]).stats : null;
      const gain = value(getEffectiveItemSpec(item.id).stats) - value(cur);
      if (gain <= 0) continue;
      const score = gain / Math.max(1, item.price);
      if (!best || score > best.score) best = { id: item.id, score };
    }
    if (!best) break;
    if (!buyStoreItem(slot, best.id).ok) break;
    bought.push(best.id);
  }
  slot.currentHP = computePlayerTotals(slot).maxHP;
  return bought;
}

/**
 * Fight one node's encounter. `slot`: a save-slot snapshot to fight with (default: the fresh level-1 character);
 * `runSeed`: picks the foe from the pool and the level jitter (default: derived from `seed`).
 * `keepSlot`: return the slot after the fight (with the game's victory rewards applied) as `slotAfter`.
 */
export async function simulateFight(nodeId, { skill = 0.55, seed = 1, maxSec = 180, slot = null, runSeed = null, keepSlot = false } = {}) {
  const rng = mulberry32(seed);
  const game = new EbbGame({ storageBackend: memStorage(), rng: mulberry32(seed * 7 + 3) });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  if (nodeId !== 'NODE_01' || slot) {
    if (slot) {
      const snap = structuredClone(slot);
      for (const k of Object.keys(snap)) game.slot[k] = snap[k];
      game.slot.currentHP = computePlayerTotals(game.slot).maxHP;
    }
    if (game.slot.currentRun) game.slot.currentRun.runSeed = runSeed ?? 1000 + seed * 7919;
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
  const player = { level: game.slot.level, maxHP: playerMaxHP, attack: computePlayerTotals(game.slot).rawPhysicalDamage };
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
  // let the victory sheathe / reward code run
  for (let k = 0; k < 240 && game.phase === 'VICTORY_SHEATHE'; k += 1) game.stepFrame(FIXED_DT);
  const fsm = game.combatFSM;
  const res = {
    nodeId,
    foe,
    player,
    won: won || (game.phase !== 'COMBAT' && !lost && game.phase !== 'MODAL') || (fsm?.foe?.hp ?? 1) <= 0,
    lost,
    sec: +t.toFixed(1),
    hpLeftFrac: fsm ? +(fsm.player.hp / playerMaxHP).toFixed(2) : null,
    phase: game.phase,
  };
  if (game.ui?.activeScreen === 'DEFEAT') res.lost = true;
  if (keepSlot) res.slotAfter = structuredClone(game.slot);
  game.destroy();
  return res;
}

const _expectedCache = new Map();

/**
 * The character a player of this skill has on reaching `nodeId` along the full-clear route of `climbNodes()`:
 * every earlier route fight won by the same scripted player (a loss is retried with the next seed, up to 8 tries;
 * rewards come only from wins, paid by the game's own victory code), then `spendLikeAPlayer` after each win.
 */
export async function expectedSlotBefore(nodeId, { skill = 0.55, seed = 1 } = {}) {
  const route = climbNodes().map((n) => n.id);
  const idx = route.indexOf(nodeId);
  if (idx <= 0) return { slot: null, log: [] };
  const key = `${skill}|${seed}|${nodeId}`;
  if (_expectedCache.has(key)) return _expectedCache.get(key);
  const prev = idx > 1 ? await expectedSlotBefore(route[idx - 1], { skill, seed }) : { slot: null, log: [] };
  const fightNode = route[idx - 1];
  let res = null;
  let tries = 0;
  for (; tries < 8; tries += 1) {
    res = await simulateFight(fightNode, { skill, seed: seed * 101 + tries, slot: prev.slot, keepSlot: true });
    if (res.won && !res.lost) break;
  }
  const slot = res?.slotAfter || structuredClone(prev.slot);
  const bought = spendLikeAPlayer(slot);
  const t = computePlayerTotals(slot);
  const out = {
    slot,
    log: [...prev.log, { won: fightNode, tries: tries + 1, level: slot.level, gold: slot.gold, maxHP: t.maxHP, attack: t.rawPhysicalDamage, shield: t.maxShieldHP, bought }],
  };
  _expectedCache.set(key, out);
  return out;
}

/** Win rate etc. for one node over `runs` seeds, fighting with the expected character (or the fresh one). */
export async function simulateNode(nodeId, { skill = 0.55, runs = 12, fresh = false, firstSeed = 1 } = {}) {
  const exp = fresh ? { slot: null, log: [] } : await expectedSlotBefore(nodeId, { skill });
  const rs = [];
  for (let s = firstSeed; s < firstSeed + runs; s += 1) rs.push(await simulateFight(nodeId, { skill, seed: s, slot: exp.slot }));
  const fights = rs.filter((r) => !r.noFight);
  const wins = fights.filter((r) => r.won && !r.lost);
  return {
    nodeId,
    player: fights[0]?.player || null,
    foes: [...new Set(fights.map((r) => `${r.foe.id} L${r.foe.level} hp${r.foe.maxHP} dmg${r.foe.slash}`))],
    winRate: fights.length ? +(wins.length / fights.length).toFixed(2) : null,
    meanSec: fights.length ? +(fights.reduce((a, r) => a + r.sec, 0) / fights.length).toFixed(1) : null,
    meanHpLeftOnWin: wins.length ? +(wins.reduce((a, r) => a + r.hpLeftFrac, 0) / wins.length).toFixed(2) : null,
    noFight: rs.length - fights.length,
    progression: exp.log,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1] : d;
  };
  const skill = Number(opt('skill', 0.55));
  const runs = Number(opt('runs', 12));
  const fresh = args.includes('--fresh');
  const nodes = opt('nodes', null) ? String(opt('nodes')).split(',') : climbNodes().map((n) => n.id);
  const out = {};
  for (const n of nodes) {
    const r = await simulateNode(n, { skill, runs, fresh });
    delete r.nodeId;
    if (!args.includes('--log')) r.progression = r.progression.slice(-1);
    out[n] = r;
  }
  console.log(JSON.stringify({ skill, runs, playerState: fresh ? 'fresh level 1' : 'expected (full-clear route, store upgrades)', nodes: out }, null, 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
