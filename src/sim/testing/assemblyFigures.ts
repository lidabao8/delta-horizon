import type { Blueprint } from '../data/blueprintSchema';
import { assemble, fullPropellant } from '../vessel/assemble';
import { staged, vesselStats } from '../vessel/deltaV';
import { dragProfile } from '../vessel/drag';
import { feedPlan, fireableEngines, rcsThrusters } from '../vessel/feed';
import { contactShape, massProps } from '../vessel/massProps';
import { testSim } from './sim';

/**
 * Test support: the figures that describe how a design assembles, feeds,
 * drags and stands, chosen so that later work may add fields to the parts
 * without breaking records of them (derived results, not whole objects).
 */
const sim = testSim();

/** The assembly figures of a design with nothing reversed or docked. */
export function assemblyFigures(blueprint: Blueprint) {
  const assembly = assemble(blueprint, sim.catalog);
  const full = fullPropellant(assembly);
  const half = Object.fromEntries(Object.entries(full).map(([id, kg]) => [id, kg / 2]));
  const empty = Object.fromEntries(Object.keys(full).map((id) => [id, 0]));
  const fullProps = massProps(assembly, full);
  const tuning = sim.catalog.tuning;
  const control = { minRadS2: tuning.turnAcceleration.minRadS2, maxRadS2: tuning.turnAcceleration.maxRadS2, warnFraction: tuning.thrustOffsetWarnFraction };
  const pools = (propellant: Record<string, number>, withThrusters: boolean) => {
    const plan = feedPlan(assembly, propellant, withThrusters);
    return {
      pools: plan.pools.map((pool) => ({ tanks: pool.tanks.map((tank) => tank.instanceId), amountKg: pool.amountKg })),
      engines: plan.engines.map((engine) => ({ id: engine.part.instanceId, pool: engine.pool, tier: engine.tier.map((tank) => tank.instanceId) })),
      thrusters: plan.thrusters.map((thruster) => ({ id: thruster.part.instanceId, pool: thruster.pool })),
    };
  };
  return {
    parts: assembly.allParts.map((part) => ({
      id: part.instanceId,
      partId: part.def.id,
      parentId: part.parentId,
      column: part.column,
      diameterM: part.diameterM,
      heightM: part.heightM,
      bottomM: part.bottomM,
      centreM: part.centreM,
      acrossM: part.acrossM,
      dryMassKg: part.dryMassKg,
      propellantCapacityKg: part.propellantCapacityKg,
      stage: part.stage,
    })),
    columns: assembly.columns.map((column) => column.map((part) => part.instanceId)),
    sideParts: assembly.sideParts.map((part) => part.instanceId),
    heightM: assembly.heightM,
    lowestM: assembly.lowestM,
    massFull: fullProps,
    massHalf: massProps(assembly, half),
    massEmpty: massProps(assembly, empty),
    drag: dragProfile(assembly),
    contactStowed: contactShape(assembly, fullProps, false),
    contactOut: contactShape(assembly, fullProps, true),
    stats: vesselStats(staged(blueprint, sim.catalog), sim.catalog, { gravityMS2: 9.80665, control }),
    reach: fireableEngines(assembly).map((engine) => ({ id: engine.part.instanceId, reach: engine.reach.map((tank) => tank.instanceId) })),
    rcsReach: rcsThrusters(assembly).map((thruster) => ({ id: thruster.part.instanceId, reach: thruster.reach.map((tank) => tank.instanceId) })),
    feedFull: pools(full, false),
    feedHalf: pools(half, false),
    feedFullWithRcs: pools(full, true),
  };
}

