import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { assemble, fullPropellant, fuelOf } from './assemble';
import { blueprintFromStack } from './blueprint';
import { feedPlan, fireableEngines } from './feed';
import { pumpBlocker } from './pump';
import { tankParts } from '../power/summary';
import { staged, vesselStats } from './deltaV';

const catalog = testCatalog();

/** A fusion ship with a chemical lander stage on top: both fuel families in one feed walk. */
const ship = (engineFuel?: 'helium3') =>
  assemble(
    blueprintFromStack('Torch ship', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'chem', partId: 'tank', params: { diameterM: 2, lengthM: 2 } },
      { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 4 } },
      { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4, fuel: 'helium3' } },
      { id: 'cryo', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
      { id: 'drive', partId: 'fusion-drive', ...(engineFuel ? { params: { fuel: engineFuel } } : {}) },
    ]),
    catalog,
  );

const part = (assembly: ReturnType<typeof ship>, id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;

describe('fusion fuel (Milestone F)', () => {
  it('sizes fusion tanks by their own fuel, spheres by πd³/6', () => {
    const assembly = ship();
    const sphere = part(assembly, 'sphere');
    expect(sphere.heightM).toBe(4);
    expect(sphere.propellantCapacityKg).toBeCloseTo(((Math.PI * 64) / 6) * 160, 6);
    expect(sphere.dryMassKg).toBeCloseTo(((Math.PI * 64) / 6) * 160 * 0.07, 6);
    const d = part(assembly, 'cryo');
    const he3 = part(assembly, 'he3');
    // Same size, same dry mass; helium-3 is lighter per litre.
    expect(he3.dryMassKg).toBeCloseTo(d.dryMassKg, 9);
    expect(he3.propellantCapacityKg / d.propellantCapacityKg).toBeCloseTo(60 / 160, 9);
    expect(fuelOf(d)).toBe('deuterium');
    expect(fuelOf(he3)).toBe('helium3');
    expect(fuelOf(part(assembly, 'chem'))).toBe('propellant');
  });

  it('a fusion engine reaches only tanks of its fuel, never chemical ones', () => {
    const onD = fireableEngines(ship()).find((engine) => engine.part.instanceId === 'drive')!;
    expect(onD.reach.map((tank) => tank.instanceId).sort()).toEqual(['cryo', 'sphere']);
    const onHe3 = fireableEngines(ship('helium3')).find((engine) => engine.part.instanceId === 'drive')!;
    expect(onHe3.reach.map((tank) => tank.instanceId)).toEqual(['he3']);
    // On helium-3 it uses the helium-3 figures.
    expect(onHe3.part.def.engine!.ispVacS).toBe(50000);
    expect(onD.part.def.engine!.ispVacS).toBe(20000);
  });

  it('does not pump between fuels, and fuel cells never draw on fusion tanks', () => {
    const assembly = ship();
    expect(pumpBlocker(assembly, 'cryo', 'sphere')).toBeNull();
    expect(pumpBlocker(assembly, 'cryo', 'he3')).toBe('otherFuel');
    expect(pumpBlocker(assembly, 'chem', 'sphere')).toBe('otherFuel');
    expect(tankParts(assembly).map((tank) => tank.instanceId)).toEqual(['chem']);
  });

  it('drains only its own fuel when burning', () => {
    const assembly = ship();
    const plan = feedPlan(assembly, fullPropellant(assembly));
    const pool = plan.pools[plan.engines[0]!.pool!]!;
    expect(pool.tanks.every((tank) => tank.fuel === 'deuterium')).toBe(true);
    const blueprint = staged(
      blueprintFromStack('S', [
        { id: 'capsule', partId: 'capsule' },
        { id: 'cryo', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 4 } },
        { id: 'chem', partId: 'tank', params: { diameterM: 2, lengthM: 2 } },
        { id: 'drive', partId: 'fusion-drive' },
      ]),
      catalog,
    );
    const stage = vesselStats(blueprint, catalog, { gravityMS2: 9.80665 }).stages[0]!;
    const cryo = assemble(blueprint, catalog).allParts.find((candidate) => candidate.instanceId === 'cryo')!;
    // The Δv readout burns the deuterium only; the chemical tank rides along as dead mass.
    expect(stage.propellantKg).toBeCloseTo(cryo.propellantCapacityKg, 6);
    expect(stage.vacuum.deltaVMS).toBeCloseTo(20000 * 9.80665 * Math.log(stage.startMassKg / stage.endMassKg), 3);
  });

  it('an inflatable sphere holds nothing packed and its full volume inflated, at the same mass', () => {
    const packed = assemble(blueprintFromStack('P', [{ id: 'bag', partId: 'inflatable-tank', params: { inflatedDiameterM: 10 } }, { id: 'drive', partId: 'fusion-drive' }]), catalog);
    const inflated = assemble(blueprintFromStack('I', [{ id: 'bag', partId: 'inflatable-tank', params: { inflatedDiameterM: 10, inflated: true } }, { id: 'drive', partId: 'fusion-drive' }]), catalog);
    const a = part(packed, 'bag');
    const b = part(inflated, 'bag');
    expect(a.propellantCapacityKg).toBe(0);
    expect(a.diameterM).toBe(1.25);
    expect(b.diameterM).toBe(10);
    expect(b.propellantCapacityKg).toBeCloseTo(((Math.PI * 1000) / 6) * 160, 6);
    expect(a.dryMassKg).toBe(b.dryMassKg);
    expect(b.def.maxQPa).toBe(300);
  });
});
