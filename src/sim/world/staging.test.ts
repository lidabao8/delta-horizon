import { describe, expect, it } from 'vitest';
import { surfaceStateAt } from '../bodies/rotation';
import type { Blueprint } from '../data/blueprintSchema';
import { vlen, type Vec2 } from '../math/vec2';
import { starterRocket, testCatalog } from '../testing/catalog';
import { relativeError } from '../testing/orbits';
import { simWithRootBody, testSim } from '../testing/sim';
import { assemble } from '../vessel/assemble';
import { blueprintFromStack } from '../vessel/blueprint';
import { coreColumn } from '../vessel/tree';
import { massProps } from '../vessel/massProps';
import type { Command } from './commands';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { flightReadouts } from './readouts';
import { findScenario } from './scenarios';
import { spawnInFlight, spawnOnPad } from './spawn';
import { activeVessel, emptyWorld, findVessel, type VesselState, type WorldState } from './state';
import { stepWorld } from './step';

const catalog = testCatalog();
const sim = testSim();
const chute = catalog.parts['parachute']!.parachute!;
const SAFE = chute.maxSafeDeploySpeedMS;
const cradle = sim.bodies.bodies['cradle']!;

function run(
  world: WorldState,
  context: SimContext,
  steps: number,
  script: (step: number) => Command[] = () => [],
): { world: WorldState; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let current = world;
  for (let step = 0; step < steps; step += 1) {
    const result = stepWorld(current, script(step), context);
    current = result.world;
    events.push(...result.events);
  }
  return { world: current, events };
}

const massOf = (vessel: VesselState): number =>
  massProps(assemble(vessel.blueprint, catalog), vessel.propellant).massKg;

const momentumOf = (world: WorldState, context: SimContext): Vec2 => {
  let x = 0;
  let y = 0;
  for (const vessel of world.vessels) {
    const { v } = vesselKinematics(vessel, world.timeS, context);
    x += massOf(vessel) * v.x;
    y += massOf(vessel) * v.y;
  }
  return { x, y };
};

const centreOfMass = (world: WorldState, context: SimContext): Vec2 => {
  let x = 0;
  let y = 0;
  let mass = 0;
  for (const vessel of world.vessels) {
    const { r } = vesselKinematics(vessel, world.timeS, context);
    x += massOf(vessel) * r.x;
    y += massOf(vessel) * r.y;
    mass += massOf(vessel);
  }
  return { x: x / mass, y: y / mass };
};

/** A capsule with a parachute, a small tank and an engine at a low thrust limit: a hopper. */
const hopper = (): Blueprint =>
  blueprintFromStack('Hopper', [
    { id: 'chute', partId: 'parachute' },
    { id: 'capsule', partId: 'capsule' },
    { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 0.6 } },
    { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.2 } },
  ]);

