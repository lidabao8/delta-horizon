import { airAt } from '../bodies/atmosphere';
import { getBody } from '../bodies/system';
import { surfaceStateAt } from '../bodies/rotation';
import { ambientCatchUp, ambientTimeToFailureS, surfaceHeatFluxWm2 } from '../flight/heat';
import { crushedPart } from '../flight/structure';
import { massParts } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import type { VesselState, WorldState } from './state';

export interface LandedEffects {
  /** The vessel with its heat caught up, or null when it was destroyed. */
  readonly vessel: VesselState | null;
  readonly events: SimEvent[];
}

/**
 * What the ground does to a vessel standing on a body between two times (Milestone 11d): the heat of a day side (Ember), caught up
 * in closed form so it is exact for one physics step and for a whole rails warp tick alike (the warp catch-up this system
 * defines), and the crush of thick air (Vesper). A part over its limit destroys the vessel (a landed vessel cannot split).
 * Returns the vessel itself, unchanged, when neither applies, so every other world is untouched.
 */
export function landedEffects(vessel: VesselState, longitudeRad: number, fromS: number, toS: number, sim: SimContext, heatMultiplier: number, structureFailure: boolean): LandedEffects {
  const body = getBody(sim.bodies, vessel.bodyId);
  const tuning = sim.catalog.tuning;
  const events: SimEvent[] = [];
  const destroyed = (cause: 'heat' | 'pressure'): LandedEffects => {
    events.push({ type: 'destroyed', timeS: toS, vesselId: vessel.id, vesselName: vessel.name, isDebris: vessel.isDebris, bodyId: body.id, longitudeRad, cause, descentSpeedMS: 0, horizontalSpeedMS: 0, tiltRad: 0 });
    return { vessel: null, events };
  };

  // 2026-12-13 (the user): only gas giants crush, and nothing stands on one, so this is kept for a giant's floor alone.
  if (tuning.structure && structureFailure && body.atmosphere && body.gasGiant) {
    const pressurePa = airAt(body, 0).pressurePa;
    // Most worlds' air is far below anything's limit: look at the parts only when it is not.
    const weakestPa = Math.min(tuning.structure.defaultMaxAmbientPressurePa ?? Infinity, ...Object.values(sim.catalog.parts).map((part) => part.maxAmbientPressurePa ?? Infinity));
    if (pressurePa > weakestPa && crushedPart(massParts(vesselAssembly(vessel, sim.catalog)), pressurePa, tuning.structure)) return destroyed('pressure');
  }

  if (tuning.heat && body.surfaceHeat && heatMultiplier > 0) {
    const flux = heatMultiplier * surfaceHeatFluxWm2(body, surfaceStateAt(body, longitudeRad, (fromS + toS) / 2, 0).r, 0, (fromS + toS) / 2);
    if (flux > 0) {
      const result = ambientCatchUp(vessel.heat, fromS, toS, flux, vesselAssembly(vessel, sim.catalog), tuning.heat);
      if (result.failedPartId !== null) return destroyed('heat');
      return { vessel: { ...vessel, ...(result.heat ? { heat: result.heat } : {}) }, events };
    }
  }
  return { vessel, events };
}

/**
 * The rails warp tick's share of `landedEffects`: every vessel standing on a body whose ground heats or whose air crushes is
 * caught up from `fromS` to the world's time in one closed-form step. A vessel destroyed is removed (the flown one leaves the
 * world with none active). The same worlds as always come out unchanged when no such body is involved.
 */
export function catchUpLanded(world: WorldState, fromS: number, sim: SimContext): { world: WorldState; events: SimEvent[] } {
  if (world.timeS <= fromS) return { world, events: [] };
  const events: SimEvent[] = [];
  let changed = false;
  let activeVesselId = world.activeVesselId;
  const vessels: VesselState[] = [];
  for (const vessel of world.vessels) {
    if (vessel.motion.kind !== 'landed') {
      vessels.push(vessel);
      continue;
    }
    const result = landedEffects(vessel, vessel.motion.longitudeRad, fromS, world.timeS, sim, world.rules.heatMultiplier, world.rules.structureFailure);
    events.push(...result.events);
    if (result.vessel !== vessel) changed = true;
    if (result.vessel) vessels.push(result.vessel);
    else if (vessel.id === activeVesselId) activeVesselId = null;
  }
  return changed ? { world: { ...world, vessels, activeVesselId }, events } : { world, events };
}

/** Seconds until the day side's heat takes the first part of a standing vessel over its limit (Infinity where there is none), for rails warp to stop before. */
export function landedHeatFailureInS(vessel: VesselState, longitudeRad: number, nowS: number, sim: SimContext, heatMultiplier: number): number {
  const body = getBody(sim.bodies, vessel.bodyId);
  const tuning = sim.catalog.tuning;
  if (!tuning.heat || !body.surfaceHeat || heatMultiplier <= 0) return Infinity;
  const flux = heatMultiplier * surfaceHeatFluxWm2(body, surfaceStateAt(body, longitudeRad, nowS, 0).r, 0, nowS);
  return flux > 0 ? ambientTimeToFailureS(vessel.heat, nowS, flux, vesselAssembly(vessel, sim.catalog), tuning.heat) : Infinity;
}
