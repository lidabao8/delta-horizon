import type { SimContext } from '../sim/world/context';
import type { VesselState } from '../sim/world/state';
import type { FlightReadouts } from '../sim/world/readouts';
import type { VesselStats } from '../sim/vessel/deltaV';
import { remainingStats } from '../sim/world/flightPlanning';
import { vesselAssembly } from '../sim/vessel/merged';
import { fullPropellant } from '../sim/vessel/assemble';
import { cooledTo, fullAblatorKg, maxTempK } from '../sim/flight/heat';
import { powerReadout } from '../sim/world/charge';
import { airAt } from '../sim/bodies/atmosphere';
import { getBody } from '../sim/bodies/system';
import { vesselKinematics } from '../sim/world/kinematics';
import { stackGroups, type StackGroup } from '../ui/hud/stagingStack';
import type { ResourceLine } from '../ui/hud/flightHud';
import { formatMass } from '../ui/format';
import { crewName, hashString, type CrewCard } from '../ui/hud/crewPanel';

/**
 * The HUD's Milestone LF extras for the flown vessel: the staging stack, the
 * Resources window's lines and the input bars. The engineer's figures are
 * worked out again only a few times a second.
 */
export interface HudExtras {
  readonly stack: readonly StackGroup[] | null;
  readonly resources: readonly ResourceLine[];
  readonly inputs: { readonly steer: number; readonly along: number; readonly across: number };
  readonly hasRcs: boolean;
  /** Its RCS is switched off. */
  readonly rcsOff?: boolean;
  readonly crew: readonly CrewCard[];
}

const STATS_EVERY_FRAMES = 12;

export class HudExtrasSource {
  private frames = STATS_EVERY_FRAMES;
  private stats: VesselStats | null = null;
  private statsKey = '';

  read(vessel: VesselState, timeS: number, readouts: FlightReadouts, sim: SimContext): HudExtras {
    const assembly = vesselAssembly(vessel, sim.catalog);
    const body = getBody(sim.bodies, vessel.bodyId);
    const { r } = vesselKinematics(vessel, timeS, sim);
    const pressurePa = airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa;

    // The engineer's figures (docked vessels have none, as the HUD's Δv readouts).
    const key = `${vessel.id}:${vessel.nextStage}:${vessel.blueprint.parts.length}`;
    this.frames += 1;
    if (vessel.docked.length > 0) this.stats = null;
    else if (key !== this.statsKey || this.frames >= STATS_EVERY_FRAMES) {
      this.stats = remainingStats(vessel, pressurePa, sim);
      this.statsKey = key;
      this.frames = 0;
    }

    const heatTuning = sim.catalog.tuning.heat;
    const heat: Record<string, number> = {};
    if (heatTuning && vessel.heat) {
      const temps = cooledTo(vessel.heat, timeS, heatTuning);
      for (const part of assembly.allParts) {
        const kelvin = temps[part.instanceId];
        if (kelvin === undefined) continue;
        heat[part.instanceId] = (kelvin - heatTuning.equilibriumK) / (maxTempK(part, heatTuning) - heatTuning.equilibriumK);
      }
    }
    const capacity = readouts.stagePropellantCapacityKg;
    const stack =
      vessel.docked.length > 0
        ? null
        : stackGroups({
            vessel,
            catalog: sim.catalog,
            stats: this.stats,
            here: pressurePa > 0,
            stageFuel: capacity > 0 ? readouts.stagePropellantKg / capacity : 0,
            heat,
          });

    const resources: ResourceLine[] = [];
    const full = fullPropellant(assembly);
    const maxKg = Object.values(full).reduce((sum, kg) => sum + kg, 0);
    if (maxKg > 0) {
      const nowKg = Object.values(vessel.propellant).reduce((sum, kg) => sum + kg, 0);
      resources.push({ name: 'Propellant', now: nowKg, max: maxKg, text: `${formatMass(nowKg)} / ${formatMass(maxKg)}` });
      if (capacity > 0 && capacity < maxKg - 1e-6)
        resources.push({ name: 'Stage', now: readouts.stagePropellantKg, max: capacity, text: `${formatMass(readouts.stagePropellantKg)} / ${formatMass(capacity)}` });
    }
    const power = powerReadout(vessel, timeS, sim);
    if (power && power.capacityJ > 0) {
      const kj = (j: number) => (j / 1000).toFixed(j >= 100_000 ? 0 : 1);
      resources.push({ name: 'Charge', now: power.chargeJ, max: power.capacityJ, text: `${kj(power.chargeJ)} / ${kj(power.capacityJ)} kJ` });
    }
    let ablatorMax = 0;
    let ablatorNow = 0;
    for (const part of assembly.allParts) {
      const kg = fullAblatorKg(part);
      if (kg <= 0) continue;
      ablatorMax += kg;
      ablatorNow += vessel.heat?.ablatorKg[part.instanceId] ?? kg;
    }
    if (ablatorMax > 0) resources.push({ name: 'Ablator', now: ablatorNow, max: ablatorMax, text: `${formatMass(ablatorNow)} / ${formatMass(ablatorMax)}` });

    return {
      stack,
      resources,
      inputs: { steer: vessel.steer, along: vessel.translate.along, across: vessel.translate.across },
      hasRcs: assembly.allParts.some((part) => Boolean(part.def.rcs)),
      rcsOff: vessel.rcsOff === true,
      // Derived crew (Milestone LF): one portrait per crewed capsule, a card for each probe core.
      crew: assembly.allParts
        .filter((part) => part.def.command)
        .map((part) =>
          part.def.command!.uncrewed
            ? { key: part.instanceId, kind: 'probe' as const, name: part.def.name, seed: 0 }
            : { key: part.instanceId, kind: 'crew' as const, name: crewName(vessel.id, part.instanceId), seed: hashString(`${vessel.id}/${part.instanceId}`) },
        ),
    };
  }
}