describe('stage separation', () => {
  const noGravity = simWithRootBody({ mu: 0, atmosphere: null });
  const coasting = (angularRateRadS = 0): WorldState => {
    const spawned = spawnInFlight(
      emptyWorld(),
      starterRocket(),
      'cradle',
      { r: { x: 2e6, y: 1e6 }, v: { x: 30, y: -12 } },
      0.4,
      noGravity,
      true,
    );
    const vessel = { ...activeVessel(spawned.world)!, angularRateRadS, sasMode: 'off' as const };
    return { ...spawned.world, vessels: [vessel] };
  };
  /** Applies the stage command without advancing time, so before and after can be compared exactly. */
  const stageOnce = (world: WorldState): { world: WorldState; events: readonly SimEvent[] } => {
    const before = world;
    const result = stepWorld(before, [{ type: 'stage' }], noGravity);
    return result;
  };

  it('conserves momentum and leaves the common centre of mass where it was', () => {
    const before = coasting();
    const total = momentumOf(before, noGravity);
    const centre = centreOfMass(before, noGravity);
    const { world } = stageOnce(before);

    expect(world.vessels).toHaveLength(2);
    const after = momentumOf(world, noGravity);
    expect(relativeError(after.x, total.x)).toBeLessThan(1e-12);
    expect(relativeError(after.y, total.y)).toBeLessThan(1e-12);
    // One step of coasting later, the centre of mass has simply moved at the common velocity.
    const moved = centreOfMass(world, noGravity);
    expect(moved.x).toBeCloseTo(centre.x + 30 / 60, 6);
    expect(moved.y).toBeCloseTo(centre.y - 12 / 60, 6);
  });

  it('conserves momentum when the vessel is turning as it separates', () => {
    const before = coasting(0.3);
    const total = momentumOf(before, noGravity);
    const { world } = stageOnce(before);
    const after = momentumOf(world, noGravity);
    expect(relativeError(after.x, total.x)).toBeLessThan(1e-12);
    expect(relativeError(after.y, total.y)).toBeLessThan(1e-12);
    // Both halves keep turning at the same rate.
    expect(world.vessels.map((vessel) => vessel.angularRateRadS)).toEqual([0.3, 0.3]);
  });

  it('drops the mass of the discarded stage and pushes the halves apart along the axis', () => {
    const before = coasting();
    const whole = massOf(activeVessel(before)!);
    const { world } = stageOnce(before);
    const kept = activeVessel(world)!;
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;

    // Stage 1: decoupler, a 1.75 m × 5 m tank (full, 12.5% structure) and Engine A (1,500 kg).
    const discarded = 50 + 1500 + Math.PI * 0.875 ** 2 * 5 * 1000 * 1.125;
    expect(massOf(debris)).toBeCloseTo(discarded, 6);
    expect(massOf(kept)).toBeCloseTo(whole - discarded, 6);

    // Relative speed is the eject impulse shared by mass, directed along the nose.
    const relative = {
      x: vesselKinematics(kept, world.timeS, noGravity).v.x - vesselKinematics(debris, world.timeS, noGravity).v.x,
      y: vesselKinematics(kept, world.timeS, noGravity).v.y - vesselKinematics(debris, world.timeS, noGravity).v.y,
    };
    expect(vlen(relative)).toBeCloseTo(2500 / massOf(kept) + 2500 / massOf(debris), 9);
    expect(Math.atan2(relative.y, relative.x)).toBeCloseTo(0.4, 9);
  });

  it('gives each half its own parts and propellant, and lights the engine above', () => {
    const { world, events } = stageOnce(coasting());
    const kept = activeVessel(world)!;
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;

    expect(coreColumn(debris.blueprint).map((part) => part.id)).toEqual(['decoupler-1', 'stage-1-tank', 'stage-1-engine']);
    expect(coreColumn(kept.blueprint).at(-1)!.id).toBe('stage-2-engine');
    expect(Object.keys(debris.propellant)).toEqual(['stage-1-tank']);
    expect(Object.keys(kept.propellant)).toEqual(['lander-tank', 'stage-2-tank']);

    expect(kept.id).toBe('vessel-1');
    // The first stage had fired; this press fired the second, which also lights stage 2's engine.
    expect(kept.nextStage).toBe(2);
    expect(debris.id).toBe('vessel-2');
    expect(debris.name).toBe('Lumen Starter debris');
    expect(debris.nextStage).toBe(0);
    expect(debris.throttle).toBe(0);
    expect(world.activeVesselId).toBe('vessel-1');

    expect(events.map((event) => event.type)).toEqual(['stageSeparated', 'engineIgnited']);
    expect(events[0]).toMatchObject({ vesselId: 'vessel-1', debrisId: 'vessel-2', decouplerId: 'decoupler-1' });
    expect(events[1]).toMatchObject({ engineId: 'stage-2-engine' });
  });

  it('places the halves end to end where the whole vessel was', () => {
    const before = coasting();
    const start = vesselKinematics(activeVessel(before)!, before.timeS, noGravity);
    const whole = assemble(starterRocket(), catalog);
    const wholeCom = massProps(whole, activeVessel(before)!.propellant).comM;
    // Bottom of the whole stack, in the world.
    const base = { x: start.r.x - Math.cos(0.4) * wholeCom, y: start.r.y - Math.sin(0.4) * wholeCom };

    // Apply the command only: a zero-length look at the state straight after separation.
    const { world } = stageOnce(before);
    const debris = world.vessels.find((vessel) => vessel.isDebris)!;
    const debrisCom = massProps(assemble(debris.blueprint, catalog), debris.propellant).comM;
    const debrisR = vesselKinematics(debris, world.timeS, noGravity).r;
    // After one step (1/60 s) the debris base has drifted with the vessel and been pushed back a little.
    const debrisBase = { x: debrisR.x - Math.cos(0.4) * debrisCom, y: debrisR.y - Math.sin(0.4) * debrisCom };
    expect(Math.hypot(debrisBase.x - base.x, debrisBase.y - base.y)).toBeLessThan(0.6);
  });

  it('stages through the whole starter rocket in order', () => {
    let world = coasting();
    world = { ...world, vessels: [{ ...activeVessel(world)!, nextStage: 0 }] };
    const types: string[] = [];
    for (let press = 0; press < 5; press += 1) {
      const result = stepWorld(world, [{ type: 'stage' }], noGravity);
      world = result.world;
      types.push(result.events.map((event) => event.type).join('+') || 'nothing');
    }
    expect(types).toEqual([
      'engineIgnited',
      'stageSeparated+engineIgnited',
      'stageSeparated+engineIgnited',
      'parachuteArmed',
      'nothing',
    ]);
    expect(world.vessels).toHaveLength(3);
    expect(coreColumn(activeVessel(world)!.blueprint).map((part) => part.id)).toEqual([
      'parachute',
      'capsule',
      'lander-tank',
      'lander-engine',
    ]);
  });

  it('on the pad: the dropped stage stays standing where it was', () => {
    let world = spawnOnPad(emptyWorld(), starterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'stage' }], sim).world; // light the first engine at zero throttle
    const result = run(world, sim, 30, (step) => (step === 0 ? [{ type: 'stage' }] : []));
    const debris = result.world.vessels.find((vessel) => vessel.isDebris)!;
    expect(debris.motion.kind).toBe('landed');
    expect(result.events.some((event) => event.type === 'landed' && event.vesselId === debris.id)).toBe(true);
  });
});

