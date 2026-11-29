/**
 * Infinity Blade (2010, v1.0-v1.4) - Slow-Mo Magic Rune Canvas & Hybrid
 * Topological + `$P` Point-Cloud Multi-Stroke Gesture Recognizer.
 *
 * Implements all 8 canonical IB1 castable spells (`fire`, `ice`, `shock`,
 * `poison`, `light`, `dark`, `heal`, `shield`) across Tiers 1..6:
 *   - Fire:   `O` (Closed circle loop)
 *   - Ice:    `┐` (Right -> Down hooked corner) OR `|` (Straight vertical line)
 *   - Shock:  `/_/` (`Z` / `N` / Lightning zig-zag with >= 2 acute turns)
 *   - Poison: `X` (2 crossed diagonal strokes) OR 1-stroke hourglass / figure-8
 *   - Light:  `/\` (Upward caret / triangle peak)
 *   - Dark:   `\/` (Single sharp downward `V` valley)
 *   - Heal:   `|_|` (Open-top `U`-cup / box with 2 bottom corners; disambiguated
 *                    cleanly from `Dark \/` and `Shock /_/` on `Thorne` #22!)
 *   - Shield: `| |` (2 parallel vertical strokes) OR `∩` (1-stroke top-closed arch)
 *
 * Note: `Drain` is strictly a passive weapon/shield element in IB1 (never on any
 * of the 23 Magic Rings).
 */

export const RUNE_CONSTANTS = Object.freeze({
  SLOW_MO_TIME_SCALE: 0.12,
  DRAW_TIMEOUT_REAL_SEC: 2.60,
  MULTI_STROKE_GRACE_REAL_SEC: 0.44,
  CAST_ANIMATION_SEC: 0.90,
  MIN_COOLDOWN_FLOOR_SEC: 1.50,
  MAGIC_COOLDOWN_DIVISOR: 185.0,
  MIN_CONFIDENCE: 0.74,
  RESAMPLE_POINTS: 32,
});

/**
 * Canonical IB1 8-spell Tier 1..6 potency & status table (`02` Sec 5.2 & `01` Sec 6.4).
 */
export const CANONICAL_SPELLS = Object.freeze({
  fire: Object.freeze({
    id: 'fire',
    name: 'Fire',
    element: 'fire',
    opposes: 'ice',
    tiers: Object.freeze([0, 120, 220, 350, 520, 750, 1050]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotRatioPerTick: 0,
    chillSpeedScale: 1.0,
    chillDurationSec: 0,
  }),
  ice: Object.freeze({
    id: 'ice',
    name: 'Ice',
    element: 'ice',
    opposes: 'fire',
    tiers: Object.freeze([0, 110, 200, 320, 480, 700, 980]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotRatioPerTick: 0,
    chillSpeedScale: 0.85,
    chillDurationSec: 5.0,
  }),
  shock: Object.freeze({
    id: 'shock',
    name: 'Shock',
    element: 'shock',
    opposes: 'poison',
    tiers: Object.freeze([0, 130, 240, 380, 560, 800, 1120]),
    upfrontRatio: 0.50,
    dotTicks: 5,
    dotRatioPerTick: 0.15, // 50% + 5 * 15% = 125% total
    chillSpeedScale: 1.0,
    chillDurationSec: 0,
  }),
  poison: Object.freeze({
    id: 'poison',
    name: 'Poison',
    element: 'poison',
    opposes: 'shock',
    tiers: Object.freeze([0, 140, 260, 410, 600, 860, 1200]),
    upfrontRatio: 0.35,
    dotTicks: 8,
    dotRatioPerTick: 0.125, // 35% + 8 * 12.5% = 135% total
    chillSpeedScale: 1.0,
    chillDurationSec: 0,
  }),
  light: Object.freeze({
    id: 'light',
    name: 'Light',
    element: 'light',
    opposes: 'dark',
    tiers: Object.freeze([0, 130, 240, 380, 560, 800, 1120]),
    upfrontRatio: 0.50,
    dotTicks: 5,
    dotRatioPerTick: 0.15, // 50% + 5 * 15% = 125% total
    chillSpeedScale: 1.0,
    chillDurationSec: 0,
  }),
  dark: Object.freeze({
    id: 'dark',
    name: 'Dark',
    element: 'dark',
    opposes: 'light',
    tiers: Object.freeze([0, 135, 250, 400, 580, 830, 1160]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotRatioPerTick: 0,
    chillSpeedScale: 1.0,
    chillDurationSec: 0,
  }),
  heal: Object.freeze({
    id: 'heal',
    name: 'Heal',
    element: null,
    opposes: null,
    tiers: Object.freeze([0, 150, 275, 425, 600, 850, 1150]),
    isUtility: true,
  }),
  shield: Object.freeze({
    id: 'shield',
    name: 'Shield',
    element: null,
    opposes: null,
    tiers: Object.freeze([0, 12, 22, 35, 50, 75, 105]),
    isUtility: true,
  }),
});

export function computeSpellPotencyMultiplier(totalMagicStat) {
  return 1.0 + 0.01 * Math.max(0, totalMagicStat - 10);
}

export function computeRingCooldownSec(baseCooldownSec, totalMagicStat) {
  if (!baseCooldownSec || baseCooldownSec <= 0) return RUNE_CONSTANTS.MIN_COOLDOWN_FLOOR_SEC;
  const scaled = baseCooldownSec * (1.0 - totalMagicStat / RUNE_CONSTANTS.MAGIC_COOLDOWN_DIVISOR);
  return Math.max(RUNE_CONSTANTS.MIN_COOLDOWN_FLOOR_SEC, scaled);
}

/* -------------------------------------------------------------------------- */
/* Polyline & `$P` Point-Cloud Math Utilities                                 */
/* -------------------------------------------------------------------------- */

function strokePathLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].yUp - pts[i - 1].yUp);
  }
  return len;
}

