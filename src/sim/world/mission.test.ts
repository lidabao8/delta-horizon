import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import type { Command } from './commands';
import type { SimEvent } from './events';
import { flightReadouts } from './readouts';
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
    const { world, events, log } = flyToOrbit(300);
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

  it.each([200, 400])('still reaches orbit with a push of %i steps: the ascent is forgiving', (kickSteps) => {
    const { world, events, log } = flyToOrbit(kickSteps);
    const readouts = flightReadouts(activeVessel(world)!, world.timeS, sim);
    expect(events.some((event) => event.type === 'destroyed'), log.join('\n')).toBe(false);
    expect(readouts.periapsisAltitudeM!, log.join('\n')).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, log.join('\n')).toBeLessThan(400_000);
  }, 60_000);
});

describe('landing on Lumen', () => {
  it('from the transfer, warps to Lumen and sets down under engine power', () => {
    let world = findScenario('transfer').build(sim, starterRocket());
    const events: SimEvent[] = [];
    const tick = (commands: Command[] = []): void => {
      const result = tickWorld(world, commands, sim);
      world = result.world;
      events.push(...result.events);
    };
    const read = () => flightReadouts(activeVessel(world)!, world.timeS, sim);

    // Warp out to Lumen at full speed, then more gently down to 150 km, leaving time to turn round.
    const levels = warpLevels(sim.catalog.tuning);
    tick([{ type: 'setWarp', index: levels.length - 1 }]);
    for (let i = 0; i < 20_000 && read().bodyName !== 'Lumen'; i += 1) tick();
    expect(events).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'lumen' }));
    tick([{ type: 'setWarp', index: levels.indexOf(100) }]);
    for (let i = 0; i < 20_000 && read().altitudeM > 150_000; i += 1) tick();
    tick([{ type: 'setWarp', index: 0 }]);
    expect(read().altitudeM).toBeGreaterThan(100_000);
    expect(events.some((event) => event.type === 'warpStopped')).toBe(false);

    // Point against the motion over the ground and brake: as hard as needed to stop
    // just above the surface, easing to a gentle final descent.
    tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
    const lumenGravity = 1.6;
    const trace: string[] = [];
    for (let i = 0; i < 60 * 600 && activeVessel(world) && !read().landed; i += 1) {
      const r = read();
      const fullThrustAccel = 400_000 / r.massKg;
      const heightM = Math.max(r.altitudeM - 3, 0.1);
      // The speed it could still stop from at half thrust, plus a slow final approach.
      const allowedMS = Math.sqrt(2 * (0.5 * fullThrustAccel - lumenGravity) * heightM) + 1.5;
      // On the braking curve it needs half thrust; faster than the curve, more; slower, just enough to hold.
      const excessMS = r.surfaceSpeedMS - allowedMS;
      const wanted =
        excessMS > 0 ? 0.5 + (4 * excessMS) / fullThrustAccel : (lumenGravity + 2 * excessMS) / fullThrustAccel;
      // Only thrust once the engine is pointing the right way.
      const off = Math.abs(r.noseFromVerticalRad - (r.progradeFromVerticalRad ?? 0));
      const aligned = Math.abs(Math.min(off, 2 * Math.PI - off) - Math.PI) < 0.3 || r.surfaceSpeedMS < 3;
      if (i % 60 === 0) trace.push(`alt=${r.altitudeM.toFixed(0)} v=${r.surfaceSpeedMS.toFixed(1)} allowed=${allowedMS.toFixed(1)} thr=${wanted.toFixed(2)} aligned=${aligned} nose=${r.noseFromVerticalRad.toFixed(2)}`);
      tick([{ type: 'setThrottle', value: aligned ? Math.min(1, Math.max(0, wanted)) : 0 }]);
    }

    const crash = events.find((event) => event.type === 'destroyed');
    const summary = `${events.map((event) => event.type).join(', ')} ${JSON.stringify(crash)} ${trace.slice(-6).join(' | ')}`;
    expect(events.some((event) => event.type === 'destroyed'), summary).toBe(false);
    expect(events).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'firstLanding', bodyId: 'lumen' }));
    expect(activeVessel(world)!.motion.kind).toBe('landed');
    expect(world.landedOn).toEqual(['lumen']);
  }, 120_000);
});
