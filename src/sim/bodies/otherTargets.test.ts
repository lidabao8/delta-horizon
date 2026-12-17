import { describe, expect, it } from 'vitest';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { lineSphereEntryS } from '../orbit/spaceEvents';
import { testSim } from '../testing/sim';
import { bodyRootStateAt, bodyStateAt, getBody, starOf } from './system';

/** Milestone T step T1: the Twins (Kindle and Spark, with Tinder and Soot), Lantern and the Maw (`docs/milestone-t.md`, 1.1). */
const sim = testSim();
const LY_M = 9.4607e15;
const NEW_STARS = ['kindle', 'lantern', 'maw'] as const;
const distanceLy = (id: string): number => {
  const at = bodyRootStateAt(sim.bodies, id, 0).r;
  return Math.hypot(at.x, at.y) / LY_M;
};

describe('the other targets: where they are', () => {
  it('sit at the umbrella distances: the Twins 0.85 ly, Lantern 2.1 ly, the Maw 106 ly (far)', () => {
    expect(distanceLy('kindle')).toBeCloseTo(0.85, 1);
    expect(distanceLy('lantern')).toBeCloseTo(2.11, 1);
    expect(distanceLy('maw')).toBeCloseTo(105.7, 0);
    for (const id of NEW_STARS) {
      const star = getBody(sim.bodies, id);
      expect(star.isStar).toBe(true);
      expect(star.parentId).toBe('neighborhood');
      expect(star.fixedPositionM).not.toBeNull();
    }
  });

  it('lie far from the straight path between Halcyon and Cinder, either way', () => {
    const halcyon = bodyRootStateAt(sim.bodies, 'halcyon', 0).r;
    const cinder = bodyRootStateAt(sim.bodies, 'cinder', 0).r;
    const along = { x: cinder.x - halcyon.x, y: cinder.y - halcyon.y };
    for (const id of NEW_STARS) {
      const star = getBody(sim.bodies, id);
      const centre = star.fixedPositionM!;
      expect(lineSphereEntryS({ r: halcyon, v: along }, centre, star.soiRadiusM)).toBeNull();
      expect(lineSphereEntryS({ r: cinder, v: { x: -along.x, y: -along.y } }, centre, star.soiRadiusM)).toBeNull();
      // The nearest the path comes to the star's centre, against its sphere: more than 5×10¹⁵ m clear.
      const len = Math.hypot(along.x, along.y);
      const t = Math.max(0, Math.min(1, ((centre.x - halcyon.x) * along.x + (centre.y - halcyon.y) * along.y) / (len * len)));
      const gap = Math.hypot(halcyon.x + t * along.x - centre.x, halcyon.y + t * along.y - centre.y) - star.soiRadiusM;
      expect(gap).toBeGreaterThan(5e15);
    }
  });

  it('a 10¹⁸ m position keeps 128 m precision between the stars', () => {
    const maw = getBody(sim.bodies, 'maw').fixedPositionM!;
    const ulp = (x: number): number => {
      const e = Math.floor(Math.log2(Math.abs(x)));
      return 2 ** (e - 52);
    };
    expect(Math.max(ulp(maw.x), ulp(maw.y))).toBeLessThanOrEqual(128);
  });
});

describe('the Twins', () => {
  const kindle = getBody(sim.bodies, 'kindle');
  const spark = getBody(sim.bodies, 'spark');

  it('Spark is a star whose parent is the star Kindle, on a 50-year orbit inside its sphere', () => {
    expect(spark.isStar).toBe(true);
    expect(spark.parentId).toBe('kindle');
    expect(spark.orbit!.periodS / 3.15576e7).toBeCloseTo(49.7, 0);
    expect(spark.soiRadiusM).toBeCloseTo(3.47e11, -9);
    expect(spark.orbit!.periodS).toBeGreaterThan(0);
    // Its farthest point plus its sphere stays inside Kindle's.
    expect(5e11 * 1.1 + spark.soiRadiusM).toBeLessThan(kindle.soiRadiusM);
    expect(starOf(sim.bodies, 'spark')!.id).toBe('spark');
  });

  it('Tinder belongs to Kindle and Soot to Spark; each stays clear of the other star', () => {
    expect(starOf(sim.bodies, 'tinder')!.id).toBe('kindle');
    expect(starOf(sim.bodies, 'soot')!.id).toBe('spark');
    const tinder = getBody(sim.bodies, 'tinder');
    // Spark's periapsis (4.5×10¹¹ m) minus its sphere: Tinder and its sphere stay inside that.
    expect(2.5e10 * 1.02 + tinder.soiRadiusM).toBeLessThan(5e11 * 0.9 - spark.soiRadiusM);
    for (let i = 0; i < 20; i += 1) {
      const t = i * 1e8;
      const sparkAt = bodyStateAt(spark, t).r;
      const tinderAt = bodyStateAt(tinder, t).r;
      expect(Math.hypot(sparkAt.x - tinderAt.x, sparkAt.y - tinderAt.y)).toBeGreaterThan(spark.soiRadiusM + tinder.soiRadiusM);
    }
  });

  it("Spark moves round Kindle: half an orbit later it is on the other side", () => {
    const half = spark.orbit!.periodS / 2;
    const a = bodyRootStateAt(sim.bodies, 'spark', 0).r;
    const b = bodyRootStateAt(sim.bodies, 'spark', half).r;
    const k = kindle.fixedPositionM!;
    const da = { x: a.x - k.x, y: a.y - k.y };
    const db = { x: b.x - k.x, y: b.y - k.y };
    expect(da.x * db.x + da.y * db.y).toBeLessThan(0);
  });
});

describe('Lantern and the Maw', () => {
  it('Lantern: 1.4 Halcyons in 10 km, spinning once a second, with a pulsar beam', () => {
    const lantern = getBody(sim.bodies, 'lantern');
    expect(lantern.mu / getBody(sim.bodies, 'halcyon').mu).toBeCloseTo(1.4, 3);
    expect(lantern.radiusM).toBe(10_000);
    expect(Math.abs((2 * Math.PI) / lantern.rotationRateRadS)).toBeCloseTo(1, 9);
    expect(lantern.compact?.kind).toBe('neutronStar');
    expect(lantern.compact?.pulsar).toBeDefined();
    // Escape speed at the surface: 6.4% of c.
    expect(Math.sqrt((2 * lantern.mu) / lantern.radiusM) / SPEED_OF_LIGHT_MS).toBeCloseTo(0.0643, 3);
  });

  it('the Maw: 10⁸ Halcyons, its radius is its event horizon 2μ/c²', () => {
    const maw = getBody(sim.bodies, 'maw');
    expect(maw.compact?.kind).toBe('blackHole');
    expect(maw.mu / getBody(sim.bodies, 'halcyon').mu).toBeCloseTo(1e8, -3);
    expect(maw.radiusM / ((2 * maw.mu) / SPEED_OF_LIGHT_MS ** 2)).toBeCloseTo(1, 9);
    expect(maw.compact!.arrivalOrbitM / maw.radiusM).toBeCloseTo(10, 6);
  });
});
