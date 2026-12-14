import { extendedSet, powerSummary } from '../power/summary';
import type { Assembly, PropellantState, StackPart } from '../vessel/assemble';
import { feedPlan } from '../vessel/feed';
import { electricDrawW, engineLit, engineSwitchedOff } from './advanceVessel';
import { chargeOf } from './charge';
import type { SimEvent } from './events';
import { fusionPowerW, hotFusionEngines, ignitionCost, thrustShare, type FusionEngineState } from './fusionEngine';
import type { VesselState } from './state';

/**
 * Fusion engines' states over time (Milestone F, step F3), applied at the start of every physics step and every burn-warp step,
 * before the engines burn:
 * - a cold engine that is lit by its stage, switched on and given throttle ignites: it pays `ignitionKg` of its own fuel and
 *   `ignitionJ` of charge, then its thrust ramps from 0 to 1 over `spoolS` (`thrustShare`);
 * - if either cannot be paid it is refused (one event), and tried again each step while the throttle stays up;
 * - a hot engine goes cold when switched off, dropped, out of fuel or at zero throttle (2026-12-04: no idling, zero throttle is the
 *   same as off), and must ignite again to restart; only a hot engine makes power (`fusionPowerOf`).
 * A vessel with no fusion engine comes back as the same object.
 */
export function stepFusionEngines(
  vessel: VesselState,
  assembly: Assembly,
  timeS: number,
  infinitePropellant = false,
  /** Milestone R: the crew's clock rate now (spool-up runs on ship time); 1 below the relativity threshold. */
  clockRate = 1,
): { readonly vessel: VesselState; readonly events: readonly SimEvent[] } {
  const engines = assembly.allParts.filter((part) => part.def.engine?.fusion);
  if (engines.length === 0) {
    if (vessel.fusion === undefined) return { vessel, events: [] };
    const { fusion: _gone, ...rest } = vessel;
    return { vessel: rest, events: [] };
  }
  const events: SimEvent[] = [];
  const before = vessel.fusion ?? {};
  const next: Record<string, FusionEngineState> = {};
  let propellant: PropellantState = vessel.propellant;
  let plan = feedPlan(assembly, propellant);
  const capacityJ = powerSummary(assembly, extendedSet(vessel.panels)).capacityJ;
  let chargeJ = chargeOf(vessel, capacityJ);
  let chargeChanged = false;

  for (const part of engines) {
    const id = part.instanceId;
    const state = before[id];
    const wanted = engineLit(vessel, part) && !engineSwitchedOff(vessel, part);
    const tier = plan.engines.find((planned) => planned.part === part)?.tier ?? [];
    const fuelKg = tier.reduce((sum, tank) => sum + (propellant[tank.instanceId] ?? 0), 0);

    if (state?.status === 'hot') {
      if (!wanted || fuelKg <= 0 || vessel.throttle <= 0) {
        events.push({ type: 'fusionShutDown', timeS, vesselId: vessel.id, partId: id, reason: !wanted ? 'off' : fuelKg <= 0 ? 'fuel' : 'throttle' });
        continue;
      }
      next[id] = { status: 'hot', litAtS: state.litAtS, share: thrustShare(state.litAtS, timeS, part.def, clockRate) };
      continue;
    }

    // Cold, or refused before: ignite only with the throttle up.
    if (!wanted || vessel.throttle <= 0) continue;
    const cost = ignitionCost(part.def);
    const reason = fuelKg < cost.fuelKg || fuelKg <= 0 ? 'fuel' : chargeJ < cost.energyJ ? 'charge' : null;
    if (reason) {
      if (state?.status !== 'refused' || state.reason !== reason) events.push({ type: 'fusionIgnitionRefused', timeS, vesselId: vessel.id, partId: id, reason });
      next[id] = { status: 'refused', reason };
      continue;
    }
    if (!infinitePropellant && cost.fuelKg > 0) {
      propellant = drawFrom(propellant, tier, fuelKg, cost.fuelKg);
      plan = feedPlan(assembly, propellant);
    }
    if (cost.energyJ > 0) {
      chargeJ -= cost.energyJ;
      chargeChanged = true;
    }
    next[id] = { status: 'hot', litAtS: timeS, share: thrustShare(timeS, timeS, part.def) };
    events.push({ type: 'fusionIgnited', timeS, vesselId: vessel.id, partId: id });
  }

  const nextKeys = Object.keys(next);
  const same = nextKeys.length === Object.keys(before).length && nextKeys.every((id) => sameState(before[id], next[id]!));
  if (same && propellant === vessel.propellant && !chargeChanged) return { vessel, events };
  const { fusion: _old, chargeJ: _charge, ...rest } = vessel;
  return {
    vessel: {
      ...rest,
      ...(vessel.chargeJ !== undefined || chargeChanged ? { chargeJ: chargeChanged ? Math.max(0, chargeJ) : vessel.chargeJ! } : {}),
      ...(propellant === vessel.propellant ? {} : { propellant }),
      ...(nextKeys.length > 0 ? { fusion: next } : {}),
    },
    events,
  };
}

/** What hot fusion engines make (W). An engine is hot only with the throttle up. */
export const fusionPowerOf = (vessel: VesselState, assembly: Assembly): number =>
  vessel.fusion === undefined ? 0 : fusionPowerW(assembly, hotFusionEngines(vessel.fusion));

/**
 * What a vessel's engines do to its charge over a step (W, a draw): electric engines draw, hot fusion engines make power (a negative
 * draw). Exactly `electricDrawW` for a vessel with no hot fusion engine.
 */
export function engineChargeDrawW(vessel: VesselState, assembly: Assembly): number {
  const drawW = electricDrawW(vessel, assembly);
  const madeW = fusionPowerOf(vessel, assembly);
  return madeW === 0 ? drawW : drawW - madeW;
}

/** `kg` taken from the tanks of an engine's tier, each by the same fraction (as the engines drain a pool). */
function drawFrom(propellant: PropellantState, tier: readonly StackPart[], heldKg: number, kg: number): PropellantState {
  const fraction = Math.max(0, heldKg - kg) / heldKg;
  const next: Record<string, number> = { ...propellant };
  for (const tank of tier) next[tank.instanceId] = (propellant[tank.instanceId] ?? 0) * fraction;
  return next;
}

const sameState = (a: FusionEngineState | undefined, b: FusionEngineState): boolean =>
  a !== undefined && a.status === b.status && (a.status === 'hot' ? b.status === 'hot' && a.litAtS === b.litAtS && a.share === b.share : b.status === 'refused' && a.reason === b.reason);
