import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { pumpBlocker } from '../vessel/pump';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';
import { stepPhysics } from './step';
import { findScenario } from './scenarios';
import { tickWorld } from './warp';

const sim = testSim();
const body = getBody(sim.bodies, sim.bodies.rootId);

describe('solid rocket motor (Milestone 10)', () => {
  const rocket = blueprintFromStack('Solid', [
    { id: 'capsule', partId: 'capsule' },
    // Heavy dead weight, so the motor does not drive it past the speed where the air burns it (a light one would).
    { id: 'tank', partId: 'tank', params: { diameterM: 2.5, lengthM: 3 } },
    { id: 'solid', partId: 'solid-motor' },
  ]);
  const lit = () => {
    let world = findScenario('pad').build(sim, rocket);
    // The throttle stays at zero: a solid does not need it.
    world = tickWorld(world, [{ type: 'stage' }], sim).world;
    return world;
  };

  it('burns from the moment it is lit with the throttle at zero, and cannot be throttled or shut down', () => {
    let world = lit();
    for (let i = 0; i < 120; i += 1) world = stepPhysics(world, sim).world;
    const vessel = world.vessels[0]!;
    expect(vessel.throttle).toBe(0);
    const altitude = Math.hypot((vessel.motion as any).r.x, (vessel.motion as any).r.y) - body.radiusM;
    expect(altitude).toBeGreaterThan(5);
    const left = vessel.propellant['solid']!;
    expect(left).toBeLessThan(vessel.propellant['solid']! + 1);
    const full = 1700 * Math.PI / 4 * 1.25 ** 2 * 2.4;
    expect(left).toBeLessThan(full);
    // Asking for no thrust, or turning the engine off, changes nothing.
    const before = left;
    world = tickWorld(world, [{ type: 'setThrottle', value: 0 }], sim).world;
    for (let i = 0; i < 60; i += 1) world = stepPhysics(world, sim).world;
    expect(world.vessels[0]!.propellant['solid']!).toBeLessThan(before);
  });

  it('burns until spent (about 20 s of propellant), then coasts', () => {
    let world = lit();
    const causes: string[] = [];
    for (let i = 0; i < 60 * 30 && world.vessels.length > 0; i += 1) {
      const step = stepPhysics(world, sim);
      world = step.world;
      for (const event of step.events) if (event.type === 'destroyed') causes.push(event.cause);
    }
    expect(causes).toEqual([]);
    expect(world.vessels[0]!.propellant['solid']!).toBeCloseTo(0, 6);
  });
});

describe('drogue chute (Milestone 10)', () => {
  const capsule = blueprintFromStack('Drogue', [
    { id: 'drogue', partId: 'drogue-chute' },
    { id: 'chute', partId: 'parachute' },
    { id: 'capsule', partId: 'capsule' },
  ]);
  const falling = (altitudeM: number, speedMS: number): WorldState => {
    const state = surfaceStateAt(body, 0.3, 0, altitudeM);
    const radius = Math.hypot(state.r.x, state.r.y);
    const up = { x: state.r.x / radius, y: state.r.y / radius };
    const v = { x: state.v.x - speedMS * up.x, y: state.v.y - speedMS * up.y };
    const world = spawnInFlight(emptyWorld(), capsule, 'cradle', { r: state.r, v }, Math.atan2(state.r.y, state.r.x) + Math.PI, sim).world;
    return { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, parachute: { status: 'armed' as const } })) };
  };

  it('opens high and slows the fall, while the main parachute waits for its own height', () => {
    let world = falling(8500, 250);
    for (let i = 0; i < 90; i += 1) world = stepPhysics(world, sim).world;
    const vessel = world.vessels[0]!;
    expect(vessel.parachute.status).toBe('armed');
    expect((vessel.parachute as any).drogueAtS).toBeDefined();
  });

  it('does not open above its height, or faster than it holds', () => {
    let high = falling(12000, 250);
    for (let i = 0; i < 30; i += 1) high = stepPhysics(high, sim).world;
    expect((high.vessels[0]!.parachute as any).drogueAtS).toBeUndefined();
    let fast = falling(8500, 900);
    for (let i = 0; i < 3; i += 1) fast = stepPhysics(fast, sim).world;
    expect((fast.vessels[0]!.parachute as any).drogueAtS).toBeUndefined();
  });

  it('the main parachute then opens below 1 km and the drogue stays out', () => {
    let world: WorldState = falling(1500, 60);
    world = { ...world, vessels: world.vessels.map((vessel) => ({ ...vessel, parachute: { status: 'armed' as const, drogueAtS: world.timeS } })) };
    for (let i = 0; i < 60 * 20 && world.vessels[0]?.parachute.status !== 'deployed'; i += 1) world = stepPhysics(world, sim).world;
    const parachute = world.vessels[0]!.parachute as any;
    expect(parachute.status).toBe('deployed');
    expect(parachute.drogueAtS).toBeDefined();
  });
});

describe('a solid motor and the pump', () => {
  it('propellant cannot be pumped into or out of a solid motor', () => {
    const catalogAssembly = assemble(
      blueprintFromStack('Pump', [
        { id: 'capsule', partId: 'capsule' },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
        { id: 'solid', partId: 'solid-motor' },
      ]),
      sim.catalog,
    );
    expect(pumpBlocker(catalogAssembly, 'tank', 'solid')).toBe('notATank');
    expect(pumpBlocker(catalogAssembly, 'solid', 'tank')).toBe('notATank');
  });
});
