import { acrossSpanM, alongSpanM, partUp, type Assembly, type StackPart } from './assemble';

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
