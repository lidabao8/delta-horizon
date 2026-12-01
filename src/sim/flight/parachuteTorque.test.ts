import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { withStoredPlaces } from '../vessel/placement';
import { starterRocket } from '../testing/catalog';
import { surfaceStateAt } from '../bodies/rotation';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { tickWorld } from '../world/warp';
import { angleDelta } from '../math/angles';
import { parachutePull } from './parachute';
import { chuteAnchor } from '../world/advanceVessel';
import { assemble } from '../vessel/assemble';

/**
 * 2026-12-01: an open parachute pulls at its attachment, along the airflow, so a capsule hanging under it swings until the
 * chute is above it (nose up on a straight fall), and the swing dies away. Without the tuning entry it turns nothing.
 */
const sim = testSim();
// The starter rocket's capsule with its parachute on top, as a player would have it under the chute.
const rocket = starterRocket();
const pod = withStoredPlaces({ ...rocket, name: 'Pod', parts: rocket.parts.filter((part) => part.partId === 'capsule' || part.partId === 'parachute').map(({ place: _p, ...part }) => part) }, sim.catalog);

/** A capsule 2 km above Cradle, coming down at 6 m/s with the air, tilted `tiltRad` off vertical, its parachute long open, SAS off. */
function falling(tiltRad: number): WorldState {
  const ground = surfaceStateAt(getBody(sim.bodies, 'cradle'), Math.PI / 2, 0, 2000);
  const spawned = spawnInFlight({ ...emptyWorld() }, pod, 'cradle', { r: ground.r, v: { x: ground.v.x, y: ground.v.y - 6 } }, Math.PI / 2 + tiltRad, sim).world;
  return {
    ...spawned,
    vessels: spawned.vessels.map((vessel) => ({ ...vessel, sasMode: 'off' as const, parachute: { status: 'deployed' as const, deployedAtS: -100 } })),
  };
}

const run = (world: WorldState, seconds: number): { world: WorldState; worst: number } => {
  let next = world;
  let worst = 0;
  for (let i = 0; i < seconds * 60 && activeVessel(next)?.motion.kind === 'physics'; i += 1) {
    next = tickWorld(next, [], sim).world;
    const v = activeVessel(next);
    if (v && i > seconds * 30) worst = Math.max(worst, Math.abs(angleDelta(v.angleRad, Math.PI / 2)));
  }
  return { world: next, worst };
};

describe('parachute torque', () => {
  it('swings a tilted capsule upright under its chute, and the swing dies away', () => {
    const start = falling(1.0);
    const { world, worst } = run(start, 12);
    const vessel = activeVessel(world)!;
    // Nose up within a few degrees (the chute is on top), and in the second half no swing wider than about 10 degrees.
    expect(Math.abs(angleDelta(vessel.angleRad, Math.PI / 2))).toBeLessThan(0.08);
    expect(worst).toBeLessThan(0.2);
    expect(Number.isFinite(vessel.angleRad)).toBe(true);
  });

  it('turns nothing when the tuning has no parachute torque', () => {
    const plain = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, parachuteTorque: undefined } } };
    let world = falling(1.0);
    for (let i = 0; i < 120; i += 1) world = tickWorld(world, [], plain).world;
    // Nothing turns it (SAS off): it stays tilted.
    expect(Math.abs(angleDelta(activeVessel(world)!.angleRad, Math.PI / 2))).toBeGreaterThan(0.9);
  });

  it('leaves a vessel with no open chute exactly as before (stowed chute, with and without the tuning)', () => {
    const plain = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, parachuteTorque: undefined } } };
    const start = falling(1.0);
    const stowed: WorldState = { ...start, vessels: start.vessels.map((vessel) => ({ ...vessel, parachute: { status: 'stowed' as const } })) };
    let a: WorldState = stowed;
    let b: WorldState = stowed;
    for (let i = 0; i < 180; i += 1) {
      a = tickWorld(a, [], sim).world;
      b = tickWorld(b, [], plain).world;
    }
    expect(a).toEqual(b);
  });

  it('places the pull by how open each chute is: a drogue alone pulls from the drogue', () => {
    const rocket = starterRocket();
    const placed = withStoredPlaces(rocket, sim.catalog);
    const assembly = assemble(placed, sim.catalog);
    // The starter rocket has only a main chute: armed with no drogue open, nothing pulls; deployed, the main pulls from its top.
    expect(parachutePull(assembly, { status: 'armed' }, 0, 2)).toBeNull();
    const pull = parachutePull(assembly, { status: 'deployed', deployedAtS: 0 }, 10, 2)!;
    const chute = assembly.allParts.find((part) => part.def.parachute)!;
    expect(pull.alongM).toBeCloseTo(chute.centreM + chute.heightM / 2, 9);
    expect(pull.areaM2).toBe(chute.def.parachute!.deployedDragAreaM2);
  });

  it('a chute off to one side hangs the vessel tilted (a choice: realistic, logged in decisions)', () => {
    const anchor = chuteAnchor({ comM: 0, comAcrossM: 0 }, { alongM: 0.3, acrossM: 0.6 }, { maxNaturalFrequencyRadS: 3, dampingRatio: 0.35 });
    // The lever points up and to the left of the axis, so at rest the axis leans about atan(0.6 / 0.3) off the airflow.
    expect(anchor.chute).toBeDefined();
    expect(Math.atan2(anchor.chute!.acrossM, anchor.chute!.alongM)).toBeGreaterThan(1);
  });
});

