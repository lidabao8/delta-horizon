import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { magSailDragN, ramjetThrustN, STANDARD_G_MS2 } from '../math/interstellar';
import { gammaOf } from '../math/relativity';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { vesselAssembly } from '../vessel/merged';
import { massProps } from '../vessel/massProps';
import { advanceVessel, thrusting } from './advanceVessel';
import { burnWarpOnly } from './burnWarp';
import { beamsOn, markLitSails } from './laserLight';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState, type WorldState } from './state';

/** Milestone I steps I3 and I4: the ramjet, the magnetic sail and laser light in the flight step. */
const sim = testSim();
const tuning = sim.catalog.tuning;
const medium = tuning.interstellar!;
const C = SPEED_OF_LIGHT_MS;
const DEEP = { x: 1.5e15, y: 4e15 };

function ship(stack: { id: string; partId: string }[], bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }, on: string[] = []): WorldState {
  const world = spawnInFlight(emptyWorld(), blueprintFromStack('Ship', stack), bodyId, { r, v }, Math.atan2(v.y, v.x), sim).world;
  const vessel = world.vessels[0]!;
  const machines = Object.fromEntries(on.map((id) => [id, true as const]));
  return { ...world, vessels: [on.length > 0 ? { ...vessel, machines } : vessel] };
}

const speedOf = (vessel: VesselState | null): number => (vessel?.motion.kind === 'physics' ? Math.hypot(vessel.motion.v.x, vessel.motion.v.y) : NaN);
const massOf = (vessel: VesselState): number => massProps(vesselAssembly(vessel, sim.catalog), vessel.propellant).massKg;
const RAMJET = [{ id: 'core', partId: 'probe-core' }, { id: 'ramjet', partId: 'bussard-ramjet' }];
const MAGSAIL = [{ id: 'core', partId: 'probe-core' }, { id: 'coil', partId: 'magnetic-sail-coil' }];

describe('the Bussard ramjet', () => {
  it('pushes along the nose between the stars, as the formula gives (the push felt on board, du = a·dt)', () => {
    const speedMS = 0.05 * C;
    const world = ship(RAMJET, 'neighborhood', DEEP, { x: speedMS, y: 0 }, ['ramjet']);
    const vessel = world.vessels[0]!;
    const area = Math.PI * sim.catalog.parts['bussard-ramjet']!.ramjet!.scoopRadiusM ** 2;
    const expected = ramjetThrustN(speedMS, area, medium.mediumDensityKgM3, medium.ramjetFusionShare, medium.ramjetPushShare) / massOf(vessel);
    const moved = advanceVessel(vessel, 0, 1, sim).vessel;
    // Along the motion dv = du/γ³.
    expect((speedOf(moved) - speedMS) * gammaOf(speedMS) ** 3 / expected).toBeCloseTo(1, 5);
    expect(expected).toBeGreaterThan(1);
  });

  it('does nothing below 3% of c, switched off, or inside a star’s system', () => {
    const slow = ship(RAMJET, 'neighborhood', DEEP, { x: 0.02 * C, y: 0 }, ['ramjet']).vessels[0]!;
    expect(speedOf(advanceVessel(slow, 0, 1, sim).vessel)).toBe(0.02 * C);
    const off = ship(RAMJET, 'neighborhood', DEEP, { x: 0.05 * C, y: 0 }).vessels[0]!;
    expect(speedOf(advanceVessel(off, 0, 1, sim).vessel)).toBe(0.05 * C);
    const halcyon = getBody(sim.bodies, 'halcyon');
    const r = { x: 1e12, y: 0 };
    const inside = ship(RAMJET, 'halcyon', r, { x: 0, y: 0.05 * C }, ['ramjet']).vessels[0]!;
    const bare = ship(RAMJET, 'halcyon', r, { x: 0, y: 0.05 * C }).vessels[0]!;
    expect(advanceVessel(inside, 0, 10, sim).vessel!.motion).toEqual(advanceVessel(bare, 0, 10, sim).vessel!.motion);
    expect(halcyon.isSpace).toBe(false);
  });

  it('counts as thrusting, and may be burn-warped with no engine lit, only between the stars', () => {
    const deep = ship(RAMJET, 'neighborhood', DEEP, { x: 0.05 * C, y: 0 }, ['ramjet']).vessels[0]!;
    expect(thrusting(deep, sim)).toBe(true);
    expect(burnWarpOnly(deep, sim)).toBe(true);
    const inside = ship(RAMJET, 'halcyon', { x: 1e12, y: 0 }, { x: 0, y: 1e5 }, ['ramjet']).vessels[0]!;
    expect(thrusting(inside, sim)).toBe(false);
    expect(burnWarpOnly(inside, sim)).toBe(false);
  });
});

