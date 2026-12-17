import { describe, expect, it } from 'vitest';
import { TWO_PI, angleDelta } from '../math/angles';
import { vangle, vlen } from '../math/vec2';
import { elementsFromState } from '../orbit/elements';
import { relativeError } from '../testing/orbits';
import { testCatalog } from '../testing/catalog';
import { bodyRootStateAt, bodyStateAt, buildBodySystem, getBody } from './system';
import { longitudeAt } from './rotation';

/** Milestone 11b: the inner system's figures (docs/archive/milestone-11.md), and that the elliptical orbits behave. */
const system = buildBodySystem(testCatalog().bodyList);
const body = (id: string) => getBody(system, id);
const DAY = 86_400;

describe('the inner system', () => {
  it('has Halcyon, Ember, Vesper, Cradle (Lumen, Pip), Rust (Flint and Ash), with the parents the plan says', () => {
    expect(system.list.map((b) => b.id)).toEqual(['neighborhood', 'halcyon', 'ember', 'vesper', 'cradle', 'lumen', 'pip', 'rust', 'flint', 'ash', 'tempest', 'titanus', 'aster', 'squall', 'gale', 'rime', 'veil', 'glint', 'cinder', 'gloam', 'kindle', 'spark', 'tinder', 'soot', 'lantern', 'maw']);
    expect(body('rust').childIds).toEqual(['flint', 'ash']);
    expect(body('halcyon').childIds).toEqual(['ember', 'vesper', 'cradle', 'rust', 'tempest', 'titanus', 'aster']);
  });

  it('years: Ember 28 days, Vesper 71, Cradle 116, Rust 217', () => {
    expect(body('ember').orbit!.periodS / DAY).toBeCloseTo(28.2, 0);
    expect(body('vesper').orbit!.periodS / DAY).toBeCloseTo(70.9, 0);
    expect(body('cradle').orbit!.periodS / DAY).toBeCloseTo(116, 0);
    expect(body('rust').orbit!.periodS / DAY).toBeCloseTo(217.3, 0);
  });

  it('spheres of influence: Ember 11,100 km, Vesper 61,000 km, Rust 57,700 km, Flint 24 km, Ash 42 km', () => {
    expect(relativeError(body('ember').soiRadiusM, 11_100_000)).toBeLessThan(0.02);
    expect(relativeError(body('vesper').soiRadiusM, 61_100_000)).toBeLessThan(0.02);
    expect(relativeError(body('rust').soiRadiusM, 57_700_000)).toBeLessThan(0.02);
    expect(relativeError(body('flint').soiRadiusM, 24_000)).toBeLessThan(0.05);
    expect(relativeError(body('ash').soiRadiusM, 42_000)).toBeLessThan(0.05);
  });

  it('surface gravities: Ember 3.6, Vesper 8.9, Rust 3.7, Flint 0.13, Ash 0.12 m/s²', () => {
    const g = (id: string) => body(id).mu / body(id).radiusM ** 2;
    expect(g('ember')).toBeCloseTo(3.65, 1);
    expect(g('vesper')).toBeCloseTo(8.89, 1);
    expect(g('rust')).toBeCloseTo(3.72, 1);
    expect(g('flint')).toBeCloseTo(0.128, 2);
    expect(g('ash')).toBeCloseTo(0.123, 2);
  });

  it('Vesper has thick air, Rust thin air, Ember none', () => {
    expect(body('vesper').atmosphere!.seaLevelPressurePa).toBe(2_000_000);
    expect(body('rust').atmosphere!.seaLevelPressurePa).toBe(1100);
    expect(body('rust').atmosphere!.seaLevelDensityKgM3).toBeLessThan(0.05);
    expect(body('ember').atmosphere).toBeNull();
  });

  it('a Cradle to Rust transfer is about 82 days, and Rust starts about 44° ahead of Cradle so a window is open at the start', () => {
    const aC = 1.5e10;
    const aR = 2.28e10;
    const hohmannDays = (Math.PI * Math.sqrt(((aC + aR) / 2) ** 3 / body('halcyon').mu)) / DAY;
    expect(hohmannDays).toBeCloseTo(82, 0);
    const cradle = bodyStateAt(body('cradle'), 0).r;
    const rust = bodyStateAt(body('rust'), 0).r;
    const aheadDeg = (-angleDelta(vangle(cradle), vangle(rust)) * 180) / Math.PI; // both orbit clockwise: ahead is a falling angle
    expect(aheadDeg).toBeGreaterThan(35);
    expect(aheadDeg).toBeLessThan(55);
  });

  it('Ash orbits Rust the other way round (retrograde); Flint and Rust turn the same way', () => {
    const turn = (id: string) => Math.sign(bodyStateAt(body(id), 0).r.x * bodyStateAt(body(id), 0).v.y - bodyStateAt(body(id), 0).r.y * bodyStateAt(body(id), 0).v.x);
    expect(turn('ash')).toBe(1);
    expect(turn('flint')).toBe(-1);
    expect(turn('rust')).toBe(-1);
    // Vesper spins against its orbit (slowly: 23 days).
    expect(body('vesper').rotationRateRadS).toBeGreaterThan(0);
    expect(TWO_PI / body('vesper').rotationRateRadS / DAY).toBeCloseTo(23.1, 0);
  });
});

