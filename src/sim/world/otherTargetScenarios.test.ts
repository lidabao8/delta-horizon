import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { schwarzschildRadiusM } from '../math/gravDilation';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { findScenario } from './scenarios';
import { activeVessel, type WorldState } from './state';
import { topRailsIndex } from './deepWarp';
import { realSpeedMS } from './shipClock';
import { tickWorld } from './warp';

/** Milestone T step T10: the "Other targets" dev scenarios build and do what their descriptions say. */
const sim = testSim();
const C = SPEED_OF_LIGHT_MS;
const shipClockS = (vessel: { readonly clockLagS?: number }, timeS: number): number => timeS - (vessel.clockLagS ?? 0);
const build = (id: string): WorldState => findScenario(id).build(sim, starterRocket());
const state = (world: WorldState) => vesselKinematics(activeVessel(world)!, world.timeS, sim);

function fly(start: WorldState, ticks: number, warpIndex: number, stop: (events: readonly SimEvent[], world: WorldState) => boolean = () => false) {
  let world = start;
  const events: SimEvent[] = [];
  for (let tick = 0; tick < ticks; tick += 1) {
    const result = tickWorld(world, world.warpIndex !== warpIndex && !events.some((event) => event.type === 'warpStopped') ? [{ type: 'setWarp', index: warpIndex }] : [], sim);
    events.push(...result.events);
    world = result.world;
    if (stop(result.events, world)) break;
  }
  return { world, events };
}