function computeBoundingBox(strokes) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.yUp < minY) minY = p.yUp;
      if (p.yUp > maxY) maxY = p.yUp;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, diag: 0 };
  }
  const width = maxX - minX;
  const height = maxY - minY;
  return { minX, maxX, minY, maxY, width, height, diag: Math.hypot(width, height) };
}

function resampleStrokes(strokes, n = RUNE_CONSTANTS.RESAMPLE_POINTS) {
  let totalLen = 0;
  for (const s of strokes) totalLen += strokePathLength(s);
  if (totalLen < 1e-5) return [];

  const interval = totalLen / (n - 1);
  const out = [];
  for (let sIdx = 0; sIdx < strokes.length; sIdx += 1) {
    const pts = strokes[sIdx].map((p) => ({ x: p.x, yUp: p.yUp, strokeId: sIdx }));
    if (pts.length === 0) continue;
    if (out.length === 0) out.push(pts[0]);
    let acc = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const pPrev = pts[i - 1];
      const pCurr = pts[i];
      const d = Math.hypot(pCurr.x - pPrev.x, pCurr.yUp - pPrev.yUp);
      if (acc + d >= interval && d > 1e-6) {
        const t = (interval - acc) / d;
        const q = {
          x: pPrev.x + t * (pCurr.x - pPrev.x),
          yUp: pPrev.yUp + t * (pCurr.yUp - pPrev.yUp),
          strokeId: sIdx,
        };
        out.push(q);
        pts.splice(i, 0, q);
        acc = 0;
      } else {
        acc += d;
      }
    }
  }
  while (out.length < n && out.length > 0) {
    out.push({ ...out[out.length - 1] });
  }
  return out.slice(0, n);
}

function normalizePointCloud(points) {
  if (points.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.yUp < minY) minY = p.yUp;
    if (p.yUp > maxY) maxY = p.yUp;
    cx += p.x;
    cy += p.yUp;
  }
  cx /= points.length;
  cy /= points.length;
  const scale = Math.max(maxX - minX, maxY - minY, 1e-5);
  return points.map((p) => ({
    x: (p.x - cx) / scale,
    yUp: (p.yUp - cy) / scale,
    strokeId: p.strokeId,
  }));
}

function greedyCloudDistance(ptsA, ptsB) {
  const n = Math.min(ptsA.length, ptsB.length);
  if (n === 0) return Infinity;
  const matched = new Uint8Array(n);
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    let minDist = Infinity;
    let bestJ = 0;
    for (let j = 0; j < n; j += 1) {
      if (matched[j]) continue;
      const d = Math.hypot(ptsA[i].x - ptsB[j].x, ptsA[i].yUp - ptsB[j].yUp);
      if (d < minDist) {
        minDist = d;
        bestJ = j;
      }
    }
    matched[bestJ] = 1;
    sum += minDist;
  }
  return sum / n;
}

