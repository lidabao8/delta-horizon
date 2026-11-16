import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { assemble, fullPropellant } from './assemble';
import { blueprintFromStack } from './blueprint';
import { massProps } from './massProps';
import { pump, pumpBlocker, pumpableTanks } from './pump';

const catalog = testCatalog();

/** A lander with two tanks, on a stage with its own tank below a decoupler. */
const lander = () =>
  assemble(
    blueprintFromStack('Lander', [
      { id: 'capsule', partId: 'capsule' },
      { id: 'upper', partId: 'tank', params: { diameterM: 1.25, lengthM: 1 } },
      { id: 'lower', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'engine', partId: 'engine-l' },
      { id: 'decoupler', partId: 'decoupler' },
      { id: 'stage-tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'stage-engine', partId: 'engine-a' },
    ]),
    catalog,
  );

describe('pumping propellant', () => {
  it('connects tanks not separated by a decoupler', () => {
    const assembly = lander();
    expect(pumpableTanks(assembly, 'lower').map((tank) => tank.instanceId).sort()).toEqual(['lower', 'upper']);
    expect(pumpBlocker(assembly, 'lower', 'upper')).toBeNull();
    expect(pumpBlocker(assembly, 'lower', 'stage-tank')).toBe('walled');
    expect(pumpBlocker(assembly, 'stage-tank', 'upper')).toBe('walled');
    expect(pumpBlocker(assembly, 'lower', 'lower')).toBe('sameTank');
    expect(pumpBlocker(assembly, 'lower', 'engine')).toBe('notATank');
  });

  it('moves the amount asked, conserving mass', () => {
    const assembly = lander();
    const full = fullPropellant(assembly);
    const start: Record<string, number> = { ...full, upper: 0 };
    const { propellant, movedKg } = pump(assembly, start, 'lower', 'upper', 1000);
    expect(movedKg).toBe(1000);
    expect(propellant['upper']).toBe(1000);
    expect(propellant['lower']).toBe(start['lower']! - 1000);
    const total = (p: Record<string, number>) => Object.values(p).reduce((a, b) => a + b, 0);
    expect(Math.abs(total(propellant) - total(start))).toBeLessThan(1e-9);
    expect(massProps(assembly, propellant).massKg).toBeCloseTo(massProps(assembly, start).massKg, 9);
  });

  it('moves no more than the source holds, nor more than the destination has room for', () => {
    const assembly = lander();
    const full = fullPropellant(assembly);
    const capacity = (id: string) => assembly.allParts.find((part) => part.instanceId === id)!.propellantCapacityKg;
    // Asking for more than the source holds empties it, exactly.
    const fromSmall = pump(assembly, { ...full, upper: 300, lower: 0 }, 'upper', 'lower', 5000);
    expect(fromSmall.movedKg).toBe(300);
    expect(fromSmall.propellant['upper']).toBe(0);
    // Asking for all that fits fills the destination to the brim.
    const toFull = pump(assembly, { ...full, upper: 100 }, 'lower', 'upper', Infinity);
    expect(toFull.movedKg).toBe(capacity('upper') - 100);
    expect(toFull.propellant['upper']).toBe(capacity('upper'));
    // Nothing to move, or no room: unchanged.
    const none = pump(assembly, full, 'lower', 'upper', 100);
    expect(none.movedKg).toBe(0);
    expect(none.propellant).toBe(full);
  });

  it('moves the center of mass toward the tank filled', () => {
    const assembly = lander();
    const full = fullPropellant(assembly);
    const start: Record<string, number> = { ...full, upper: 0 };
    const after = pump(assembly, start, 'lower', 'upper', Infinity).propellant;
    expect(massProps(assembly, after).comM).toBeGreaterThan(massProps(assembly, start).comM);
  });
});
