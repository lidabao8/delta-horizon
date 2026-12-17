import { describe, expect, it } from 'vitest';
import { bodyRootStateAt, getBody } from '../bodies/system';
import { schwarzschildRadiusM } from '../math/gravDilation';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { capsuleOnly, testSim } from '../testing/sim';
import { describeLoss } from '../../ui/eventMessages';
import { topRailsIndex } from './deepWarp';
import type { SimEvent } from './events';
import { toRails } from './rails';
import { spawnInFlight } from './spawn';
import { activeVessel, emptyWorld } from './state';
import { stepPhysics } from './step';
import { tickWorld, warpLevels } from './warp';

/** Milestone T step T7: the Maw's event horizon. */
const sim = testSim();
const tuning = sim.catalog.tuning;
const maw = getBody(sim.bodies, 'maw');
const rs = schwarzschildRadiusM(maw.mu);
const C = SPEED_OF_LIGHT_MS;

const destroyedOf = (events: readonly SimEvent[]) => events.find((event): event is Extract<SimEvent, { type: 'destroyed' }> => event.type === 'destroyed');

describe('the Maw’s event horizon (T7)', () => {
  it('its radius is its horizon', () => {
    expect(maw.radiusM / rs).toBeCloseTo(1, 9);
    expect(maw.isStar).toBe(true);
  });

  it('a capsule falling in physics is lost beyond the horizon, its clock far behind home', () => {
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', { r: { x: 1.05 * rs, y: 0 }, v: { x: 0, y: 0 } }, 0, sim).world;
    const events: SimEvent[] = [];
    for (let i = 0; i < 60 * 60 && activeVessel(world); i += 1) {
      const result = stepPhysics(world, sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(activeVessel(world)).toBeUndefined();
    const lost = destroyedOf(events)!;
    expect(lost.cause).toBe('horizon');
    expect(lost.clocks!.homeTimeS).toBeCloseTo(lost.timeS, 9);
    // Near the horizon the clock runs at a fraction of home time: well under 60% of the fall's home seconds passed on board.
    expect(lost.clocks!.shipTimeS).toBeLessThan(0.6 * lost.clocks!.homeTimeS);
    expect(lost.clocks!.shipTimeS).toBeGreaterThan(0);
    const text = describeLoss(lost, maw.name);
    expect(text).toMatch(/^Capsule|lost beyond the Maw's event horizon\./);
    expect(text).toContain("lost beyond the Maw's event horizon.");
    expect(text).toContain('Its clock read');
  });

  it('rails warp stops before the flown vessel reaches the horizon, and physics then loses it', () => {
    // An orbit from 4 r_s whose periapsis is inside the horizon.
    const r0 = 4 * rs;
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', { r: { x: r0, y: 0 }, v: { x: 0, y: 0.2 * Math.sqrt(maw.mu / r0) } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const level = topRailsIndex(tuning);
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 500 && !events.some((event) => event.type === 'warpStopped'); tick += 1) {
      const result = tickWorld(world, world.warpIndex === level ? [] : [{ type: 'setWarp', index: level }], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.find((event) => event.type === 'warpStopped')).toMatchObject({ reason: 'impact' });
    expect(activeVessel(world)).toBeDefined();
    for (let i = 0; i < 60 * 120 && activeVessel(world); i += 1) {
      const result = tickWorld(world, [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(destroyedOf(events)?.cause).toBe('horizon');
  });

  it('a vessel left on rails falling in is lost unattended, beyond the horizon', () => {
    const r0 = 4 * rs;
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'maw', { r: { x: r0, y: 0 }, v: { x: 0, y: 0.2 * Math.sqrt(maw.mu / r0) } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)), activeVesselId: null };
    const events: SimEvent[] = [];
    const level = topRailsIndex(tuning);
    for (let tick = 0; tick < 500 && world.vessels.length > 0; tick += 1) {
      const result = tickWorld(world, world.warpIndex === level ? [] : [{ type: 'setWarp', index: level }], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(events.find((event) => event.type === 'lostUnattended')).toMatchObject({ cause: 'horizon', bodyId: 'maw' });
  });

  it('arriving from between the stars at 4% of c (below the dust), the deep warp stops at the Maw’s sphere', () => {
    const at = bodyRootStateAt(sim.bodies, 'maw', 0).r;
    const away = 3 * maw.soiRadiusM;
    let world = spawnInFlight(emptyWorld(), capsuleOnly(), 'neighborhood', { r: { x: at.x - away, y: at.y + 1e13 }, v: { x: 0.04 * C, y: 0 } }, 0, sim).world;
    world = { ...world, vessels: world.vessels.map((vessel) => toRails(vessel, 0)) };
    const top = warpLevels(tuning).length - 1;
    const events: SimEvent[] = [];
    for (let tick = 0; tick < 20_000 && activeVessel(world)!.bodyId !== 'maw'; tick += 1) {
      const result = tickWorld(world, tick === 0 ? [{ type: 'setWarp', index: top }] : [], sim);
      world = result.world;
      events.push(...result.events);
    }
    expect(activeVessel(world)!.bodyId).toBe('maw');
    expect(world.warpIndex).toBeLessThanOrEqual(topRailsIndex(tuning));
    expect(destroyedOf(events)).toBeUndefined();
  });
});