describe('debris far from the active vessel', () => {
  it('keeps falling through the air beyond the physics range (Milestone LF), and is removed past the debris range', () => {
    // Stage at 20 km while climbing fast: the spent stage is soon left more than 5 km behind.
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, 20_000);
    const start = (context: typeof sim) =>
      spawnInFlight(emptyWorld(), starterRocket(), 'cradle', { r: state.r, v: { x: state.v.x, y: state.v.y + 600 } }, Math.PI / 2, context, true).world;
    const commands = (step: number) => (step === 0 ? [{ type: 'stage' as const }, { type: 'setThrottle' as const, value: 1 }] : []);
    // With the real tuning, after 40 s it is more than 5 km away and still simulated.
    const kept = run(start(sim), sim, 60 * 40, commands);
    expect(kept.world.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1', 'vessel-2']);
    const flown = kept.world.vessels[0]!;
    const debris = kept.world.vessels[1]!;
    const a = vesselKinematics(flown, kept.world.timeS, sim).r;
    const b = vesselKinematics(debris, kept.world.timeS, sim).r;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(sim.catalog.tuning.physicsRangeM);
    // With a short debris range, it is removed once beyond it, as before Milestone LF.
    const short = { ...sim, catalog: { ...sim.catalog, tuning: { ...sim.catalog.tuning, debrisRangeM: sim.catalog.tuning.physicsRangeM } } };
    const removed = run(start(short), short, 60 * 40, commands);
    expect(removed.world.vessels.map((vessel) => vessel.id)).toEqual(['vessel-1']);
    expect(removed.events.find((event) => event.type === 'debrisRemoved')).toMatchObject({ vesselId: 'vessel-2' });
  });

  it('is kept while it is in range', () => {
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, 20_000);
    const world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', state, Math.PI / 2, sim, true).world;
    const result = run(world, sim, 60 * 3, (step) => (step === 0 ? [{ type: 'stage' }] : []));
    expect(result.world.vessels).toHaveLength(2);
    expect(result.events.some((event) => event.type === 'debrisRemoved')).toBe(false);
  });
});

