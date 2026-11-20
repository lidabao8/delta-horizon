import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { singleStageRocket, testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { thrustAt } from '../vessel/engine';
import { surfaceStateAt } from '../bodies/rotation';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld } from '../world/state';
import { stepPhysics } from '../world/step';
import { getBody } from '../bodies/system';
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
    // The joint right above the engine carries almost all of the thrust, never more.
    expect(loads[1]!.loadN).toBeLessThan(engineThrustN);
    expect(loads[1]!.loadN).toBeGreaterThan(0.8 * engineThrustN);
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
    const body = getBody(sim.bodies, sim.bodies.rootId);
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
});
