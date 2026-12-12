import { G0_MS2 } from '../sim/constants';
import { extendedSet } from '../sim/power/summary';
import { massParts, type Assembly } from '../sim/vessel/assemble';
import { ispAt, thrustAt } from '../sim/vessel/engine';
import type { EngineStatus } from '../sim/world/advanceVessel';
import type { VesselState } from '../sim/world/state';

/**
 * How hard a vessel's extended radiators are working, 0 to 1, for their glow (drawing only, 2026-12-12). The heat they carry is a
 * reactor's waste heat, each burning fusion engine's waste heat at its output, and the share of an engine's jet power that heats it
 * when it has its own heat share (the nuclear engine), as `advanceVessel` hands it to the radiators. 0 with no radiator out.
 * The sim does not read this: it never changes how a rocket flies.
 */
export function radiatorLoad(vessel: VesselState, assembly: Assembly, burning: EngineStatus['burningEngines'], pressurePa: number): number {
  const extended = extendedSet(vessel.panels);
  let rejectW = 0;
  let heatW = 0;
  for (const part of massParts(assembly)) {
    if (part.def.radiator && extended.has(part.instanceId)) rejectW += part.def.radiator.rejectW;
    if (part.def.reactor) heatW += part.def.reactor.wasteW;
  }
  if (rejectW <= 0) return 0;
  for (const { engine, output } of burning) {
    const def = engine.part.def.engine!;
    if (def.fusion) heatW += def.fusion.wasteW * output;
    if (def.heatFraction !== undefined) heatW += ((thrustAt(def, pressurePa, output) * ispAt(def, pressurePa) * G0_MS2) / 2) * def.heatFraction;
  }
  return Math.min(1, heatW / rejectW);
}