describe('the parachute', () => {
  const OPEN_BELOW_M = catalog.tuning.parachuteOpenBelowM;
  const pod = (): Blueprint =>
    blueprintFromStack('Pod', [
      { id: 'chute', partId: 'parachute' },
      { id: 'capsule', partId: 'capsule' },
    ]);
  /** A pod `altitudeM` up, moving downwards at `descentMS` (negative: upwards) over the ground. */
  const descending = (altitudeM: number, descentMS: number, context = sim): WorldState => {
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, altitudeM);
    return spawnInFlight(
      emptyWorld(),
      pod(),
      'cradle',
      { r: state.r, v: { x: state.v.x, y: state.v.y - descentMS } },
      Math.PI / 2,
      context,
    ).world;
  };
  /** Stages the parachute and checks it was armed; where it can open at once, it opens in the same step. */
  const armed = (altitudeM: number, descentMS: number, opensAtOnce = false): WorldState => {
    const { world, events } = run(descending(altitudeM, descentMS), sim, 1, () => [{ type: 'stage' }]);
    expect(events.map((event) => event.type)).toEqual(opensAtOnce ? ['parachuteArmed', 'parachuteDeployed'] : ['parachuteArmed']);
    return world;
  };
  const wait = (world: WorldState) => flightReadouts(activeVessel(world)!, world.timeS, sim).parachuteWait;

  it('is armed by staging, and waits while it is too high', () => {
    const world = armed(3000, 100);
    expect(activeVessel(world)!.parachute).toEqual({ status: 'armed' });
    expect(wait(world)).toBe('too high');
    // Still waiting a second later, well above its opening height.
    const later = run(world, sim, 60);
    expect(later.events).toEqual([]);
    expect(activeVessel(later.world)!.parachute.status).toBe('armed');
  });

  it('opens by itself once low, descending and slow enough, and SAS hangs the vessel tail-down', () => {
    const next = armed(OPEN_BELOW_M - 100, 100, true);
    const vessel = activeVessel(next)!;
    expect(vessel.parachute).toEqual({ status: 'deployed', deployedAtS: 0 });
    expect(vessel.sasMode).toBe('retrograde');
    expect(vessel.velocityReference).toBe('surface');
  });

  it('opens over the opening time, raising drag as it does', () => {
    const open = armed(OPEN_BELOW_M - 100, 100, true);
    const fractionAfter = (seconds: number): number => {
      const later = run(open, sim, Math.round(seconds * 60) - 1).world;
      return flightReadouts(activeVessel(later)!, later.timeS, sim).parachuteOpenFraction;
    };
    expect(fractionAfter(0.5)).toBeCloseTo(0.25, 6);
    expect(fractionAfter(1)).toBeCloseTo(0.5, 6);
    expect(fractionAfter(2)).toBeCloseTo(1, 6);
    expect(fractionAfter(5)).toBe(1);
  });

  it('slows the descent to the parachute’s terminal velocity', () => {
    const { world } = run(armed(OPEN_BELOW_M - 100, 100, true), sim, 60 * 30);
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(readouts.parachute).toBe('deployed');
    // The parachute, plus the capsule falling base-first (a flat face, coefficient 1).
    const dragArea = chute.deployedDragAreaM2 + 1 * Math.PI * 0.625 ** 2;
    const terminal = Math.sqrt((2 * 900 * 9.81) / (readouts.airDensityKgM3 * dragArea));
    expect(-readouts.verticalSpeedMS).toBeGreaterThan(2);
    expect(relativeError(-readouts.verticalSpeedMS, terminal)).toBeLessThan(0.02);
  });

  it('waits while climbing, while too fast, and where there is no air', () => {
    const climbing = armed(OPEN_BELOW_M - 100, -50);
    expect(wait(climbing)).toBe('climbing');
    expect(run(climbing, sim, 1).events).toEqual([]);

    const fast = armed(OPEN_BELOW_M - 100, SAFE + 50);
    expect(wait(fast)).toBe('too fast');
    expect(run(fast, sim, 1).events).toEqual([]);

    const vacuum = armed(71_000, 900);
    expect(wait(vacuum)).toBe('no air');
    expect(run(vacuum, sim, 60).events).toEqual([]);
  });

  it('is torn off if, once open, it meets air faster than it can bear', () => {
    const start = descending(3000, SAFE + 50);
    const vessel = activeVessel(start)!;
    const open: WorldState = { ...start, vessels: [{ ...vessel, parachute: { status: 'deployed', deployedAtS: 0 } }] };
    const { world, events } = run(open, sim, 1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'parachuteDestroyed', safeSpeedMS: SAFE });
    expect(events[0]!.type === 'parachuteDestroyed' && events[0]!.airspeedMS).toBeCloseTo(SAFE + 50, 0);
    expect(activeVessel(world)!.parachute).toEqual({ status: 'destroyed' });
    // It cannot be armed again.
    expect(stepWorld(world, [{ type: 'stage' }], sim).events).toEqual([]);
  });

  it('is the last stage: nothing is armed while a decoupler remains', () => {
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, 3000);
    const world = spawnInFlight(emptyWorld(), starterRocket(), 'cradle', state, Math.PI / 2, sim, true).world;
    const { events } = run(world, sim, 1, () => [{ type: 'stage' }]);
    expect(events[0]!.type).toBe('stageSeparated');
  });

  it('lands the fully fuelled starter lander slower than its engine can take', () => {
    const lander = blueprintFromStack('Lander', [
      { id: 'chute', partId: 'parachute' },
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'engine', partId: 'engine-a', params: { thrustLimit: 0.1 } },
    ]);
    const state = surfaceStateAt(cradle, Math.PI / 2, 0, 3000);
    let world = spawnInFlight(emptyWorld(), lander, 'cradle', state, Math.PI / 2, sim, true).world;
    world = stepWorld(world, [{ type: 'stage' }], sim).world;
    const landing = run(world, sim, 60 * 400);
    const landed = landing.events.find((event) => event.type === 'landed');
    expect(landing.events.some((event) => event.type === 'destroyed')).toBe(false);
    expect(landed?.type === 'landed' && landed.descentSpeedMS).toBeLessThan(catalog.parts['engine-a']!.crashToleranceMS - 1);
  }, 30_000);
});