describe('the magnetic sail', () => {
  it('brakes against the motion, at most 2 g', () => {
    const speedMS = 0.5 * C;
    const vessel = ship(MAGSAIL, 'neighborhood', DEEP, { x: speedMS, y: 0 }, ['coil']).vessels[0]!;
    const moved = advanceVessel(vessel, 0, 1, sim).vessel;
    expect((speedMS - speedOf(moved)) * gammaOf(speedMS) ** 3).toBeCloseTo(medium.magSailMaxBrakeG * STANDARD_G_MS2, 3);
  });

  it('brakes less than the cap where the gas is too thin for it', () => {
    const speedMS = 0.04 * C;
    const vessel = ship(MAGSAIL, 'neighborhood', DEEP, { x: speedMS, y: 0 }, ['coil']).vessels[0]!;
    const area = Math.PI * sim.catalog.parts['magnetic-sail-coil']!.magSail!.fieldRadiusM ** 2;
    const massKg = massOf(vessel);
    const dragN = magSailDragN(speedMS, area, medium.mediumDensityKgM3, massKg, medium.magSailMaxBrakeG * STANDARD_G_MS2);
    const moved = advanceVessel(vessel, 0, 1, sim).vessel;
    expect((speedMS - speedOf(moved)) * gammaOf(speedMS) ** 3).toBeCloseTo(dragN / massKg, 4);
  });
});

describe('laser light on a light sail', () => {
  const SAIL = [{ id: 'core', partId: 'interstellar-probe-core' }, { id: 'sail', partId: 'light-sail' }];
  const ARRAY = [{ id: 'core', partId: 'probe-core' }, { id: 'array', partId: 'laser-array-1' }];

  function pair(arrayOn: boolean): WorldState {
    const sail = ship(SAIL, 'neighborhood', DEEP, { x: 0, y: 0 }).vessels[0]!;
    const array = ship(ARRAY, 'neighborhood', { x: DEEP.x - 1e9, y: DEEP.y }, { x: 0, y: 0 }, arrayOn ? ['array'] : []).vessels[0]!;
    return { ...emptyWorld(), vessels: [sail, { ...array, id: 'array-ship' }], activeVesselId: sail.id };
  }

  it('lights only the sail, and only while an array is on', () => {
    const on = markLitSails(pair(true), sim);
    expect(on.vessels[0]!.laserLit).toBe(true);
    expect(on.vessels[1]!.laserLit).toBeUndefined();
    expect(markLitSails(pair(false), sim).vessels[0]!.laserLit).toBeUndefined();
    // Switched off again: the mark goes.
    const off = markLitSails({ ...on, vessels: [on.vessels[0]!, { ...on.vessels[1]!, machines: undefined }] as VesselState[] }, sim);
    expect(off.vessels[0]!.laserLit).toBeUndefined();
  });

  it('pushes the sail away from the array at 2P/c inside its range', () => {
    const world = markLitSails(pair(true), sim);
    const sail = world.vessels[0]!;
    const beams = beamsOn(sail, world, 0, sim);
    expect(beams).toHaveLength(1);
    const moved = advanceVessel(sail, 0, 1, sim, null, undefined, beams).vessel!;
    const expected = (2 * sim.catalog.parts['laser-array-1']!.laserArray!.powerW) / C / massOf(sail);
    expect(moved.motion.kind === 'physics' && moved.motion.v.x).toBeCloseTo(expected, 6);
    expect(thrusting(sail, sim)).toBe(true);
    expect(burnWarpOnly(sail, sim)).toBe(true);
  });
});
