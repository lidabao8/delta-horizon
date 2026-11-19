import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { withPlaces } from '../testing/placed';
import { assemble, fullPropellant, partUp } from './assemble';
import { dragProfile } from './drag';
import { canFire, feedPlan, fireableEngines } from './feed';
import { contactShape, massProps } from './massProps';
import { overlapIssues } from './overlap';

/**
 * Parts turned a quarter on the table (Milestone SFS, F2 to F4), checked with
 * figures worked by hand: a tank lying on its side hung from a capsule, and an
 * engine lying beside the tank.
 */
const catalog = testCatalog();
const capsule = catalog.parts['capsule']!;
const engineDef = catalog.parts['engine-a']!;
const TANK = { diameterM: 1, lengthM: 2 };

/** Capsule on top, a 1 m × 2 m tank hung below it, and (when given) an engine hung on the tank's left at the height `alongM` below its top. */
function rocket(engineRot: 0 | 3 | null): Blueprint {
  const parts: Blueprint['parts'] = [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'tank', partId: 'tank', params: TANK, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
  ];
  if (engineRot !== null) parts.push({ id: 'side-engine', partId: 'engine-a', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } });
  return { formatVersion: 4, name: 'Turned', parts };
}

describe('a tank lying on its side', () => {
  // Hung from the capsule's right, 0.7 m out; its length runs across the axis.
  const lying: Blueprint = withPlaces(
    { formatVersion: 4, name: 'Lying', parts: [{ id: 'capsule', partId: 'capsule', attachedTo: null }, { id: 'tank', partId: 'tank', params: TANK, attachedTo: { instanceId: 'capsule', node: 'right', alongM: capsule.heightM / 2 } }] },
    { tank: { x: capsule.diameterM / 2 + TANK.lengthM / 2, y: 0, rot: 1 } },
  );
  const assembly = assemble(lying, catalog);
  const tank = assembly.allParts.find((part) => part.instanceId === 'tank')!;

  it('reaches its diameter along the axis and its length across it', () => {
    expect(tank.turns).toBe(1);
    expect(tank.column).toBe(1);
    expect(tank.acrossM).toBeCloseTo(-(capsule.diameterM / 2 + TANK.lengthM / 2), 12);
    expect(tank.centreM).toBeCloseTo(capsule.heightM / 2, 12);
    expect(tank.bottomM).toBeCloseTo(capsule.heightM / 2 - TANK.diameterM / 2, 12);
    expect(assembly.lowestM).toBe(0);
  });

  it('has the mass, centre of mass and inertia of its places', () => {
    const props = massProps(assembly, fullPropellant(assembly));
    const tankKg = tank.dryMassKg + tank.propellantCapacityKg;
    const massKg = capsule.dryMassKg + tankKg;
    expect(props.massKg).toBeCloseTo(massKg, 9);
    const capsuleCentre = capsule.heightM / 2;
    expect(props.comM).toBeCloseTo((capsule.dryMassKg * capsuleCentre + tankKg * tank.centreM) / massKg, 9);
    expect(props.comAcrossM).toBeCloseTo((tankKg * tank.acrossM) / massKg, 9);
    // A solid cylinder's inertia about its transverse axis is m(3r² + h²)/12 whichever way it lies.
    const own = (m: number, d: number, h: number) => (m * (3 * (d / 2) ** 2 + h ** 2)) / 12;
    const expected =
      own(capsule.dryMassKg, capsule.diameterM, capsule.heightM) + capsule.dryMassKg * ((capsuleCentre - props.comM) ** 2 + props.comAcrossM ** 2) +
      own(tankKg, TANK.diameterM, TANK.lengthM) + tankKg * ((tank.centreM - props.comM) ** 2 + (tank.acrossM - props.comAcrossM) ** 2);
    expect(props.inertiaKgM2).toBeCloseTo(expected, 8);
  });

  it('is one contact rectangle: its diameter tall and its length wide', () => {
    const props = massProps(assembly, fullPropellant(assembly));
    const rect = contactShape(assembly, props, false)[1]!;
    expect(rect.alongMinM + props.comM).toBeCloseTo(tank.bottomM, 12);
    expect(rect.alongMaxM - rect.alongMinM).toBeCloseTo(TANK.diameterM, 12);
    expect(rect.acrossMaxM - rect.acrossMinM).toBeCloseTo(TANK.lengthM, 12);
    expect(rect.bottomPartId).toBe('tank');
  });

  it('shows its whole silhouette to air along the axis and its round end to air across it', () => {
    const profile = dragProfile(assembly);
    expect(profile.lyingAreaM2).toBeCloseTo(TANK.diameterM * TANK.lengthM, 12);
    expect(profile.sideAreaM2).toBeCloseTo(capsule.diameterM * capsule.heightM + (Math.PI / 4) * TANK.diameterM ** 2, 12);
    // Nothing else of the tank counts end-on.
    expect(profile.noseFirstM2).toBeCloseTo(dragProfile(assemble({ ...lying, parts: lying.parts.slice(0, 1).map((part) => ({ ...part })) }, catalog)).noseFirstM2, 12);
  });

  it('overlaps a part placed on top of it, and not one that only touches', () => {
    expect(overlapIssues(assembly)).toEqual([]);
    const overlapping = withPlaces(lying, { tank: { x: 0.3, y: 0.1, rot: 1 } });
    expect(overlapIssues(assemble(overlapping, catalog))).toEqual(['"capsule" and "tank" overlap']);
  });

  it('refuses a mixed blueprint instead of flattening its turns', () => {
    const mixed = { ...lying, parts: [...lying.parts, { id: 'extra', partId: 'tank', params: TANK, attachedTo: { instanceId: 'tank', node: 'bottom' as const } }] };
    expect(() => assemble(mixed, catalog)).toThrow(/places on some parts/);
  });
});

describe('an engine lying on its side', () => {
  const engineR = engineDef.heightM / 2;
  const blueprint = withPlaces(rocket(3), { 'side-engine': { x: -(TANK.diameterM / 2 + engineR), rot: 3 } }, { 'side-engine': 0 });
  const assembly = assemble(blueprint, catalog);
  const engine = assembly.allParts.find((part) => part.instanceId === 'side-engine')!;

  it('pushes the way its top points: top toward the tank on its right, so the vessel goes right', () => {
    expect(partUp(engine)).toEqual({ along: 0, across: -1 });
    expect(engine.acrossM).toBeCloseTo(TANK.diameterM / 2 + engineR, 12);
  });

  it('fires, and draws on the tank it is hung from', () => {
    expect(canFire(assembly, engine)).toBe(true);
    expect(fireableEngines(assembly).map((entry) => entry.part.instanceId)).toContain('side-engine');
    const plan = feedPlan(assembly, fullPropellant(assembly));
    expect(plan.engines.find((entry) => entry.part === engine)!.pool).not.toBeNull();
  });

  it('cannot fire into a part beside its nozzle', () => {
    // Pushed against the tank with its nozzle face turned into it: rot 1 puts the nozzle on the tank's side.
    const blocked = assemble(withPlaces(rocket(3), { 'side-engine': { x: -(TANK.diameterM / 2 + engineR), rot: 1 } }, { 'side-engine': 0 }), catalog);
    expect(canFire(blocked, blocked.allParts.find((part) => part.instanceId === 'side-engine')!)).toBe(false);
  });
});
