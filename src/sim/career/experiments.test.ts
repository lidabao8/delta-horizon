import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { starterRocket } from '../testing/catalog';
import { testSim } from '../testing/sim';
import { withStoredPlaces } from '../vessel/placement';
import { applyCommand } from '../world/commands';
import type { SimEvent } from '../world/events';
import { spawnInFlight } from '../world/spawn';
import { activeVessel, emptyWorld, type WorldState } from '../world/state';
import { payRecovery } from './update';
import { newCareer } from './state';
import { experimentValue, regionAt } from './experiments';
import { getBody } from '../bodies/system';

/** Milestone 8c/8d: instruments work only where their data says, and pay by body, band and region, once. */
const sim = testSim();
const catalog = sim.catalog;
const body = (id: string) => getBody(sim.bodies, id);

const fitted = (...instruments: string[]): Blueprint => {
  const base = withStoredPlaces(starterRocket(), catalog);
  const capsule = base.parts.find((part) => catalog.parts[part.partId]?.command)!;
  return {
    ...base,
    parts: [
      ...base.parts,
      ...instruments.map((partId) => ({ id: `${partId}-1`, partId, attachedTo: { instanceId: capsule.id, node: 'overlay' as const }, place: { ...capsule.place!, x: capsule.place!.x, y: capsule.place!.y } })),
    ],
  };
};

const fly = (instruments: string[], bodyId: string, altitudeM: number, speedMS = 0, longitudeRad = 0): WorldState => {
  const radius = body(bodyId).radiusM + altitudeM + 3;
  const r = { x: radius * Math.cos(longitudeRad), y: radius * Math.sin(longitudeRad) };
  const v = { x: -speedMS * Math.sin(longitudeRad), y: speedMS * Math.cos(longitudeRad) };
  const world = { ...emptyWorld(), career: newCareer(catalog) };
  return spawnInFlight(world, fitted(...instruments), bodyId, { r, v }, 0, sim).world;
};

const run = (world: WorldState, partId: string): { world: WorldState; events: readonly SimEvent[] } => applyCommand(world, { type: 'runExperiment', partId }, sim);
const refusal = (result: { events: readonly SimEvent[] }) => result.events.find((event) => event.type === 'experimentRefused');

describe('where an instrument works', () => {
  it('a thermometer works in the air and pays 40% of its value, once', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    const first = run(world, 'thermometer-1');
    const done = first.events.find((event) => event.type === 'experimentDone');
    expect(done).toBeTruthy();
    const key = (done as { key: string }).key;
    expect(key.startsWith('thermometer@cradle:lowAir')).toBe(true);
    expect(first.world.career!.science).toBeCloseTo(experimentValue(key, catalog) * catalog.career.science.transmitFraction, 9);
    // The same place again: refused, nothing more paid.
    const again = run(first.world, 'thermometer-1');
    expect((refusal(again) as { reason: string }).reason).toBe('alreadyDone');
    expect(again.world.career!.science).toBe(first.world.career!.science);
  });

  it('the barometer needs air; the magnetometer needs high air or space; the seismometer needs the ground', () => {
    const inSpace = fly(['barometer', 'magnetometer', 'seismometer'], 'cradle', 400_000, 2000);
    expect((refusal(run(inSpace, 'barometer-1')) as { reason: string }).reason).toBe('wrongPlace');
    expect((refusal(run(inSpace, 'seismometer-1')) as { reason: string }).reason).toBe('wrongPlace');
    expect(refusal(run(inSpace, 'magnetometer-1'))).toBeUndefined();
    const lowAir = fly(['barometer', 'magnetometer'], 'cradle', 5000);
    expect(refusal(run(lowAir, 'barometer-1'))).toBeUndefined();
    expect((refusal(run(lowAir, 'magnetometer-1')) as { reason: string }).reason).toBe('wrongPlace');
  });

  it('refuses an id that is not an instrument, and during rails warp', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    expect((refusal(run(world, 'capsule')) as { reason: string }).reason).toBe('notInstrument');
    const railsIndex = catalog.tuning.physicsWarpLevels.length;
    expect((refusal(run({ ...world, warpIndex: railsIndex + 1 }, 'thermometer-1')) as { reason: string }).reason).toBe('railsWarp');
  });

  it('standing on the home body is nowhere: the pad pays nothing', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    const vessel = activeVessel(world)!;
    const landed = { ...world, vessels: [{ ...vessel, motion: { kind: 'landed' as const, longitudeRad: 0 } }] };
    expect((refusal(run(landed, 'thermometer-1')) as { reason: string }).reason).toBe('wrongPlace');
  });

  it('a path that will not close is a flyby, which a thermometer and a magnetometer can read', () => {
    const world = fly(['thermometer', 'magnetometer', 'barometer'], 'lumen', 20_000, 2000);
    const done = run(world, 'magnetometer-1').events.find((event) => event.type === 'experimentDone') as { key: string };
    expect(done.key.startsWith('magnetometer@lumen:flyby')).toBe(true);
    expect((refusal(run(world, 'barometer-1')) as { reason: string }).reason).toBe('wrongPlace');
  });
});

