import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';

/**
 * The starter rocket flown with only the controls a player has (throttle,
 * steering, the stage key, SAS and warp), by the scripted pilot in
 * `src/sim/testing/flights.ts`.
 */

const sim = testSim();

const onPad = (): Pilot => new Pilot(findScenario('pad').build(sim, starterRocket()), sim);
const destroyed = (pilot: Pilot): boolean => pilot.events.some((event) => event.type === 'destroyed' && !event.isDebris);

describe('the starter rocket', () => {
  it('reaches a stable orbit above the atmosphere, with the lander stage untouched', () => {
    const pilot = onPad();
    pilot.flyToOrbit(100);
    const readouts = pilot.read();
    const vessel = pilot.vessel();
    const summary = pilot.log.join('\n');

    expect(destroyed(pilot), summary).toBe(false);
    expect(readouts.periapsisAltitudeM!, summary).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, summary).toBeLessThan(400_000);
    // Stage 1 is gone and the lander has not been needed yet.
    expect(vessel.blueprint.parts.map((part) => part.id), summary).toContain('stage-2-engine');
    expect(vessel.propellant['lander-tank'], summary).toBeCloseTo(Math.PI * 0.625 ** 2 * 2 * 1000, 3);
    // With a reasonable turn there is propellant left in stage 2 towards the transfer burn.
    expect(vessel.propellant['stage-2-tank']!, summary).toBeGreaterThan(500);
  }, 60_000);

  it.each([60, 120])('still reaches orbit with a push of %i steps: the ascent is forgiving', (kickSteps) => {
    const pilot = onPad();
    pilot.flyToOrbit(kickSteps);
    const readouts = pilot.read();
    expect(destroyed(pilot), pilot.log.join('\n')).toBe(false);
    expect(readouts.periapsisAltitudeM!, pilot.log.join('\n')).toBeGreaterThan(70_000);
    expect(readouts.apoapsisAltitudeM!, pilot.log.join('\n')).toBeLessThan(400_000);
  }, 60_000);
});

describe('landing on Lumen', () => {
  it('from the transfer, warps to Lumen and sets down under engine power', () => {
    const pilot = new Pilot(findScenario('transfer').build(sim, starterRocket()), sim);
    pilot.arriveAtLumen(40_000);
    pilot.descendTo(150_000);
    const trace: string[] = [];
    pilot.landUnderPower(trace);
    const events = pilot.events;
    const summary = `${pilot.log.join('\n')}\n${trace.slice(-6).join(' | ')}`;
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'soiChanged', toBodyId: 'lumen' }));
    expect(events.some((event) => event.type === 'warpStopped'), summary).toBe(false);
    expect(destroyed(pilot), summary).toBe(false);
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    expect(events, summary).toContainEqual(expect.objectContaining({ type: 'firstLanding', bodyId: 'lumen' }));
    expect(pilot.vessel().motion.kind).toBe('landed');
    expect(pilot.world.landedOn).toEqual(['lumen']);
  }, 120_000);
});

describe('the whole mission', () => {
  it('flies the starter rocket from the pad to standing on Lumen, with propellant to spare', () => {
    const pilot = onPad();
    pilot.flyToOrbit(100);
    pilot.log.push(`in orbit: ${pilot.propellantLeft()}`);
    pilot.transferToLumen();
    expect(pilot.meetsLumen(), pilot.log.join('\n')).toBe(true);
    // The transfer meets Lumen's sphere but passes high: on arrival, lower the pass to about 40 km.
    pilot.arriveAtLumen(40_000);
    pilot.descendTo(150_000);
    const trace: string[] = [];
    pilot.landUnderPower(trace);
    const summary = [...pilot.log, `landed: ${pilot.flying ? pilot.propellantLeft() : 'destroyed'}`, ...trace.slice(-4)].join('\n');
    expect(destroyed(pilot), summary).toBe(false);
    expect(pilot.events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: 'lumen' }));
    // Margin: even after this wasteful approach (a late correction, then killing all sideways speed
    // high up and falling straight down), the lander keeps about a quarter of its propellant,
    // some 900 m/s. Fail if a change to parts or bodies eats most of that.
    const landerTankKg = Math.PI * 0.625 ** 2 * 2 * 1000;
    expect(pilot.vessel().propellant['lander-tank']!, summary).toBeGreaterThan(0.15 * landerTankKg);
  }, 240_000);
});
