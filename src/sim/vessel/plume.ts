import { acrossSpanM, alongSpanM, partUp, type Assembly, type StackPart } from './assemble';
import { nozzleExitWidthM } from './engineForm';
import { plumeShape } from './plumeShape';

/** Parts may touch; they are in the plume only by overlapping it more than this (m), as for `canFire`. */
const TOLERANCE_M = 1e-6;

/**
 * The part an engine's exhaust plays on (2026-12-16, the user: "engine exhaust can burn other parts under it, engines blocked
 * still fire"): of the parts in the plume (the strip `canFire` checks, as wide as the engine and one engine diameter long from
 * its nozzle face), the one nearest the nozzle; null when the plume is clear. A blocked engine fires anyway, and this part
 * takes its exhaust's heat.
 */
export function plumeTarget(assembly: Assembly, engine: StackPart): StackPart | null {
  const up = partUp(engine);
  const plumeM = engine.diameterM;
  const halfAlongM = alongSpanM(engine) / 2;
  const halfAcrossM = acrossSpanM(engine) / 2;
  const centreAlongM = engine.bottomM + halfAlongM;
  const alongRange: [number, number] =
    up.along === 0 ? [centreAlongM - halfAlongM, centreAlongM + halfAlongM] : up.along > 0 ? [centreAlongM - halfAlongM - plumeM, centreAlongM - halfAlongM] : [centreAlongM + halfAlongM, centreAlongM + halfAlongM + plumeM];
  const acrossRange: [number, number] =
    up.across === 0 ? [engine.acrossM - halfAcrossM, engine.acrossM + halfAcrossM] : up.across > 0 ? [engine.acrossM - halfAcrossM - plumeM, engine.acrossM - halfAcrossM] : [engine.acrossM + halfAcrossM, engine.acrossM + halfAcrossM + plumeM];
  let best: StackPart | null = null;
  let bestGapM = Infinity;
  for (const part of assembly.allParts) {
    if (part === engine) continue;
    const alongMin = part.bottomM;
    const alongMax = part.bottomM + alongSpanM(part);
    const acrossMin = part.acrossM - acrossSpanM(part) / 2;
    const acrossMax = part.acrossM + acrossSpanM(part) / 2;
    const inside =
      alongMin < alongRange[1] - TOLERANCE_M && alongRange[0] < alongMax - TOLERANCE_M && acrossMin < acrossRange[1] - TOLERANCE_M && acrossRange[0] < acrossMax - TOLERANCE_M;
    if (!inside) continue;
    // How far from the nozzle face the part begins, along the way the exhaust goes.
    const gapM = up.along > 0 ? alongRange[1] - alongMax : up.along < 0 ? alongMin - alongRange[0] : up.across > 0 ? acrossRange[1] - acrossMax : acrossMin - acrossRange[0];
    if (gapM < bestGapM) {
      bestGapM = gapM;
      best = part;
    }
  }
  return best;
}

/**
 * The outer flame's half-width (m) at `sM` metres down the plume from the nozzle face, for a flame `lengthM` long that leaves a
 * nozzle `exitM` wide and bulges to `bulgeM`: the same outline `drawPlume` draws (its knots at 0, 22%, 62% and 100% of the
 * length), without the flicker. Zero past the tail.
 */
export function plumeHalfWidthM(sM: number, lengthM: number, exitM: number, bulgeM: number): number {
  if (sM < 0 || sM > lengthM || lengthM <= 0) return 0;
  const a = sM / lengthM;
  if (a <= 0.22) return exitM / 2 + (bulgeM / 2 - exitM / 2) * (a / 0.22);
  if (a <= 0.62) return bulgeM / 2 + (bulgeM * 0.28 - bulgeM / 2) * ((a - 0.22) / 0.4);
  return bulgeM * 0.28 * ((1 - a) / 0.38);
}

/**
 * How hot the exhaust is where a streamline meets a part (2026-12-17, the user: "core white parts are hotter"), relative to the
 * plume's centre at the nozzle: `a` is how far down the flame (0 nozzle, 1 tail) and `f` where across it (0 the centre line, ±1 the
 * outer edge). Hottest in the white core near the nozzle, falling smoothly outward and down the flame to nothing at the outer edge
 * and the tail, so a part barely grazed by the outer flame warms only a little.
 */
export function plumeHeatProfile(a: number, f: number): number {
  if (a < 0 || a >= 1 || Math.abs(f) >= 1) return 0;
  const core = Math.exp(-((f / 0.35) ** 2)) * Math.exp(-((a / 0.3) ** 2));
  return (1 - a) ** 1.5 * (0.35 * (1 - f * f) + 0.65 * core);
}

/** Streamlines followed across the plume: enough that a part's share changes by small steps as the flame grows. */
const STREAMLINES = 48;
const STREAM_F = Array.from({ length: STREAMLINES }, (_, i) => -1 + ((i + 0.5) * 2) / STREAMLINES);
/** A part that blocks the whole plume at the nozzle face takes it all (share 1), as `plumeTarget`'s part did. */
const NOZZLE_TOTAL = STREAM_F.reduce((sum, f) => sum + plumeHeatProfile(0, f), 0);

/** A part's share of an engine's exhaust heat. */
export interface PlumeHeatShare {
  readonly part: StackPart;
  /** 0 to 1: the whole plume stopped by this part at the nozzle face is 1. */
  readonly share: number;
}