describe('a suborbital hop', () => {
  it('lifts off, coasts, and lands under a parachute armed on the way up', () => {
    // Fifteen seconds of thrust (ten before the 2026-12-19 rebalance made Engine A heavier), then cut the engine and arm the
    // parachute while still climbing.
    const script = (step: number): Command[] => {
      if (step === 0) return [{ type: 'stage' }, { type: 'setThrottle', value: 1 }];
      if (step === 900) return [{ type: 'setThrottle', value: 0 }, { type: 'stage' }];
      return [];
    };
    const climb = run(spawnOnPad(emptyWorld(), hopper(), 'cradle', sim).world, sim, 901, script);
    expect(climb.events.map((event) => event.type)).toEqual(['engineIgnited', 'liftoff', 'parachuteArmed']);

    // It waits over the top and opens by itself on the way down, below its opening height.
    const landing = run(climb.world, sim, 60 * 400);
    let peakM = 0;
    let openedAtM = Infinity;
    {
      let world = climb.world;
      for (let step = 0; step < 60 * 400 && activeVessel(world)?.motion.kind !== 'landed'; step += 1) {
        const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
        peakM = Math.max(peakM, readouts.altitudeM);
        const result = stepWorld(world, [], sim);
        if (result.events.some((event) => event.type === 'parachuteDeployed')) openedAtM = readouts.altitudeM;
        world = result.world;
      }
    }
    expect(peakM).toBeGreaterThan(2000);
    expect(openedAtM).toBeLessThan(catalog.tuning.parachuteOpenBelowM);
    expect(openedAtM).toBeGreaterThan(catalog.tuning.parachuteOpenBelowM - 100);
    // 2026-12-12: the touchdown (with the speed it came down at) and the landing (once it is at rest) are separate now.
    expect(landing.events.map((event) => event.type)).toEqual(['parachuteDeployed', 'touchdown', 'landed']);
    const landed = landing.events[1]!;
    // Slower than the engine's crash tolerance, with propellant still on board.
    expect(landed.type === 'touchdown' && landed.descentSpeedMS).toBeLessThan(7);
    expect(landed.type === 'touchdown' && landed.descentSpeedMS).toBeGreaterThan(2);
    const vessel = activeVessel(landing.world)!;
    expect(vessel.motion.kind).toBe('landed');
    // The parachute had SAS following retrograde; standing on the ground it holds upright instead.
    expect(vessel.sasMode).toBe('hold');
    expect(vessel.propellant['tank']).toBeGreaterThan(100);
    expect(findVessel(landing.world, 'vessel-1')).toBeDefined();
  }, 30_000);

  /** Burns the hopper's whole tank, then reports how fast it is falling as it passes 2 km on the way down. */
  const fallSpeedAfterHighHop = (descentCommands: Command[]): number => {
    let { world } = run(spawnOnPad(emptyWorld(), hopper(), 'cradle', sim).world, sim, 60 * 35, (step) =>
      step === 0 ? [{ type: 'stage' }, { type: 'setThrottle', value: 1 }] : [],
    );
    // Above the air, choose how to come down.
    world = stepWorld(world, descentCommands, sim).world;
    let fallSpeedMS = 0;
    for (let step = 0; step < 60 * 900; step += 1) {
      const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
      fallSpeedMS = -readouts.verticalSpeedMS;
      if (readouts.verticalSpeedMS < 0 && readouts.altitudeM < 2000) break;
      world = stepWorld(world, [], sim).world;
    }
    return fallSpeedMS;
  };

  it('after a climb to high altitude, falls slowly enough tail-first for the parachute, and faster nose-first', () => {
    // SAS hold keeps the nose up, so it falls engine-first: a blunt shape.
    const tailFirst = fallSpeedAfterHighHop([]);
    const noseFirst = fallSpeedAfterHighHop([{ type: 'setSasMode', mode: 'prograde' }]);
    expect(tailFirst).toBeGreaterThan(100);
    expect(tailFirst).toBeLessThan(SAFE - 50);
    expect(noseFirst).toBeGreaterThan(tailFirst * 1.2);
  }, 30_000);
});

