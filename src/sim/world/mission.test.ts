import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { flightReadouts } from './readouts';
import { bodyRootStateAt } from '../bodies/system';
import { angleDelta } from '../math/angles';
import { predictPatches } from '../orbit/patches';
import { vesselKinematics } from './kinematics';
import { groundClearanceM } from './rails';
import { stackOrder } from '../vessel/blueprint';
import { findScenario } from './scenarios';
import { activeVessel, type WorldState } from './state';
import { stepWorld } from './step';
import { tickWorld, warpLevels } from './warp';

const sim = testSim();

/**
 * Flies the starter rocket from the pad to orbit with the controls a player
 * has: throttle, steering, the stage key and SAS. A short push to the east
 * after lift-off, then SAS prograde lets gravity turn the rocket; it coasts
 * to apoapsis and burns there until the orbit clears the atmosphere.
 */
function flyToOrbit(kickSteps: number): { world: WorldState; events: SimEvent[]; log: string[] } {
  let world = findScenario('pad').build(sim, starterRocket());
  const events: SimEvent[] = [];
  const log: string[] = [];
  const step = (commands: Command[] = []): void => {
    const result = stepWorld(world, commands, sim);
    world = result.world;
    events.push(...result.events);
  };
  const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);
  const note = (label: string): void => {
    const r = read();
    log.push(
      `${label}: t=${world.timeS.toFixed(0)}s alt=${(r.altitudeM / 1000).toFixed(1)}km ` +
        `ap=${((r.apoapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km pe=${((r.periapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km ` +
        `speed=${r.orbitalSpeedMS.toFixed(0)}m/s mass=${(r.massKg / 1000).toFixed(2)}t`,
    );
  };

  step([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
  // Climb straight up to 1 km, then lean east and let SAS follow the velocity.
  while (read().altitudeM < 1000) step();
  step([{ type: 'setSteer', value: -1 }]);
  for (let i = 0; i < kickSteps; i += 1) step();
  step([{ type: 'setSteer', value: 0 }]);
  for (let i = 0; i < 240; i += 1) step();
  step([{ type: 'setSasMode', mode: 'prograde' }]);
  note('turn started');

  // Burn until the apoapsis is above the atmosphere, staging as tanks run dry.
  for (let i = 0; i < 60 * 600 && (read().apoapsisAltitudeM ?? 0) < 85_000; i += 1) {
    step(read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  step([{ type: 'setThrottle', value: 0 }]);
  note('engine cut');

  // Coast to apoapsis, then burn along the orbit until the low point is out of the air.
  for (let i = 0; i < 60 * 1200 && (read().timeToApoapsisS ?? 0) > 12; i += 1) step();
  note('at apoapsis');
  step([{ type: 'setThrottle', value: 1 }]);
  for (let i = 0; i < 60 * 300 && (read().periapsisAltitudeM ?? -1) < 75_000; i += 1) {
    step(read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
  }
  step([{ type: 'setThrottle', value: 0 }]);
  note('in orbit');
  return { world, events, log };
}

describe('the starter rocket', () => {
  it('reaches a stable orbit above the atmosphere, with the lander stage untouched', () => {
    const { world, events, log } = flyToOrbit(100);
    const vessel = activeVessel(world)!;
    const readouts = flightReadouts(vessel, world.timeS, sim);
    const summary = log.join('\n');

    expect(events.some((event) => event.type === 'destroyed'), summary).toBe(false);
    expect(readouts.periapsisAltitudeM!, summary).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, summary).toBeLessThan(400_000);
    // Stage 1 is gone and the lander has not been needed yet.
    expect(vessel.blueprint.parts.map((part) => part.id), summary).toContain('stage-2-engine');
    expect(vessel.propellant['lander-tank'], summary).toBeCloseTo(Math.PI * 0.625 ** 2 * 2 * 1000, 3);
    // With a reasonable turn there is propellant left in stage 2 towards the transfer burn.
    expect(vessel.propellant['stage-2-tank']!, summary).toBeGreaterThan(500);
  }, 60_000);

  it.each([60, 120])('still reaches orbit with a push of %i steps: the ascent is forgiving', (kickSteps) => {
    const { world, events, log } = flyToOrbit(kickSteps);
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(events.some((event) => event.type === 'destroyed'), log.join('\n')).toBe(false);
    expect(readouts.periapsisAltitudeM!, log.join('\n')).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, log.join('\n')).toBeLessThan(400_000);
  }, 60_000);
});

/**
 * From anywhere on the way to Lumen: warps out to it, then more gently down to
 * 150 km, and sets down under engine power, braking against the motion over
 * the ground as hard as needed to stop just above the surface.
 */
function warpAndLandOnLumen(start: WorldState): { world: WorldState; events: SimEvent[]; trace: string[] } {
  let world = start;
  const events: SimEvent[] = [];
  const tick = (commands: Command[] = []): void => {
    const result = tickWorld(world, commands, sim);
    world = result.world;
    events.push(...result.events);
  };
  const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);

  const levels = warpLevels(sim.catalog.tuning);
  tick([{ type: 'setThrottle', value: 0 }, { type: 'setWarp', index: levels.length - 1 }]);
  const trace: string[] = [];
  const note = (label: string): void => {
    const r = read();
    trace.push(`${label}: t=${world.timeS.toFixed(0)} ${r.bodyName} alt=${(r.altitudeM / 1000).toFixed(0)}km v=${r.orbitalSpeedMS.toFixed(0)} pe=${((r.periapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km ap=${((r.apoapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km`);
  };
  for (let i = 0; i < 20_000 && read().bodyName !== 'Lumen'; i += 1) tick();
  note('arrived');
  // Passing too high to land: on arrival, burn retrograde until the low point is about 40 km up.
  if ((read().periapsisAltitudeM ?? 0) > 100_000) {
    tick([{ type: 'setWarp', index: 0 }]);
    tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'orbit' }]);
    for (let i = 0; i < 60 * 30; i += 1) tick();
    tick([{ type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 300 && (read().periapsisAltitudeM ?? 0) > 40_000; i += 1) tick();
    tick([{ type: 'setThrottle', value: 0 }]);
    note('corrected');
  }
  tick([{ type: 'setWarp', index: levels.indexOf(100) }]);
  for (let i = 0; i < 20_000 && read().altitudeM > 150_000; i += 1) tick();
  tick([{ type: 'setWarp', index: 0 }]);
  note('at 150 km');

  tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
  const lumenBody = sim.bodies.bodies['lumen']!;
  const lumenGravity = lumenBody.mu / lumenBody.radiusM ** 2;
  for (let i = 0; i < 60 * 1500 && activeVessel(world) && !read().landed; i += 1) {
    const r = read();
    // The engine at the bottom, at its thrust limit (the lander's is set low for Lumen).
    const bottom = stackOrder(activeVessel(world)!.blueprint).at(-1)!;
    const thrustVacN = sim.catalog.parts[bottom.partId]!.engine!.thrustVacN;
    const fullThrustAccel = (thrustVacN * (bottom.params?.thrustLimit ?? 1)) / r.massKg;
    const heightM = Math.max(r.altitudeM - 3, 0.1);
    // The speed it could still stop from at half thrust, plus a slow final approach.
    const allowedMS = Math.sqrt(2 * (0.5 * fullThrustAccel - lumenGravity) * heightM) + 1.5;
    // On the braking curve it needs half thrust; faster than the curve, more; slower, just enough to hold.
    const excessMS = r.surfaceSpeedMS - allowedMS;
    // On a path that would miss the surface, or still moving fast sideways, brake fully first:
    // that is the capture burn, and it leaves a fall that is nearly straight down.
    const missing = (r.periapsisAltitudeM ?? -1) > 0 || r.horizontalSpeedMS > 30;
    const wanted = missing
      ? 1
      : excessMS > 0
        ? 0.5 + (4 * excessMS) / fullThrustAccel
        : (lumenGravity + 2 * excessMS) / fullThrustAccel;
    // Only thrust once the engine is pointing the right way.
    const off = Math.abs(r.noseFromVerticalRad - (r.progradeFromVerticalRad ?? 0));
    const aligned = Math.abs(Math.min(off, 2 * Math.PI - off) - Math.PI) < 0.3 || r.surfaceSpeedMS < 3;
    if (i % 60 === 0) trace.push(`pe=${((r.periapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km alt=${r.altitudeM.toFixed(0)} v=${r.surfaceSpeedMS.toFixed(1)} allowed=${allowedMS.toFixed(1)} thr=${wanted.toFixed(2)} aligned=${aligned} nose=${r.noseFromVerticalRad.toFixed(2)}`);
    tick([{ type: 'setThrottle', value: aligned ? Math.min(1, Math.max(0, wanted)) : 0 }]);
  }
  return { world, events, trace };
}