/**
 * Where an engine's exhaust heat goes (2026-12-17, the user: parts heat by how much of the exhaust touches them and which part of
 * it, the core hottest, never instantly from a little): the plume has the drawn flame's outline (`plumeShape` at this output and
 * air, from the nozzle's exit width), followed as streamlines that fan out with it. Each streamline stops at the first part it
 * meets and gives that part its heat, weighted by `plumeHeatProfile` there. A part right under the nozzle stops every streamline
 * and takes it all; a part the outer flame only grazes stops a few cool ones and takes a little; a part past the tail takes none.
 */
export function plumeHeatShares(assembly: Assembly, engine: StackPart, output: number, vacuum: number): PlumeHeatShare[] {
  const def = engine.def.engine;
  if (!def || output <= 0) return [];
  const exitM = nozzleExitWidthM(engine.def, engine.diameterM);
  const shape = plumeShape(output, Math.min(1, Math.max(0, vacuum)), exitM);
  const lengthM = shape.lengthM;
  const reachM = Math.max(exitM, shape.bulgeM) / 2;
  // The plume's frame: s down the flame from the nozzle face, u across it, both in the vessel's (along, across) axes.
  const up = partUp(engine);
  const flowAlong = -up.along;
  const flowAcross = -up.across;
  const halfAlongM = alongSpanM(engine) / 2;
  const halfAcrossM = acrossSpanM(engine) / 2;
  const nozzleAlongM = engine.bottomM + halfAlongM + flowAlong * halfAlongM;
  const nozzleAcrossM = engine.acrossM + flowAcross * halfAcrossM;
  const hitS = new Float64Array(STREAMLINES).fill(Infinity);
  const hitPart: (StackPart | null)[] = new Array(STREAMLINES).fill(null);
  for (const part of assembly.allParts) {
    if (part === engine) continue;
    const alongMin = part.bottomM - nozzleAlongM;
    const alongMax = part.bottomM + alongSpanM(part) - nozzleAlongM;
    const acrossMin = part.acrossM - acrossSpanM(part) / 2 - nozzleAcrossM;
    const acrossMax = part.acrossM + acrossSpanM(part) / 2 - nozzleAcrossM;
    // The part's box in the plume's frame (s along the flow, u across it), shrunk by the touching tolerance.
    let s0: number, s1: number, u0: number, u1: number;
    if (flowAlong !== 0) {
      [s0, s1] = flowAlong > 0 ? [alongMin, alongMax] : [-alongMax, -alongMin];
      [u0, u1] = [acrossMin, acrossMax];
    } else {
      [s0, s1] = flowAcross > 0 ? [acrossMin, acrossMax] : [-acrossMax, -acrossMin];
      [u0, u1] = [alongMin, alongMax];
    }
    s0 = Math.max(0, s0 + TOLERANCE_M);
    s1 = Math.min(lengthM, s1 - TOLERANCE_M);
    u0 += TOLERANCE_M;
    u1 -= TOLERANCE_M;
    if (s0 >= s1 || u0 >= u1 || u1 <= -reachM || u0 >= reachM) continue;
    for (let i = 0; i < STREAMLINES; i += 1) {
      const s = firstEntryM(STREAM_F[i]!, s0, Math.min(s1, hitS[i]!), u0, u1, lengthM, exitM, shape.bulgeM);
      if (s < hitS[i]!) {
        hitS[i] = s;
        hitPart[i] = part;
      }
    }
  }
  const shares = new Map<StackPart, number>();
  for (let i = 0; i < STREAMLINES; i += 1) {
    const part = hitPart[i];
    if (!part) continue;
    const heat = plumeHeatProfile(hitS[i]! / lengthM, STREAM_F[i]!) / NOZZLE_TOTAL;
    if (heat > 0) shares.set(part, (shares.get(part) ?? 0) + heat);
  }
  return [...shares].map(([part, share]) => ({ part, share }));
}

/** The flame's knots, as fractions of its length (`plumeHalfWidthM`). */
const KNOTS = [0, 0.22, 0.62, 1];

/**
 * The first distance down the plume in [s0, s1] where streamline `f` (u = f × the flame's half-width) lies within [u0, u1], or
 * Infinity. The outline is straight between its knots, so each piece is solved exactly.
 */
function firstEntryM(f: number, s0: number, s1: number, u0: number, u1: number, lengthM: number, exitM: number, bulgeM: number): number {
  if (s0 > s1) return Infinity;
  for (let k = 0; k < KNOTS.length - 1; k += 1) {
    const a = Math.max(s0, KNOTS[k]! * lengthM);
    const b = Math.min(s1, KNOTS[k + 1]! * lengthM);
    if (a > b) continue;
    const ua = f * plumeHalfWidthM(a, lengthM, exitM, bulgeM);
    const ub = f * plumeHalfWidthM(b, lengthM, exitM, bulgeM);
    // u is linear in s on [a, b]: find where it first enters [u0, u1].
    if (ua >= u0 && ua <= u1) return a;
    if (ua === ub) continue;
    const target = ua < u0 ? u0 : u1;
    if ((ua < u0 && ub < u0) || (ua > u1 && ub > u1)) continue;
    return a + ((target - ua) / (ub - ua)) * (b - a);
  }
  return Infinity;
}
