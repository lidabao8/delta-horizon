import { describe, expect, it } from 'vitest';
import { starterRocket } from '../testing/catalog';
import { capsuleParts, stack } from '../testing/designs';
import { flightReadouts } from './readouts';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { tickWorld } from './warp';
import type { SimEvent } from './events';
import { Pilot } from '../testing/flights';
import { testSim } from '../testing/sim';
import { findScenario } from './scenarios';

const sim = testSim();

describe('landing on the new worlds with only a player’s controls', () => {
  it.each(['rust', 'ember'])('the starter rocket in low orbit lands on %s under engine power', (id) => {
    const pilot = new Pilot(findScenario(`orbit-${id}`).build(sim, starterRocket()), sim);
    const trace: string[] = [];
    pilot.landUnderPower(trace);
    const summary = [...pilot.log, ...trace.slice(-6)].join('\n');
    expect(pilot.events.some((event) => event.type === 'destroyed' && !event.isDebris), summary).toBe(false);
    expect(pilot.events, summary).toContainEqual(expect.objectContaining({ type: 'landed', bodyId: id }));
  }, 120_000);
});

/**
 * Vesper (Milestone 11d): its thick air stops a capsule fast; since 2026-12-13 it no longer crushes tanks and engines, and it heats
 * an entry hard, so what lands is a capsule with its parachute and a heat shield. Flown with only the controls a player has: SAS prograde, the stage key.
 */
describe('entering Vesper’s air', () => {
  const sim2 = sim;
  function enter(shield: boolean, horizontalMS: number, downMS: number): { events: SimEvent[]; peakHeat: number; landed: boolean } {
    const pod = stack('Entry pod', [...(shield ? [['shield', 'heat-shield'] as [string, string]] : []), ...capsuleParts]);
    const r = 600_000 + 139_000;
    let world = spawnInFlight(emptyWorld(), pod, 'vesper', { r: { x: 0, y: r }, v: { x: horizontalMS, y: -downMS } }, Math.atan2(-downMS, horizontalMS), sim2).world;
    world = tickWorld(world, [{ type: 'setSasMode', mode: 'prograde' }, { type: 'setVelocityReference', reference: 'orbit' }], sim2).world;
    const events: SimEvent[] = [];
    let peakHeat = 0;
    let landed = false;
    for (let i = 0; i < 60 * 9000 && activeVessel(world) && !landed; i += 1) {
      const result = tickWorld(world, i === 600 ? [{ type: 'stage' }] : [], sim2);
      world = result.world;
      events.push(...result.events);
      const vessel = activeVessel(world);
      if (!vessel) break;
      const readouts = flightReadouts(vessel, world.timeS, sim2);
      peakHeat = Math.max(peakHeat, readouts.heatFraction);
      landed = readouts.landed;
    }
    return { events, peakHeat, landed };
  }

  // 2026-12-13 (the user: "you need a heat shield more for Vesper"): Vesper's air heats 150 times harder (`heatFactor`), so a
  // shield is needed coming down from orbit, and it copes up to about 2,300 m/s (was 2,700 m/s before).
  it('a capsule with a heat shield entering at 2,300 m/s comes down under its parachute, well within the shield’s limit', () => {
    const { events, peakHeat, landed } = enter(true, 2300, 450);
    expect(events.some((event) => event.type === 'destroyed')).toBe(false);
    expect(events.some((event) => event.type === 'partLost')).toBe(false);
    expect(peakHeat).toBeLessThan(0.9);
    expect(landed).toBe(true);
  }, 120_000);

  it('without a shield, even a slower entry from orbit (2,000 m/s) burns the capsule (2026-12-13; it used to need none)', () => {
    const { events } = enter(false, 2000, 400);
    expect(events).toContainEqual(expect.objectContaining({ type: 'destroyed', cause: 'heat' }));
  }, 120_000);

  it('known limit: the direct arrival speed of a Hohmann transfer (about 3,000 m/s) on a steep path burns the capsule even with a shield, so a capture burn or a shallow pass comes first', () => {
    const { events } = enter(true, 3000, 1000);
    expect(events).toContainEqual(expect.objectContaining({ type: 'destroyed', cause: 'heat' }));
  }, 120_000);
});