describe('landing on Lumen', () => {
  it('from the transfer, warps to Lumen and sets down under engine power', () => {
    const { world, events, trace } = warpAndLandOnLumen(findScenario('transfer').build(sim, starterRocket()));
    expect(events).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'lumen' }));
    expect(events.some((event) => event.type === 'warpStopped')).toBe(false);
    const crash = events.find((event) => event.type === 'destroyed');
    const summary = `${events.map((event) => event.type).join(', ')} ${JSON.stringify(crash)} ${trace.slice(-6).join(' | ')}`;
    expect(events.some((event) => event.type === 'destroyed'), summary).toBe(false);
    expect(events).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'firstLanding', bodyId: 'lumen' }));
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    expect(world.landedOn).toEqual(['lumen']);
  }, 120_000);
});

describe('the whole mission', () => {
  it('flies the starter rocket from the pad to standing on Lumen, with propellant to spare', () => {
    const orbit = flyToOrbit(100);
    let world = orbit.world;
    const log = [...orbit.log];
    const events: SimEvent[] = [...orbit.events];
    const step = (commands: Command[] = []): void => {
      const result = stepWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
    };
    const vessel = () => activeVessel(world)!;
    const read = () => flightReadouts(vessel(), world.timeS, sim);
    const propellantLeft = (): string =>
      Object.entries(vessel().propellant)
        .map(([tank, kg]) => `${tank} ${kg.toFixed(0)} kg`)
        .join(', ');
    log.push(`in orbit: ${propellantLeft()}`);

    // The transfer: leave when Lumen is far enough ahead that it arrives at the far side of the
    // transfer ellipse at the same time as the vessel (half an ellipse out to Lumen's distance).
    const cradle = sim.bodies.bodies['cradle']!;
    const lumen = sim.bodies.bodies['lumen']!;
    const lumenRadiusM = Math.hypot(lumen.orbit!.epochState.r.x, lumen.orbit!.epochState.r.y);
    const direction = Math.sign(lumen.rotationRateRadS) || -1;
    const orbitRadiusM = () => {
      const { r } = vesselKinematics(vessel(), world.timeS, sim);
      return Math.hypot(r.x, r.y);
    };
    const transferS = Math.PI * Math.sqrt(((orbitRadiusM() + lumenRadiusM) / 2) ** 3 / cradle.mu);
    const leadRad = direction * (Math.PI - (2 * Math.PI * transferS) / lumen.orbit!.periodS);
    const leadNow = (): number => {
      const { r } = vesselKinematics(vessel(), world.timeS, sim);
      const moon = bodyRootStateAt(sim.bodies, 'lumen', world.timeS).r;
      return angleDelta(Math.atan2(r.y, r.x), Math.atan2(moon.y, moon.x));
    };
    step([{ type: 'setSasMode', mode: 'prograde' }, { type: 'setVelocityReference', reference: 'orbit' }]);
    for (let i = 0; i < 60 * 2500 && Math.abs(angleDelta(leadRad, leadNow())) > 0.01; i += 1) step();
    log.push(`departing: lead ${((leadNow() * 180) / Math.PI).toFixed(1)}° (wanted ${((leadRad * 180) / Math.PI).toFixed(1)}°)`);

    // Burn prograde until the predicted path meets Lumen's sphere of influence.
    const meetsLumen = (): boolean => {
      const v = vessel();
      const { r, v: velocity } = vesselKinematics(v, world.timeS, sim);
      const patches = predictPatches({ r, v: velocity }, v.bodyId, world.timeS, sim.bodies, {
        clearanceM: groundClearanceM(v, sim),
        searchOrbits: 1,
        maxPatches: 2,
      });
      return patches.some((patch) => patch.bodyId === 'lumen');
    };
    step([{ type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 600; i += 1) {
      if (read().stagePropellantKg <= 0) step([{ type: 'stage' }]);
      else step();
      if ((read().apoapsisAltitudeM ?? Infinity) > lumenRadiusM - cradle.radiusM - 3_000_000 && i % 10 === 0 && meetsLumen()) break;
    }
    step([{ type: 'setThrottle', value: 0 }]);
    log.push(`transfer burn done: ap ${((read().apoapsisAltitudeM ?? NaN) / 1000).toFixed(0)} km, ${propellantLeft()}`);
    expect(meetsLumen(), log.join('\n')).toBe(true);

    const landing = warpAndLandOnLumen(world);
    world = landing.world;
    events.push(...landing.events);
    const summary = [...log, `landed: ${activeVessel(world) ? propellantLeft() : 'destroyed'}`, ...landing.trace.slice(0, 3), ...landing.trace.slice(-4)].join('\n');
    expect(events.some((event) => event.type === 'destroyed' && event.vesselId === world.activeVesselId), summary).toBe(false);
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    // Margin: even after this wasteful approach (a late correction, then killing all sideways speed
    // high up and falling straight down), the lander keeps about a quarter of its propellant,
    // some 900 m/s. Fail if a change to parts or bodies eats most of that.
    const landerTankKg = Math.PI * 0.625 ** 2 * 2 * 1000;
    expect(vessel().propellant['lander-tank']!, summary).toBeGreaterThan(0.15 * landerTankKg);
  }, 240_000);
});
