import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { catchUpDust } from './dust';
import { beamsOn, markLitSails } from './laserLight';
import { toRails } from './rails';
import { railsStateAt } from './rails';
import { spawnInFlight } from './spawn';
import { emptyWorld, type VesselState, type WorldState } from './state';
import { tickWorld } from './warp';
import { findScenario } from './scenarios';
import { starterRocket } from '../testing/catalog';

// 2026-12-19 (interstellar plan check): planets block laser beams; a light sail on rails that is not flown is pushed by the arrays
// across warp; dust takes a part off a vessel that is not flown at the end of the tick instead of waiting until it is next flown.
const sim = testSim();
const tuning = sim.catalog.tuning;
const medium = tuning.interstellar!;
const C = SPEED_OF_LIGHT_MS;
const DEEP = { x: 1.5e15, y: 4e15 };
const SAIL = [{ id: 'core', partId: 'interstellar-probe-core' }, { id: 'sail', partId: 'light-sail' }];
const ARRAY = [{ id: 'core', partId: 'probe-core' }, { id: 'array', partId: 'laser-array-1' }];

function ship(stack: { id: string; partId: string }[], bodyId: string, r: { x: number; y: number }, v: { x: number; y: number }, id: string, on: string[] = [], angleRad = 0): VesselState {
  const vessel = spawnInFlight(emptyWorld(), blueprintFromStack('Ship', stack), bodyId, { r, v }, angleRad, sim).world.vessels[0]!;
  const machines = Object.fromEntries(on.map((part) => [part, true as const]));
  return { ...vessel, id, name: id, ...(on.length > 0 ? { machines } : {}) };
}

describe('line of sight for laser beams', () => {
  const cradle = getBody(sim.bodies, 'cradle');
  const r = cradle.radiusM + 2_000_000;
  const at = (angle: number) => ({ x: r * Math.cos(angle), y: r * Math.sin(angle) });

  it('a planet between the array and the sail blocks the beam; a clear line lets it through', () => {
    const array = ship(ARRAY, 'cradle', at(0), { x: 0, y: 0 }, 'array', ['array']);
    const behind = ship(SAIL, 'cradle', at(Math.PI), { x: 0, y: 0 }, 'sail');
    const beside = ship(SAIL, 'cradle', at(Math.PI / 3), { x: 0, y: 0 }, 'sail');
    const world = (sail: VesselState): WorldState => ({ ...emptyWorld(), vessels: [sail, array], activeVesselId: sail.id });
    expect(beamsOn(behind, world(behind), 0, sim)).toEqual([]);
    expect(markLitSails(world(behind), sim).vessels[0]!.laserLit).toBeUndefined();
    expect(beamsOn(beside, world(beside), 0, sim)).toHaveLength(1);
    expect(markLitSails(world(beside), sim).vessels[0]!.laserLit).toBe(true);
  });
});

describe('a light sail on rails that is not flown', () => {
  /** The "Sail probe and laser array" scenario with the station flown and the probe left on rails. */
  function stationFlown(arrayOn: boolean): WorldState {
    const world = findScenario('drive-sail-probe').build(sim, starterRocket());
    const station = world.vessels[0]!;
    const probe = world.vessels[1]!;
    const { array: _array, ...othersOn } = station.machines ?? {};
    const lit = arrayOn ? station : { ...station, machines: othersOn };
    return { ...world, vessels: [lit, toRails(probe, world.timeS)], activeVesselId: station.id };
  }
  const probeAt = (world: WorldState) => railsStateAt(world.vessels.find((vessel) => vessel.id !== world.activeVesselId && !vessel.isDebris)!, world.timeS, sim);
  const fly = (world: WorldState, ticks: number): WorldState => {
    let current = tickWorld(world, [{ type: 'setWarp', index: tuning.physicsWarpLevels.length + 1 }], sim).world;
    for (let tick = 0; tick < ticks; tick += 1) current = tickWorld(current, [], sim).world;
    return current;
  };

  it('is pushed away from the array across rails warp, staying on rails', () => {
    const start = stationFlown(true);
    const unpushed = start.vessels[1]!;
    const end = fly(start, 30);
    expect(end.timeS).toBeGreaterThan(400);
    const probe = end.vessels.find((vessel) => vessel.id === unpushed.id)!;
    expect(probe.motion.kind).toBe('rails');
    expect(probe.laserLit).toBe(true);
    // At about 0.8 m/s², some 0.4·t² away from where it would have coasted (gravity bends both paths alike over a few minutes).
    const pushed = probeAt(end).r;
    const coasted = railsStateAt(unpushed, end.timeS, sim).r;
    const awayM = Math.hypot(pushed.x - coasted.x, pushed.y - coasted.y);
    expect(awayM).toBeGreaterThan(0.2 * end.timeS * end.timeS);
    expect(awayM).toBeLessThan(0.6 * end.timeS * end.timeS);
  });

  it('with the array off, coasts exactly as before', () => {
    const start = stationFlown(false);
    const end = fly(start, 10);
    expect(end.vessels.find((vessel) => vessel.id === start.vessels[1]!.id)!.motion).toEqual(start.vessels[1]!.motion);
  });
});

describe('dust on a vessel on rails that is not flown', () => {
  const BARE = [{ id: 'core', partId: 'probe-core' }, { id: 'tank', partId: 'tank' }];
  const worn = (vessel: VesselState, partId: string): VesselState => ({ ...vessel, dust: { usedKg: {}, doseJM2: { [partId]: medium.frontPartLimitJPerM2 * 0.999999 }, pathM: 0 } });

  function across(vessel: VesselState, dtS: number) {
    const flown = ship(ARRAY, 'neighborhood', { x: DEEP.x, y: DEEP.y + 1e12 }, { x: 0, y: 0 }, 'flown');
    const before: WorldState = { ...emptyWorld(), vessels: [flown, toRails(vessel, 0)], activeVesselId: 'flown' };
    const after: WorldState = { ...before, timeS: dtS };
    return catchUpDust(before, after, sim);
  }

  it('loses its root part (the vessel) when the front part is the root', () => {
    const vessel = worn(ship(BARE, 'neighborhood', DEEP, { x: 0.2 * C, y: 0 }, 'probe'), 'core');
    const result = across(vessel, 1000);
    expect(result.world.vessels.map((candidate) => candidate.id)).toEqual(['flown']);
    expect(result.events).toContainEqual(expect.objectContaining({ type: 'destroyed', vesselId: 'probe', cause: 'dust' }));
    expect(result.stopFlown).toBe(false);
  });

  it('loses a front part that is not the root, which goes off as a piece of its own; the rest flies on', () => {
    // Flying tail first: the tank meets the dust.
    const vessel = worn(ship(BARE, 'neighborhood', DEEP, { x: 0.2 * C, y: 0 }, 'probe', [], Math.PI), 'tank');
    const result = across(vessel, 1000);
    expect(result.events).toContainEqual(expect.objectContaining({ type: 'partLost', vesselId: 'probe', partId: 'tank', cause: 'dust' }));
    const kept = result.world.vessels.find((candidate) => candidate.id === 'probe')!;
    expect(kept.blueprint.parts.map((part) => part.id)).toEqual(['core']);
    expect(kept.motion.kind).toBe('rails');
    expect(result.world.vessels).toHaveLength(3);
  });
});