describe('the Other targets dev scenarios (T10)', () => {
  it('Arriving at the Twins: coasting at 2,000 km/s, it enters Kindle’s sphere in about 13 minutes', () => {
    const world = build('twins-arriving');
    const vessel = activeVessel(world)!;
    expect(vessel.bodyId).toBe('neighborhood');
    const { v } = state(world);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(2e6, 0);
    const out = fly(world, 60 * 60 * 15, 0, (events) => events.some((event) => event.type === 'soiChanged'));
    const entered = out.events.find((event) => event.type === 'soiChanged');
    expect(entered && JSON.stringify(entered)).toContain('kindle');
    const minutes = (out.world.timeS - world.timeS) / 60;
    console.log(`twins: enters Kindle's sphere after ${minutes.toFixed(1)} min`);
    expect(minutes).toBeGreaterThan(12);
    expect(minutes).toBeLessThan(15);
  }, 120_000);

  it('Orbit round Lantern: a 7 minute circle at about 305 km/s, no beam harm over years of warp, and the clock falls behind home', () => {
    const world = build('lantern-orbit');
    const { r, v } = state(world);
    expect(activeVessel(world)!.bodyId).toBe('lantern');
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(2e7, -1);
    const speed = Math.hypot(v.x, v.y);
    expect(speed / 1000).toBeGreaterThan(300);
    expect(speed / 1000).toBeLessThan(310);
    const periodS = (2 * Math.PI * 2e7) / speed;
    expect(periodS / 60).toBeGreaterThan(6.5);
    expect(periodS / 60).toBeLessThan(7.5);
    // Top rails warp for 1,500 ticks: hundreds of days, no stop for heat and no part lost.
    const out = fly(world, 1500, topRailsIndex(sim.catalog.tuning));
    expect(out.events.filter((event) => event.type === 'partLost' || event.type === 'destroyed' || event.type === 'warpStopped')).toEqual([]);
    const vessel = activeVessel(out.world)!;
    expect(vessel.bodyId).toBe('lantern');
    const days = (out.world.timeS - world.timeS) / 86_400;
    const perDayS = (out.world.timeS - shipClockS(vessel, out.world.timeS)) / days;
    console.log(`lantern orbit: ${days.toFixed(0)} days, clock ${perDayS.toFixed(3)} s slow each day`);
    expect(days).toBeGreaterThan(100);
    expect(perDayS).toBeGreaterThan(0.11);
    expect(perDayS).toBeLessThan(0.15);
  }, 120_000);

  it("In Lantern's beam: at top rails warp the heat stops the warp before a part is lost", () => {
    const world = build('lantern-beam');
    expect(activeVessel(world)!.bodyId).toBe('lantern');
    const out = fly(world, 20_000, topRailsIndex(sim.catalog.tuning), (events) => events.some((event) => event.type === 'warpStopped' || event.type === 'partLost' || event.type === 'destroyed'));
    const first = out.events.find((event) => event.type === 'warpStopped' || event.type === 'partLost' || event.type === 'destroyed');
    const minutes = (out.world.timeS - world.timeS) / 60;
    console.log(`lantern beam: ${first?.type} after ${minutes.toFixed(1)} min`);
    expect(first?.type).toBe('warpStopped');
    expect(JSON.stringify(first)).toContain('heat');
    expect(minutes).toBeGreaterThan(6);
    expect(minutes).toBeLessThan(12);
    // At 1× nothing stops the beam: the Decoupler is lost.
    const slow = fly(world, 60 * 60 * 12, 0, (events) => events.some((event) => event.type === 'partLost' || event.type === 'destroyed'));
    const lost = slow.events.find((event) => event.type === 'partLost');
    console.log(`lantern beam at 1x: ${lost && 'partName' in lost ? lost.partName : 'nothing'} lost after ${((slow.world.timeS - world.timeS) / 60).toFixed(1)} min`);
    expect(JSON.stringify(lost)).toContain('Decoupler');
  }, 120_000);

  it('Tight orbit round the Maw: half the speed of light at 2 horizon radii, one turn in about 4 minutes, and it stays up', () => {
    const world = build('maw-orbit');
    const rs = schwarzschildRadiusM(getBody(sim.bodies, 'maw').mu);
    const { r, v } = state(world);
    expect(Math.hypot(r.x, r.y) / rs).toBeCloseTo(2, 6);
    // The state velocity is the proper velocity near a compact body: c/2, which is c/√5 (0.447c) as the HUD shows it.
    expect(Math.hypot(v.x, v.y) / C).toBeCloseTo(0.5, 3);
    expect(realSpeedMS(activeVessel(world)!, Math.hypot(v.x, v.y), sim) / C).toBeCloseTo(1 / Math.sqrt(5), 3);
    // 250 s of crew time at 1× (warp follows the crew's clock, so about 395 s at home): about 1.6 turns of 248 s.
    const out = fly(world, 60 * 250, 0);
    expect(out.events.filter((event) => event.type === 'destroyed' || event.type === 'partLost')).toEqual([]);
    const after = state(out.world);
    const ratio = Math.hypot(after.r.x, after.r.y) / rs;
    const homeSpanS = out.world.timeS - world.timeS;
    const periodS = (2 * Math.PI * 2 * rs) / Math.hypot(v.x, v.y);
    const turns = ((Math.atan2(after.r.y, after.r.x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI);
    const expected = (homeSpanS / periodS) % 1;
    console.log(`maw orbit: period ${periodS.toFixed(1)} s, ${homeSpanS.toFixed(1)} s at home, ${turns.toFixed(3)} of a turn past the start (expected ${expected.toFixed(3)})`);
    expect(periodS / 60).toBeGreaterThan(3.9);
    expect(periodS / 60).toBeLessThan(4.3);
    expect(Math.abs(turns - expected)).toBeLessThan(0.01);
    console.log(`maw orbit: after the run at ${ratio.toFixed(4)} horizon radii`);
    expect(ratio).toBeGreaterThan(1.95);
    expect(ratio).toBeLessThan(2.05);
    const vessel = activeVessel(out.world)!;
    const shipS = shipClockS(vessel, out.world.timeS) - shipClockS(activeVessel(world)!, world.timeS);
    const homeS = out.world.timeS - world.timeS;
    console.log(`maw orbit: 1 day aboard is ${(homeS / shipS).toFixed(3)} days at home`);
    expect(homeS / shipS).toBeCloseTo(1.58, 1);
  }, 180_000);

  it('Falling into the Maw: lost beyond the horizon in about a minute of home time', () => {
    const world = build('maw-falling');
    const out = fly(world, 60 * 180, 0, (events) => events.some((event) => event.type === 'destroyed'));
    const lost = out.events.find((event): event is Extract<SimEvent, { type: 'destroyed' }> => event.type === 'destroyed');
    expect(lost?.cause).toBe('horizon');
    const seconds = out.world.timeS - world.timeS;
    console.log(`maw fall: lost after ${seconds.toFixed(1)} s home time, ship clock ${lost?.clocks?.shipTimeS?.toFixed(1)} s`);
    expect(seconds).toBeGreaterThan(40);
    expect(seconds).toBeLessThan(90);
  }, 120_000);
});
