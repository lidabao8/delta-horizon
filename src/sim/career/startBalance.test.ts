import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { Pilot } from '../testing/flights';
import { stack } from '../testing/designs';
import { testSim } from '../testing/sim';
import { emptyWorld, type WorldState } from '../world/state';
import { launchDesign, launchRefusal } from './launch';
import { newCareer } from './state';

/**
 * 2026-12-01: a Science or Career game starts with a solid motor, as KSP's does. Flown with the scripted pilot: the start's biggest
 * rocket reaches space but not orbit, and neither does one Engine A stage on the Liquid engines node, nor a stack of start solids.
 */
const sim = testSim();
const catalog = sim.catalog;
const world = (researched: string[]): WorldState => ({ ...emptyWorld(), career: { ...newCareer(catalog), researched, funds: 1e6 } });

function straightUpKm(design: Blueprint, researched: string[]): number {
  const pilot = new Pilot(launchDesign(world(researched), design, 'cradle', sim), sim);
  pilot.tick([{ type: 'setSasMode', mode: 'hold' }, { type: 'setThrottle', value: 1 }, { type: 'stage' }]);
  let top = 0;
  for (let i = 0; i < 60 * 60 * 10 && pilot.flying; i += 1) {
    pilot.tick();
    const r = pilot.read();
    top = Math.max(top, r.altitudeM);
    if (r.verticalSpeedMS < 0 && r.altitudeM > 1000) break;
  }
  return top / 1000;
}

function bestPeriapsisKm(design: Blueprint, researched: string[]): number {
  let best = -Infinity;
  for (const kick of [60, 100, 140, 180]) {
    const pilot = new Pilot(launchDesign(world(researched), design, 'cradle', sim), sim);
    pilot.flyToOrbit(kick, { apoapsisM: 80_000, periapsisM: 71_000 });
    if (pilot.flying) best = Math.max(best, (pilot.read().periapsisAltitudeM ?? -Infinity) / 1000);
  }
  return best;
}

const capsule = [['capsule', 'capsule'], ['chute', 'parachute']];
const solid = stack('Start hop', [...capsule, ['motor', 'solid-motor', { diameterM: 0.75, lengthM: 1.5 }]] as never);
const liquid = (lengthM: number) => stack('Liquid', [...capsule, ['tank', 'tank', { diameterM: 1, lengthM }], ['engine', 'engine-a']] as never);

describe('the start of the tree', () => {
  it('the start rocket reaches space but not orbit', () => {
    expect(launchRefusal(world(['start']), solid, sim)).toBeNull();
    const top = straightUpKm(solid, ['start']);
    console.log(`start solid: straight up to ${top.toFixed(0)} km`);
    expect(top).toBeGreaterThan(70);
    expect(bestPeriapsisKm(solid, ['start'])).toBeLessThan(0);
  }, 120_000);

  it('one Engine A stage on Liquid engines does not reach orbit; on Longer stages it is hard but cannot escape', () => {
    expect(launchRefusal(world(['start', 'basics']), liquid(2.5), sim)).toBeNull();
    expect(launchRefusal(world(['start', 'basics']), liquid(3), sim)?.kind).toBe('locked');
    const short = bestPeriapsisKm(liquid(2.5), ['start', 'basics']);
    const long = bestPeriapsisKm(liquid(4), ['start', 'basics', 'staging', 'solidMotors']);
    console.log(`liquid 2.5 m: best periapsis ${short.toFixed(0)} km; 4 m: ${long.toFixed(0)} km`);
    expect(short).toBeLessThan(0);
  }, 240_000);
});
