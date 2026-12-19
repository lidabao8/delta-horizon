import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { singleStageRocket, testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { thrustAt } from '../vessel/engine';
import { surfaceStateAt } from '../bodies/rotation';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld } from '../world/state';
import { stepPhysics } from '../world/step';
import { findScenario } from '../world/scenarios';
import { tickWorld } from '../world/warp';
import type { SimEvent } from '../world/events';
import { getBody } from '../bodies/system';
import { structureNote, structurePreview } from '../vessel/structurePreview';
import { jointLimitN, jointLoads, overPressure, worstJoint } from './structure';

const sim = testSim();
const catalog = testCatalog();
const tuning = catalog.tuning.structure!;

describe('joint loads', () => {
  const assembly = assemble(singleStageRocket(), catalog);
  const tank = assembly.core.find((part) => part.instanceId === 'tank')!;
  const propellant = { tank: tank.propellantCapacityKg };
  const engineThrustN = thrustAt(assembly.core.at(-1)!.def.engine!, 0, 1);

  it('the joint above a lone engine carries the thrust of everything pushed by it (mass above × acceleration)', () => {
    const loads = jointLoads(assembly, propellant, [{ partId: 'engine', thrustN: engineThrustN }], 0, 1, tuning);
    const total = assembly.allParts.reduce((sum, part) => sum + part.dryMassKg + (propellant[part.instanceId as 'tank'] ?? 0), 0);
    const capsule = assembly.core[0]!;
    expect(loads.map((load) => `${load.upperId}/${load.lowerId}`)).toEqual(['capsule/tank', 'tank/engine']);
    expect(loads[0]!.loadN).toBeCloseTo((capsule.dryMassKg * engineThrustN) / total, 6);
    // The joint right above the engine carries the thrust that pushes everything above the engine, never more.
    const engine = assembly.core.at(-1)!;
    expect(loads[1]!.loadN).toBeLessThan(engineThrustN);
    expect(loads[1]!.loadN).toBeCloseTo((engineThrustN * (total - engine.dryMassKg)) / total, 6);
  });

  it('a joint is as strong as the smaller of its two faces', () => {
    const [a, b] = assembly.core;
    expect(jointLimitN(a!, b!, tuning)).toBeCloseTo(tuning.jointNPerM2 * (Math.PI / 4) * Math.min(a!.diameterM, b!.diameterM) ** 2, 6);
  });

  it('with no thrust and no drag nothing is loaded', () => {
    expect(worstJoint(jointLoads(assembly, propellant, [], 0, 1, tuning))!.ratio).toBe(0);
  });

  it('air pressure over a part limit is flagged, a part limit of its own wins', () => {
    const capsule = assembly.core[0]!;
    expect(overPressure(capsule, tuning.defaultMaxQPa * 0.9, tuning)).toBe(false);
    expect(overPressure(capsule, tuning.defaultMaxQPa * 1.1, tuning)).toBe(true);
  });

  it('the starter rocket keeps a wide margin on every joint at full thrust at sea level, even in thick fast air', () => {
    const starter = assemble(starterRocket(), catalog);
    const full = Object.fromEntries(starter.allParts.map((part) => [part.instanceId, part.propellantCapacityKg]));
    const thrusts = starter.allParts.filter((part) => part.def.engine).map((part) => ({ partId: part.instanceId, thrustN: thrustAt(part.def.engine!, 101325, 1) }));
    const worst = worstJoint(jointLoads(starter, full, thrusts, 100_000, 1, tuning))!;
    expect(worst.ratio).toBeLessThan(0.6);
  });
});

describe('breaking up', () => {
  /** The single-stage rocket 2 km up, falling straight down at `speedMS`. */
  const diving = (speedMS: number, structureFailure: boolean) => {
    const body = getBody(sim.bodies, sim.bodies.homeId);
    const state = surfaceStateAt(body, 0.3, 0, 8000);
    const radiusM = Math.hypot(state.r.x, state.r.y);
    const up = { x: state.r.x / radiusM, y: state.r.y / radiusM };
    const v = { x: state.v.x - speedMS * up.x, y: state.v.y - speedMS * up.y };
    const world = spawnInFlight(emptyWorld(), singleStageRocket(), body.id, { r: state.r, v }, Math.atan2(state.r.y, state.r.x) + Math.PI, sim).world;
    return { ...world, rules: { ...world.rules, structureFailure } };
  };

  it('air pressing past what a part can take destroys the vessel, with the cause named', () => {
    let world = diving(3000, true);
    const events = [];
    for (let i = 0; i < 30 && world.vessels.length > 0; i += 1) {
      const step = stepPhysics(world, sim);
      world = step.world;
      events.push(...step.events);
    }
    const lost = events.filter((event) => event.type === 'destroyed');
    expect(lost.map((event) => (event.type === 'destroyed' ? event.cause : ''))).toEqual(['structure']);
  });

  it('with structure failure switched off in the rules, the same dive carries on', () => {
    let world = diving(3000, false);
    const events = [];
    for (let i = 0; i < 30 && world.vessels.length > 0; i += 1) {
      const step = stepPhysics(world, sim);
      world = step.world;
      events.push(...step.events);
    }
    expect(events.filter((event) => event.type === 'destroyed')).toEqual([]);
  });

  it('a weak joint splits the vessel where it gives way: the part below flies off as debris and the rest flies on', () => {
    const weak = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, structure: { ...sim.catalog.tuning.structure!, jointNPerM2: 2000 } } } };
    let world = findScenario('pad').build(weak, singleStageRocket());
    world = tickWorld(world, [{ type: 'setThrottle', value: 1 }, { type: 'stage' }], weak).world;
    const events: SimEvent[] = [];
    for (let i = 0; i < 20 && world.vessels.length < 2; i += 1) {
      const step = stepPhysics(world, weak);
      world = step.world;
      events.push(...step.events);
    }
    expect(events.filter((event) => event.type === 'partLost')).not.toHaveLength(0);
    expect(world.vessels.length).toBeGreaterThanOrEqual(2);
    const kept = world.vessels.find((vessel) => !vessel.isDebris)!;
    expect(kept.id).toBe('vessel-1');
    expect(world.vessels.some((vessel) => vessel.isDebris)).toBe(true);
    // The parts are all accounted for: nothing is lost or counted twice.
    const ids = world.vessels.flatMap((vessel) => vessel.blueprint.parts.map((part) => part.id)).sort();
    expect(ids).toEqual(['capsule', 'engine', 'tank']);
  });
});

describe('the structural preview in the builder', () => {
  it('uses the flight\'s own loads at the stated condition, and the starter rocket has a wide margin', () => {
    const body = getBody(sim.bodies, sim.bodies.homeId);
    const preview = structurePreview(assemble(starterRocket(), catalog), body, catalog.tuning)!;
    expect(preview.worstRatio).toBeGreaterThan(0);
    expect(preview.worstRatio).toBeLessThan(0.6);
    expect(preview.dynamicPressurePa).toBeGreaterThan(0);
    expect(structureNote(preview, catalog.tuning)).toMatch(/full thrust at sea level, plus drag at 300 m\/s at 5 km.*% of its limit/);
  });
});