describe('coming home from orbit', () => {
  it('re-enters from low orbit and lands under the armed parachute', () => {
    let world = findScenario('low-orbit').build(sim, starterRocket());
    const events: SimEvent[] = [];
    const step = (commands: Command[] = []): void => {
      const result = stepWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
    };
    const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);
    // Turn against the motion and burn until the low point is well inside the atmosphere.
    step([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'orbit' }]);
    for (let i = 0; i < 60 * 30; i += 1) step();
    step([{ type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 120 && (read().periapsisAltitudeM ?? 0) > 20_000; i += 1) step();
    // Drop the spent stage, cut the engine and arm the parachute; SAS keeps the tail into the airflow.
    step([{ type: 'setThrottle', value: 0 }, { type: 'stage' }]);
    step([{ type: 'stage' }]);
    expect(read().parachute).toBe('armed');
    step([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
    for (let i = 0; i < 60 * 3000 && activeVessel(world) && !read().landed; i += 1) step();

    const mine = events.filter((event) => event.vesselId === 'vessel-1');
    const summary = mine.map((event) => event.type).join(', ');
    expect(mine.some((event) => event.type === 'destroyed'), summary).toBe(false);
    expect(mine.some((event) => event.type === 'parachuteDeployed'), summary).toBe(true);
    expect(mine.some((event) => event.type === 'landed'), summary).toBe(true);
  }, 60_000);
});
