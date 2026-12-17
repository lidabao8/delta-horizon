import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getBody } from '../bodies/system';
import { testSim } from '../testing/sim';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import { antimatterMadeKg } from '../world/antimatterRecords';
import { emptyRecords, firstsReached, withAntimatterMade, withStarArrival } from '../world/records';
import { toRails } from '../world/rails';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { deserializeSave, SAVE_FORMAT_VERSION, serializeSave } from './game';

/**
 * Save format 29 (Milestone A): a vessel's `machines` (rings, power plants and antimatter reactors switched on) and the antimatter
 * records. Both optional; absent means everything off and nothing made. The migration from 28 changes nothing.
 */
const sim = testSim();
const catalog = sim.catalog;
const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}`, import.meta.url);
const V28 = 'save-v28-fusion-coast.json';

/** A fusion torch ship coasting on rails between the stars, its clock behind, as a format 28 save held it. */
function coastingTorch(): WorldState {
  const blueprint = staged(
    blueprintFromStack('Torch', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'engine', partId: 'fusion-torch' },
    ]),
    catalog,
  );
  const spawned = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: { x: 1.1e15, y: 8.3e14 }, v: { x: 9.1e7, y: 2.2e7 } }, 0.4, sim).world;
  return { ...spawned, timeS: 2.7e7, vessels: spawned.vessels.map((vessel) => ({ ...toRails(vessel, 2.7e7), clockLagS: 1_234_567.25, propellant: { tank: 1_500 } })) };
}

/** A production station in orbit round Cradle: traps part full, a ring I and a power plant switched on. */
function station(): WorldState {
  const cradle = getBody(sim.bodies, 'cradle');
  const radiusM = cradle.radiusM + 300_000;
  const blueprint = blueprintFromStack('Station', [
    { id: 'core', partId: 'probe-core' },
    { id: 'pack', partId: 'battery-pack' },
    { id: 'trap', partId: 'penning-trap-2' },
    { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
    { id: 'plant', partId: 'fusion-power-plant' },
    { id: 'ring', partId: 'accelerator-ring-1' },
  ]);
  const spawned = spawnInFlight(emptyWorld(), blueprint, 'cradle', { r: { x: 0, y: radiusM }, v: { x: -Math.sqrt(cradle.mu / radiusM), y: 0 } }, 0, sim).world;
  return { ...spawned, timeS: 98_765.5, vessels: spawned.vessels.map((vessel) => ({ ...vessel, propellant: { ...vessel.propellant, trap: 3.25e-9 }, machines: { plant: true as const, ring: true as const } })) };
}

describe('save format 29', () => {
  it('is the current format', () => {
    expect(SAVE_FORMAT_VERSION).toBeGreaterThanOrEqual(29);
  });

  it('loads a version 28 save (a fusion ship coasting between the stars) with nothing switched on, and writes it back unchanged', () => {
    if (!existsSync(fixtureUrl(V28))) {
      // Made once from this code, before format 29 added anything a format 28 save could not hold.
      const file = JSON.parse(JSON.stringify(serializeSave({ world: coastingTorch(), revertToLaunch: null, revertToBuilder: null, records: { ...emptyRecords(), fastestTripS: { titanus: 4.5e6 } } }, catalog)));
      writeFileSync(fixtureUrl(V28), `${JSON.stringify({ ...file, formatVersion: 28 }, null, 2)}\n`);
    }
    const raw = JSON.parse(readFileSync(fixtureUrl(V28), 'utf8')) as { formatVersion: number; world: unknown; records: unknown };
    expect(raw.formatVersion).toBe(28);
    const loaded = deserializeSave(raw, catalog, 'v28');
    expect(loaded.world.vessels[0]!.machines).toBeUndefined();
    expect(loaded.records?.antimatterMadeKg).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(serializeSave(loaded, catalog)));
    expect(saved.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(saved.world).toEqual(raw.world);
    expect(saved.records).toEqual(raw.records);
  });

  it('round-trips a production station (traps part full, a ring and a plant on) and the antimatter records exactly', () => {
    const world = station();
    let records = withAntimatterMade(emptyRecords(), 2.5e-9, 77_000.5);
    records = withStarArrival(records, { fromStarId: null, toStarId: 'cinder', homeStarId: 'halcyon', homeS: 4.4e7, shipS: 4.1e7, infinitePropellant: false });
    const again = deserializeSave(JSON.parse(JSON.stringify(serializeSave({ world, revertToLaunch: null, revertToBuilder: null, records }, catalog))), catalog, 'again');
    expect(again.world).toEqual(world);
    expect(again.world.vessels[0]!.machines).toEqual({ plant: true, ring: true });
    expect(again.records).toEqual(records);
  });

  it('refuses a machine switched off by name (only on is stored)', () => {
    const file = JSON.parse(JSON.stringify(serializeSave({ world: station(), revertToLaunch: null, revertToBuilder: null }, catalog)));
    file.world.vessels[0].machines = { ring: false };
    expect(() => deserializeSave(file, catalog, 'bad')).toThrow();
  });
});

describe('antimatter records (Milestone A)', () => {
  it('counts what the traps of a vessel running a ring gained, and marks the first nanogram, gram and tonne', () => {
    const before = station();
    const vessel = before.vessels[0]!;
    const after = { ...before, timeS: before.timeS + 86_400, vessels: [{ ...vessel, propellant: { ...vessel.propellant, trap: 4.25e-9 } }] };
    expect(antimatterMadeKg(before, after, sim)).toBeCloseTo(1e-9, 20);
    // Not a vessel with no ring on, and not a vessel new in the later world.
    const off = { ...after, vessels: [{ ...after.vessels[0]!, machines: { plant: true as const } }] };
    expect(antimatterMadeKg({ ...before, vessels: [{ ...vessel, machines: { plant: true as const } }] }, off, sim)).toBe(0);
    expect(antimatterMadeKg(emptyWorld(), after, sim)).toBe(0);

    let records = withAntimatterMade(emptyRecords(), 4e-13, 10);
    expect(records.firstAntimatterS).toEqual({});
    records = withAntimatterMade(records, 7e-13, 20);
    expect(records.firstAntimatterS).toEqual({ ng: 20 });
    records = withAntimatterMade(records, 1500, 30);
    expect(records.firstAntimatterS).toEqual({ ng: 20, g: 30, t: 30 });
    expect(withAntimatterMade(records, 0, 40)).toBe(records);
    const lines = firstsReached(emptyRecords(), records, (timeS) => `day ${timeS}`, (id) => id, (s) => `${s} s`);
    expect(lines).toEqual(['First nanogram of antimatter: day 20', 'First gram of antimatter: day 30', 'First ton of antimatter: day 30']);
  });

  it('keeps the first arrival in another star’s system with real propellant only', () => {
    const base = { fromStarId: 'halcyon', toStarId: 'cinder', homeStarId: 'halcyon', homeS: 4.4e7, shipS: 4.1e7, infinitePropellant: false };
    expect(withStarArrival(emptyRecords(), { ...base, infinitePropellant: true }).firstStarTrip).toBeUndefined();
    expect(withStarArrival(emptyRecords(), { ...base, toStarId: 'halcyon' }).firstStarTrip).toBeUndefined();
    expect(withStarArrival(emptyRecords(), { ...base, fromStarId: 'cinder' }).firstStarTrip).toBeUndefined();
    const first = withStarArrival(emptyRecords(), base);
    expect(first.firstStarTrip).toEqual({ starId: 'cinder', shipS: 4.1e7, homeS: 4.4e7 });
    expect(withStarArrival(first, { ...base, homeS: 1e7, shipS: 9e6 })).toBe(first);
  });
});