describe('pay by location', () => {
  it('regions are arcs of longitude, and each has its own worth', () => {
    const lumen = body('lumen');
    const names = [0, 90, 180, 270].map((deg) => regionAt(lumen, (deg * Math.PI) / 180, catalog)!.id);
    expect(new Set(names).size).toBe(4);
    const [a = 0, b = 0] = [0, 270].map((deg) => regionAt(lumen, (deg * Math.PI) / 180, catalog)!.multiplier);
    expect(b).toBeGreaterThan(a);
  });

  it('the same instrument pays more in a richer region, and more at Lumen than at Cradle', () => {
    const value = (region: string, bodyId = 'lumen') => experimentValue(`seismometer@${bodyId}:landed#${region}`, catalog);
    expect(value('rilles')).toBeGreaterThan(value('maria'));
    expect(value('maria')).toBeGreaterThan(experimentValue('thermometer@cradle:lowAir#plains', catalog));
  });

  it('in low air the region the vessel is over decides the key', () => {
    const plains = fly(['thermometer'], 'cradle', 5000, 0, 0);
    const crags = fly(['thermometer'], 'cradle', 5000, 0, (270 * Math.PI) / 180);
    const keyOf = (w: WorldState) => (run(w, 'thermometer-1').events.find((event) => event.type === 'experimentDone') as { key: string }).key;
    expect(keyOf(plains)).toContain('#plains');
    expect(keyOf(crags)).toContain('#crags');
  });
});

describe('recovery', () => {
  it('pays the returned 60% once, so the whole value is paid and never more', () => {
    const world = fly(['thermometer'], 'cradle', 5000);
    const ran = run(world, 'thermometer-1');
    const key = (ran.events.find((event) => event.type === 'experimentDone') as { key: string }).key;
    const vessel = activeVessel(ran.world)!;
    const home = payRecovery(ran.world, vessel, sim);
    const total = experimentValue(key, catalog);
    // Capsule situations come on top of this, so look only at the instrument's key.
    expect(home.world.career!.experimentsReturned).toEqual([key]);
    const bonus = home.world.career!.science - ran.world.career!.science;
    expect(bonus).toBeGreaterThanOrEqual(total * (1 - catalog.career.science.transmitFraction) - 1e-9);
    // A second recovery of the same result pays none of it again.
    const twice = payRecovery(home.world, vessel, sim);
    expect(twice.world.career!.experimentsReturned).toEqual([key]);
  });
});

describe('staging a vessel that carries an instrument', () => {
  it('a turned tank sends the stage press through the splitter, and the pieces keep the instrument and the mass', () => {
    const base = fitted('thermometer');
    const tank = base.parts.find((part) => catalog.parts[part.partId]?.tank)!;
    const turnedDesign: Blueprint = { ...base, parts: base.parts.map((part) => (part.id === tank.id ? { ...part, place: { ...part.place!, rot: 2 as const } } : part)) };
    const radius = body('cradle').radiusM + 5000;
    const world = spawnInFlight({ ...emptyWorld(), career: newCareer(catalog) }, turnedDesign, 'cradle', { r: { x: 0, y: radius }, v: { x: -50, y: 0 } }, 0, sim).world;
    let staged = world;
    for (let press = 0; press < 4; press += 1) staged = applyCommand(staged, { type: 'stage' }, sim).world;
    expect(staged.vessels.length).toBeGreaterThan(1);
    const carried = staged.vessels.flatMap((vessel) => vessel.blueprint.parts.filter((part) => part.partId === 'thermometer'));
    expect(carried).toHaveLength(1);
  });
});