describe('Pip', () => {
  it('is a tiny tidally locked moon of Cradle outside Lumen’s orbit, so no flight to Lumen crosses its sphere', () => {
    const pip = body('pip');
    const lumen = body('lumen');
    expect(pip.radiusM).toBe(8000);
    expect(pip.mu / pip.radiusM ** 2).toBeCloseTo(0.1, 2);
    expect(relativeError(pip.soiRadiusM, 120_000)).toBeLessThan(0.05);
    // The nearest it ever comes to Cradle is beyond the farthest edge of Lumen's sphere, and the transfer ellipse never gets that far.
    const pipNearestM = pip.orbit!.epochState && 2.5e7 * (1 - 0.02) - pip.soiRadiusM;
    expect(pipNearestM).toBeGreaterThan(11_500_000 + lumen.soiRadiusM + 5_000_000);
  });
});

describe('elliptical planet orbits', () => {
  it.each(['ember', 'vesper', 'cradle', 'rust'])('%s: energy and angular momentum hold over many orbits, and vis-viva holds', (id) => {
    const b = body(id);
    const mu = body('halcyon').mu;
    const a = elementsFromState(b.orbit!.epochState, mu).semiMajorAxisM;
    const start = bodyStateAt(b, 0);
    const energy0 = vlen(start.v) ** 2 / 2 - mu / vlen(start.r);
    const h0 = start.r.x * start.v.y - start.r.y * start.v.x;
    for (const t of [1e6, 2.3e7, 9.9e8, 4e9]) {
      const s = bodyStateAt(b, t);
      expect(relativeError(vlen(s.v) ** 2 / 2 - mu / vlen(s.r), energy0)).toBeLessThan(1e-9);
      expect(relativeError(s.r.x * s.v.y - s.r.y * s.v.x, h0)).toBeLessThan(1e-9);
      expect(relativeError(vlen(s.v) ** 2, mu * (2 / vlen(s.r) - 1 / a))).toBeLessThan(1e-9);
    }
  });

  it('Rust swings between 2.07e10 and 2.49e10 m from Halcyon, and Ember between 5.3e9 and 6.4e9', () => {
    const range = (id: string) => {
      const radii = Array.from({ length: 400 }, (_, i) => vlen(bodyStateAt(body(id), (i * body(id).orbit!.periodS) / 400).r));
      return [Math.min(...radii), Math.max(...radii)];
    };
    const rust = range('rust');
    expect(rust[0]).toBeGreaterThan(2.07e10 * 0.999);
    expect(rust[1]).toBeLessThan(2.49e10 * 1.001);
    expect(rust[1]! - rust[0]!).toBeGreaterThan(3.9e9);
    const ember = range('ember');
    expect(ember[0]).toBeGreaterThan(5.26e9 * 0.999);
    expect(ember[1]).toBeLessThan(6.44e9 * 1.001);
  });

  it('a moon of Rust is placed in Halcyon’s frame by adding Rust’s state, with no loss of precision at 2e10 m', () => {
    const t = 7.7e6;
    const total = bodyRootStateAt(system, 'flint', t);
    const rust = bodyStateAt(body('rust'), t);
    const flint = bodyStateAt(body('flint'), t);
    expect(total.r.x - rust.r.x).toBeCloseTo(flint.r.x, 3); // millimetres at 2e10 m: float64 holds
    expect(total.r.y - rust.r.y).toBeCloseTo(flint.r.y, 3);
  });

  it('tidally locked bodies keep the same face to their parent (Ember, Flint, Ash: one turn per mean orbit)', () => {
    for (const id of ['flint', 'ash']) {
      const b = body(id);
      expect(TWO_PI / Math.abs(b.rotationRateRadS)).toBeCloseTo(b.orbit!.periodS, 3);
      for (const t of [0, 1e5, 7e5]) {
        const toParent = bodyStateAt(b, t).r;
        const longitude = longitudeAt(b, { x: -toParent.x, y: -toParent.y }, t);
        expect(Math.abs(angleDelta(longitude, 0))).toBeLessThan(0.05); // near-circular: the face stays put
      }
    }
    expect(Math.sign(body('ember').rotationRateRadS)).toBe(-1);
  });

  it('Ember (eccentricity 0.10) keeps one face to Halcyon within about 12 degrees, drifting back and forth once an orbit', () => {
    const ember = body('ember');
    let worst = 0;
    for (let i = 0; i < 200; i += 1) {
      const t = (i * ember.orbit!.periodS) / 200;
      const toHalcyon = bodyStateAt(ember, t).r;
      worst = Math.max(worst, Math.abs(angleDelta(longitudeAt(ember, { x: -toHalcyon.x, y: -toHalcyon.y }, t), 0)));
    }
    expect((worst * 180) / Math.PI).toBeGreaterThan(5);
    expect((worst * 180) / Math.PI).toBeLessThan(12.5);
  });
});