function segmentsIntersect(a, b, c, d) {
  const ccw = (p1, p2, p3) =>
    (p3.yUp - p1.yUp) * (p2.x - p1.x) - (p2.yUp - p1.yUp) * (p3.x - p1.x);
  const d1 = ccw(c, d, a);
  const d2 = ccw(c, d, b);
  const d3 = ccw(a, b, c);
  const d4 = ccw(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
         ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function hasSelfOrCrossIntersection(strokes) {
  if (strokes.length >= 2) {
    const s0 = resampleStrokes([strokes[0]], 16);
    const s1 = resampleStrokes([strokes[1]], 16);
    for (let i = 0; i < s0.length - 1; i += 1) {
      for (let j = 0; j < s1.length - 1; j += 1) {
        if (segmentsIntersect(s0[i], s0[i + 1], s1[j], s1[j + 1])) return true;
      }
    }
  }
  if (strokes.length === 1) {
    const pts = resampleStrokes(strokes, 24);
    // Exclude very first & very last segment pair so closed circle/square closure isn't counted as an X cross
    for (let i = 1; i < pts.length - 3; i += 1) {
      for (let j = i + 3; j < pts.length - 2; j += 1) {
        if (segmentsIntersect(pts[i], pts[i + 1], pts[j], pts[j + 1])) return true;
      }
    }
  }
  return false;
}

function buildTemplates() {
  const poly = (coordsList) => {
    const strokes = coordsList.map((strokeCoords) =>
      strokeCoords.map(([x, yUp]) => ({ x, yUp }))
    );
    return normalizePointCloud(resampleStrokes(strokes, RUNE_CONSTANTS.RESAMPLE_POINTS));
  };

  // Circle points
  const circlePts = [];
  for (let i = 0; i <= 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    circlePts.push([Math.cos(a) * 50, Math.sin(a) * 50]);
  }

  return [
    { spell: 'fire', cloud: poly([circlePts]) },
    { spell: 'ice', cloud: poly([[[0, 100], [0, 0]]]) },
    { spell: 'ice', cloud: poly([[[0, 100], [32, 100], [32, 0]]]) }, // Official IB1 `┐` hook
    { spell: 'shock', cloud: poly([[[70, 100], [10, 52], [80, 52], [15, 0]]]) },
    { spell: 'shock', cloud: poly([[[10, 100], [85, 100], [15, 0], [90, 0]]]) },
    { spell: 'poison', cloud: poly([[[0, 100], [100, 0]], [[100, 100], [0, 0]]]) },
    { spell: 'poison', cloud: poly([[[0, 100], [100, 0], [0, 0], [100, 100], [0, 100]]]) },
    { spell: 'light', cloud: poly([[[0, 0], [50, 100], [100, 0]]]) },
    { spell: 'light', cloud: poly([[[0, 0], [50, 100], [100, 0], [0, 0]]]) },
    { spell: 'dark', cloud: poly([[[0, 100], [50, 0], [100, 100]]]) },
    { spell: 'heal', cloud: poly([[[0, 100], [0, 0], [100, 0], [100, 100]]]) },
    { spell: 'heal', cloud: poly([[[0, 100], [0, 0], [100, 0], [100, 100], [0, 100]]]) },
    { spell: 'shield', cloud: poly([[[0, 100], [0, 0]], [[80, 100], [80, 0]]]) },
    { spell: 'shield', cloud: poly([[[0, 0], [0, 100], [100, 100], [100, 0]]]) }, // `∩` arch
  ];
}

const TEMPLATES = buildTemplates();

/**
 * Recognizes IB1 Magic Rune drawings with exact geometric disambiguation
 * (including `Thorne` #22 `Heal |_|` vs `Dark \/` vs `Shock /_/`) + `$P` fallback.
 */
export class MagicRuneRecognizer {
  /**
   * Score all 8 IB1 spells against `strokes` (`Array<Array<{x, yUp}>>`).
   * If `allowedSpells` (`Array<string>`) is provided, restricts the winner to spells
   * actually present on the equipped Ring.
   */
  recognize(strokes, allowedSpells = null) {
    if (!Array.isArray(strokes) || strokes.length === 0) {
      return { matched: false, spellId: null, confidence: 0, scores: {} };
    }
    const cleanStrokes = strokes.filter((s) => Array.isArray(s) && s.length >= 2);
    if (cleanStrokes.length === 0) {
      return { matched: false, spellId: null, confidence: 0, scores: {} };
    }

    const bbox = computeBoundingBox(cleanStrokes);
    if (bbox.diag < 20) {
      return { matched: false, spellId: null, confidence: 0, scores: {} };
    }

    const scores = {
      fire: 0,
      ice: 0,
      shock: 0,
      poison: 0,
      light: 0,
      dark: 0,
      heal: 0,
      shield: 0,
    };

    const nStrokes = cleanStrokes.length;
    const intersects = hasSelfOrCrossIntersection(cleanStrokes);

    // 1. Multi-stroke topological features (2-stroke `Shield | |` vs 2-stroke `Poison X` vs 2-stroke `Light /_\` vs 3-stroke `Heal`)
    if (nStrokes === 2) {
      const b0 = computeBoundingBox([cleanStrokes[0]]);
      const b1 = computeBoundingBox([cleanStrokes[1]]);
      const len0 = strokePathLength(cleanStrokes[0]);
      const len1 = strokePathLength(cleanStrokes[1]);
      const chord0 = Math.hypot(
        cleanStrokes[0][cleanStrokes[0].length - 1].x - cleanStrokes[0][0].x,
        cleanStrokes[0][cleanStrokes[0].length - 1].yUp - cleanStrokes[0][0].yUp
      );
      const chord1 = Math.hypot(
        cleanStrokes[1][cleanStrokes[1].length - 1].x - cleanStrokes[1][0].x,
        cleanStrokes[1][cleanStrokes[1].length - 1].yUp - cleanStrokes[1][0].yUp
      );
      const straight0 = len0 > 1e-4 ? chord0 / len0 : 0;
      const straight1 = len1 > 1e-4 ? chord1 / len1 : 0;
      const vert0 = b0.height > 1e-4 && b0.width / b0.height < 0.42 && straight0 >= 0.78;
      const vert1 = b1.height > 1e-4 && b1.width / b1.height < 0.42 && straight1 >= 0.78;
      const centerSepX = Math.abs((b0.minX + b0.maxX) * 0.5 - (b1.minX + b1.maxX) * 0.5);

      if (vert0 && vert1 && centerSepX > 20 && !intersects) {
        scores.shield = 0.96;
      } else if (intersects) {
        scores.poison = 0.96;
      } else {
        // Check 2-stroke Light `/_\` (caret `/\` + horizontal base `_`)
        const horiz1 = b1.width > 1e-4 && b1.height / b1.width < 0.35;
        if (horiz1 && b0.height > 20) {
          scores.light = 0.91;
        }
      }
    } else if (nStrokes === 3) {
      // 3-stroke Heal `| _ |`
      scores.heal = 0.88;
    }

    // 2. Single-stroke high-precision geometric feature analysis
    if (nStrokes === 1) {
      const pts = resampleStrokes(cleanStrokes, 32);
      const pStart = pts[0];
      const pEnd = pts[pts.length - 1];
      const totalLen = strokePathLength(cleanStrokes);
      const chordLen = Math.hypot(pEnd.x - pStart.x, pEnd.yUp - pStart.yUp);
      const straightness = totalLen > 1e-4 ? chordLen / totalLen : 0;
      const startEndRatio = bbox.diag > 1e-4 ? chordLen / bbox.diag : 1;
      const aspect = bbox.height > 1e-4 ? bbox.width / bbox.height : 10;

      // Total turning angle & sharp interior corners
      let signedTurnSum = 0;
      let absTurnSum = 0;
      const corners = [];
      const coarse = resampleStrokes(cleanStrokes, 17);
      for (let i = 1; i < coarse.length - 1; i += 1) {
        const v1x = coarse[i].x - coarse[i - 1].x;
        const v1y = coarse[i].yUp - coarse[i - 1].yUp;
        const v2x = coarse[i + 1].x - coarse[i].x;
        const v2y = coarse[i + 1].yUp - coarse[i].yUp;
        const a1 = Math.atan2(v1y, v1x);
        const a2 = Math.atan2(v2y, v2x);
        let da = a2 - a1;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        signedTurnSum += da;
        absTurnSum += Math.abs(da);
        const turnDeg = (Math.abs(da) * 180) / Math.PI;
        if (turnDeg >= 48) {
          if (corners.length === 0 || i - corners[corners.length - 1].idx >= 2) {
            corners.push({
              idx: i,
              turnDeg,
              signedDeg: (da * 180) / Math.PI,
              xNorm: bbox.width > 1e-4 ? (coarse[i].x - bbox.minX) / bbox.width : 0.5,
              yNorm: bbox.height > 1e-4 ? (coarse[i].yUp - bbox.minY) / bbox.height : 0.5,
            });
          } else if (turnDeg > corners[corners.length - 1].turnDeg) {
            corners[corners.length - 1] = {
              idx: i,
              turnDeg,
              signedDeg: (da * 180) / Math.PI,
              xNorm: bbox.width > 1e-4 ? (coarse[i].x - bbox.minX) / bbox.width : 0.5,
              yNorm: bbox.height > 1e-4 ? (coarse[i].yUp - bbox.minY) / bbox.height : 0.5,
            };
          }
        }
      }

      const startYNorm = bbox.height > 1e-4 ? (pStart.yUp - bbox.minY) / bbox.height : 0.5;
      const endYNorm = bbox.height > 1e-4 ? (pEnd.yUp - bbox.minY) / bbox.height : 0.5;
      const startXNorm = bbox.width > 1e-4 ? (pStart.x - bbox.minX) / bbox.width : 0.5;
      const endXNorm = bbox.width > 1e-4 ? (pEnd.x - bbox.minX) / bbox.width : 0.5;

      // Measure horizontal span near bottom 20% and top 20% (crucial for Heal `|_|` vs Dark `\/` vs Shield `∩` vs Light `/\`)
      let bottomMinX = 1;
      let bottomMaxX = 0;
      let topMinX = 1;
      let topMaxX = 0;
      let midCount = 0;
      for (const p of pts) {
        const xn = bbox.width > 1e-4 ? (p.x - bbox.minX) / bbox.width : 0.5;
        const yn = bbox.height > 1e-4 ? (p.yUp - bbox.minY) / bbox.height : 0.5;
        if (yn <= 0.22) {
          if (xn < bottomMinX) bottomMinX = xn;
          if (xn > bottomMaxX) bottomMaxX = xn;
        }
        if (yn >= 0.78) {
          if (xn < topMinX) topMinX = xn;
          if (xn > topMaxX) topMaxX = xn;
        }
        if (xn > 0.25 && xn < 0.75 && yn > 0.25 && yn < 0.75) {
          midCount += 1;
        }
      }
      const bottomSpanRatio = Math.max(0, bottomMaxX - bottomMinX);
      const topSpanRatio = Math.max(0, topMaxX - topMinX);
      const absSignedTurnDeg = (Math.abs(signedTurnSum) * 180) / Math.PI;

      // A) ICE: Straight vertical line `|` OR Official IB1 hooked corner `┐` (`Right -> Down`)
      if (aspect < 0.32 && straightness >= 0.80) {
        scores.ice = 0.97;
      } else if (
        !intersects &&
        corners.length === 1 &&
        startYNorm >= 0.72 &&
        endYNorm <= 0.25 &&
        endXNorm >= startXNorm + 0.35 &&
        corners[0].yNorm >= 0.65 &&
        aspect >= 0.15 &&
        aspect <= 1.25
      ) {
        // `┐` hooked top-left -> top-right -> bottom-right!
        scores.ice = 0.95;
      }

      // B) POISON (1-stroke hourglass / figure-8 with interior self-crossing)
      if (intersects && midCount >= 2) {
        scores.poison = Math.max(scores.poison, 0.93);
      }

      // C) FIRE (`O` closed loop) vs Closed-Square HEAL (`[]`)
      if (startEndRatio < 0.36 && absSignedTurnDeg >= 235 && aspect >= 0.42 && aspect <= 2.3) {
        const sharpRightAngles = corners.filter((c) => c.turnDeg >= 68).length;
        if (sharpRightAngles >= 3 && bottomSpanRatio >= 0.68 && topSpanRatio >= 0.68) {
          // Closed 4-corner box `[]` -> Heal, while also giving Fire moderate score if Ring only has Fire
          scores.heal = Math.max(scores.heal, 0.89);
          scores.fire = Math.max(scores.fire, 0.82);
        } else if (!intersects) {
          scores.fire = Math.max(scores.fire, 0.96);
        }
      }

      // D) HEAL (`|_|` open-top U-cup / bracket) vs DARK (`\/` sharp V-valley)
      //    Thorne (#22) Disambiguation:
      //    - Heal `|_|` starts high, goes down left wall, traverses wide bottom (`bottomSpanRatio >= 0.45`), goes up right wall!
      //    - Dark `\/` converges to a narrow single bottom apex (`bottomSpanRatio < 0.35`, 1 corner at bottom)!
      if (
        !intersects &&
        startYNorm >= 0.62 &&
        endYNorm >= 0.62 &&
        Math.abs(endXNorm - startXNorm) >= 0.45 &&
        aspect >= 0.40 &&
        aspect <= 2.40
      ) {
        const bottomCorners = corners.filter((c) => c.yNorm <= 0.38);
        if (bottomSpanRatio >= 0.44 || bottomCorners.length >= 2) {
          scores.heal = Math.max(scores.heal, 0.95);
        } else if (corners.length === 1 && corners[0].yNorm <= 0.25 && bottomSpanRatio < 0.36) {
          scores.dark = Math.max(scores.dark, 0.95);
        }
      }

      // E) SHIELD (`∩` 1-stroke top-closed arch) vs LIGHT (`/\` sharp upward caret)
      if (
        !intersects &&
        startYNorm <= 0.38 &&
        endYNorm <= 0.38 &&
        Math.abs(endXNorm - startXNorm) >= 0.45 &&
        aspect >= 0.38 &&
        aspect <= 2.40
      ) {
        const topCorners = corners.filter((c) => c.yNorm >= 0.62);
        if (topSpanRatio >= 0.46 || topCorners.length >= 2) {
          scores.shield = Math.max(scores.shield, 0.94);
        } else if (corners.length === 1 && corners[0].yNorm >= 0.75 && topSpanRatio < 0.36) {
          scores.light = Math.max(scores.light, 0.95);
        }
      }

      // F) SHOCK (`/_/` Z / N / Lightning bolt: >= 2 opposing interior turns!)
      if (!intersects && corners.length >= 2 && startEndRatio >= 0.38) {
        let signAlternations = 0;
        for (let i = 1; i < corners.length; i += 1) {
          if (corners[i].signedDeg * corners[i - 1].signedDeg < 0) {
            signAlternations += 1;
          }
        }
        // Ensure U-cup (`|_|`, where both turns bend the SAME sign!) is NEVER misclassified as Shock!
        if (signAlternations >= 1) {
          scores.shock = Math.max(scores.shock, 0.95);
        }
      }
    }

    // 3. Blend with `$P` 32-point normalized cloud matching for forgiving hand-drawn curves
    const candidateCloud = normalizePointCloud(
      resampleStrokes(cleanStrokes, RUNE_CONSTANTS.RESAMPLE_POINTS)
    );
    for (const tpl of TEMPLATES) {
      // Do not cross-contaminate single-stroke vs 2-stroke parallel Shield if stroke counts conflict sharply
      const d = greedyCloudDistance(candidateCloud, tpl.cloud);
      // Map cloud distance (0.00 -> 1.0, 0.22 -> 0.80, 0.44 -> 0.60)
      const cloudScore = Math.max(0, 1.0 - d * 0.90);
      // Only let `$P` boost up to 0.86 if not contradicting `Thorne` Heal/Dark/Shock rules
      if (cloudScore > scores[tpl.spell]) {
        scores[tpl.spell] = Math.min(0.87, cloudScore);
      }
    }

    // Extra guard for Thorne (#22): if geometric Heal matched >= 0.92, suppress Shock/Dark false positives
    if (scores.heal >= 0.92) {
      scores.dark = Math.min(scores.dark, 0.55);
      scores.shock = Math.min(scores.shock, 0.55);
    }
    if (scores.dark >= 0.92) {
      scores.heal = Math.min(scores.heal, 0.55);
    }
    if (scores.shock >= 0.92) {
      scores.heal = Math.min(scores.heal, 0.55);
    }

    const allowedSet = Array.isArray(allowedSpells)
      ? new Set(allowedSpells.map((s) => String(s).toLowerCase()))
      : null;

    let bestSpell = null;
    let bestScore = 0;
    let bestGlobalSpell = null;
    let bestGlobalScore = 0;

    for (const [spellId, sc] of Object.entries(scores)) {
      if (sc > bestGlobalScore) {
        bestGlobalScore = sc;
        bestGlobalSpell = spellId;
      }
      if ((!allowedSet || allowedSet.has(spellId)) && sc > bestScore) {
        bestScore = sc;
        bestSpell = spellId;
      }
    }

    // If the user clearly drew a DIFFERENT spell not on their Ring (e.g. drew Fire `O` at 0.96
    // while wearing an Ice-only ring), do NOT let a weak 0.80 fallback match Ice—fizzle instead!
    if (
      allowedSet &&
      bestGlobalSpell &&
      !allowedSet.has(bestGlobalSpell) &&
      bestGlobalScore >= bestScore + 0.10
    ) {
      return {
        matched: false,
        spellId: null,
        confidence: bestScore,
        drawnUnownedSpell: bestGlobalSpell,
        scores,
      };
    }

    if (bestSpell && bestScore >= RUNE_CONSTANTS.MIN_CONFIDENCE) {
      return {
        matched: true,
        spellId: bestSpell,
        confidence: bestScore,
        scores,
      };
    }

    return {
      matched: false,
      spellId: null,
      confidence: bestScore,
      scores,
    };
  }
}

/**
 * Stateful Magic Ring Cooldown & Slow-Mo Rune Canvas Session Manager.
 */
export class MagicCastController {
  constructor(options = {}) {
    this.recognizer = options.recognizer ?? new MagicRuneRecognizer();
    this.spellsDb = options.spellsDb ?? CANONICAL_SPELLS;
    this.equippedRing = options.equippedRing ?? null; // { id, name, baseCooldownSec, spells: [{ id: 'fire', tier: 1 }, ...] }
    this.totalMagicStat = options.totalMagicStat ?? 10;
    this.resetForBattle();
  }

  configureRing(ringSpec, totalMagicStat = this.totalMagicStat) {
    this.equippedRing = ringSpec;
    this.totalMagicStat = totalMagicStat;
    this.resetForBattle();
  }

  hasCastableSpells() {
    return Boolean(
      this.equippedRing &&
      Array.isArray(this.equippedRing.spells) &&
      this.equippedRing.spells.length > 0
    );
  }

  resetForBattle() {
    this.cooldownRemainingSec = 0;
    this.cooldownTotalSec = this.equippedRing
      ? computeRingCooldownSec(this.equippedRing.baseCooldownSec ?? 28, this.totalMagicStat)
      : 0;
    this.canvasOpen = false;
    this.canvasTimerRealSec = 0;
    this.multiStrokeGraceTimerSec = null;
    this.strokes = [];
    this.activeStrokeByPointer = new Map();
  }

  isReady() {
    return this.hasCastableSpells() && !this.canvasOpen && this.cooldownRemainingSec <= 0;
  }

  getMeterProgress() {
    if (!this.hasCastableSpells()) return 0;
    if (this.cooldownRemainingSec <= 0 || this.cooldownTotalSec <= 0) return 1.0;
    return Math.max(0, Math.min(1, 1.0 - this.cooldownRemainingSec / this.cooldownTotalSec));
  }

  getAllowedSpellIds() {
    if (!this.hasCastableSpells()) return [];
    return this.equippedRing.spells
      .map((s) => String(s.spellId || s.id || s.spell || '').toLowerCase())
      .filter(Boolean);
  }

  getEquippedRingSpells() {
    if (!this.hasCastableSpells()) return [];
    return this.equippedRing.spells
      .map((s) => {
        const id = String(s.spellId || s.id || s.spell || '').toLowerCase();
        const tier = Number(s.tier ?? s.level ?? 1);
        return id ? { id, spell: id, spellId: id, tier } : null;
      })
      .filter(Boolean);
  }

  getRingSpellTier(spellId) {
    if (!this.hasCastableSpells()) return 0;
    const found = this.equippedRing.spells.find(
      (s) => String(s.spellId || s.id || s.spell || '').toLowerCase() === spellId.toLowerCase()
    );
    return found ? Number(found.tier ?? s.level ?? 1) : 0;
  }

  openCanvas() {
    if (!this.isReady()) return false;
    this.canvasOpen = true;
    this.canvasTimerRealSec = RUNE_CONSTANTS.DRAW_TIMEOUT_REAL_SEC;
    this.multiStrokeGraceTimerSec = null;
    this.strokes = [];
    this.activeStrokeByPointer.clear();
    return true;
  }

  beginStroke(pointerId, x, yUp) {
    if (!this.canvasOpen) return;
    const stroke = [{ x, yUp }];
    this.strokes.push(stroke);
    this.activeStrokeByPointer.set(pointerId, stroke);
    this.multiStrokeGraceTimerSec = null;
  }

  moveStroke(pointerId, x, yUp) {
    if (!this.canvasOpen) return;
    const stroke = this.activeStrokeByPointer.get(pointerId);
    if (!stroke) return;
    const prev = stroke[stroke.length - 1];
    if (Math.hypot(x - prev.x, yUp - prev.yUp) >= 2.0) {
      stroke.push({ x, yUp });
    }
  }

  endStroke(pointerId, x, yUp) {
    if (!this.canvasOpen) return null;
    const stroke = this.activeStrokeByPointer.get(pointerId);
    if (stroke) {
      const prev = stroke[stroke.length - 1];
      if (Math.hypot(x - prev.x, yUp - prev.yUp) >= 1.0) {
        stroke.push({ x, yUp });
      }
      this.activeStrokeByPointer.delete(pointerId);
    }

    if (this.activeStrokeByPointer.size > 0) {
      return null;
    }

    // Check if we can evaluate immediately OR should wait 0.32s for a possible 2nd stroke
    // (e.g. first vertical line `|` when Ring has BOTH `ice` and `shield`, or first `\` of `poison` `X`!)
    const allowed = this.getAllowedSpellIds();
    const ringHasMultiStroke =
      allowed.includes('shield') || allowed.includes('poison') || allowed.includes('light');

    const evalNow = this.recognizer.recognize(this.strokes, allowed);

    if (this.strokes.length === 1 && ringHasMultiStroke) {
      // Wait 0.32s if:
      //  a) No valid 1-stroke spell matched yet (e.g. first `\` of `X`, or first `|` when ring only has `shield`), OR
      //  b) First stroke matched `ice` (`|`) while the Ring ALSO has `shield` (`| |`)!
      const ambiguousIceVsShield =
        evalNow.matched && evalNow.spellId === 'ice' && allowed.includes('shield');
      if (!evalNow.matched || ambiguousIceVsShield) {
        this.multiStrokeGraceTimerSec = RUNE_CONSTANTS.MULTI_STROKE_GRACE_REAL_SEC;
        return null;
      }
    }

    return this._finalizeEvaluation(evalNow);
  }

  /**
   * Desktop accessibility helper: trigger equipped ring spell slot `0..2` directly via keys 1..3.
   */
  quickCastSlot(slotIndex) {
    if (!this.canvasOpen || !this.hasCastableSpells()) return null;
    const entry = this.equippedRing.spells[slotIndex];
    if (!entry) return null;
    const spellId = String(entry.id || entry.spell).toLowerCase();
    return this._commitSpellCast(spellId, 1.0);
  }

  _commitSpellCast(spellId, confidence) {
    this.canvasOpen = false;
    this.activeStrokeByPointer.clear();
    this.multiStrokeGraceTimerSec = null;

    this.cooldownTotalSec = computeRingCooldownSec(
      this.equippedRing.baseCooldownSec ?? 28,
      this.totalMagicStat
    );
    this.cooldownRemainingSec = this.cooldownTotalSec;

    const tier = Math.max(1, Math.min(6, this.getRingSpellTier(spellId) || 1));
    const def = this.spellsDb[spellId] || CANONICAL_SPELLS[spellId];
    const baseVal = def.tiers[tier] ?? def.tiers[1];
    const potencyMult = computeSpellPotencyMultiplier(this.totalMagicStat);

    return {
      outcome: 'CAST_SUCCESS',
      spellId,
      spellName: def.name,
      tier,
      confidence,
      baseMagnitude: baseVal,
      potencyMultiplier: potencyMult,
      scaledMagnitude: Math.floor(baseVal * potencyMult),
      cooldownSec: this.cooldownTotalSec,
      spellDef: def,
    };
  }

  _finalizeEvaluation(evalResult) {
    if (evalResult && evalResult.matched) {
      return this._commitSpellCast(evalResult.spellId, evalResult.confidence);
    }
    // Non-punitive fizzle: close canvas and retain 100% ring charge!
    this.canvasOpen = false;
    this.activeStrokeByPointer.clear();
    this.multiStrokeGraceTimerSec = null;
    return {
      outcome: 'FIZZLE',
      confidence: evalResult ? evalResult.confidence : 0,
      drawnUnownedSpell: evalResult ? evalResult.drawnUnownedSpell ?? null : null,
    };
  }

  /**
   * Advance real-time timers (`dtRealSec` BEFORE `0.12x` time dilation!).
   */
  update(dtRealSec) {
    if (!this.canvasOpen) {
      if (this.cooldownRemainingSec > 0) {
        this.cooldownRemainingSec = Math.max(0, this.cooldownRemainingSec - dtRealSec);
      }
      return null;
    }

    this.canvasTimerRealSec -= dtRealSec;

    if (this.multiStrokeGraceTimerSec !== null && this.activeStrokeByPointer.size === 0) {
      this.multiStrokeGraceTimerSec -= dtRealSec;
      if (this.multiStrokeGraceTimerSec <= 0) {
        const evalRes = this.recognizer.recognize(this.strokes, this.getAllowedSpellIds());
        return this._finalizeEvaluation(evalRes);
      }
    }

    if (this.canvasTimerRealSec <= 0) {
      if (this.strokes.length > 0) {
        const evalRes = this.recognizer.recognize(this.strokes, this.getAllowedSpellIds());
        return this._finalizeEvaluation(evalRes);
      }
      return this._finalizeEvaluation(null);
    }

    return null;
  }
}
