import { describe, expect, it } from 'vitest';
import { getBody } from '../sim/bodies/system';
import { regionAt } from '../sim/career/experiments';
import { testSim } from '../sim/testing/sim';
import { biomeArcsOf, biomeAt, biomeGroundColorAt, drawBiomes, sliceCount, type BiomeArc } from './biomeSurface';
import { isSea, layerDepths, seaIntervals, type PlanetFrame, type PlanetLook } from './planetShape';

/**
 * Biomes (2026-12-13): the science regions with their looks, drawn on every rocky world, with north and south poles, seas as
 * basins thinning to their shores, blends at every boundary, and a ground ring that keeps its share of the world at every zoom.
 */
const sim = testSim();
const catalog = sim.catalog;
const ROCKY = ['cradle', 'lumen', 'pip', 'ember', 'vesper', 'rust', 'flint', 'ash'];
const regionsOf = (id: string) => catalog.career.science.bodies[id]?.regions;
const DEG = Math.PI / 180;

class Recorder {
  polys: { points: number[]; color: number }[] = [];
  poly(points: number[]) {
    return {
      fill: (style: number | { color: number; alpha: number }) => {
        this.polys.push({ points: [...points], color: typeof style === 'number' ? style : style.color });
      },
    };
  }
}

describe('biome data', () => {
  it('every rocky world has biomes that cover its whole surface once, each with a look, and no pole biomes (removed 2026-12-13)', () => {
    for (const id of ROCKY) {
      const arcs = biomeArcsOf(regionsOf(id));
      expect(arcs.length, id).toBeGreaterThanOrEqual(4);
      let total = 0;
      arcs.forEach((arc, i) => {
        total += arc.toRad - arc.fromRad;
        const next = arcs[(i + 1) % arcs.length]!;
        const gap = (((next.fromRad - arc.toRad) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        expect(Math.min(gap, 2 * Math.PI - gap), `${id} after ${arc.id}`).toBeLessThan(1e-9);
        expect(arc.color, `${id} ${arc.id} has a look`).toBeGreaterThanOrEqual(0);
      });
      expect(total, id).toBeCloseTo(2 * Math.PI, 9);
      const ids = arcs.map((arc) => arc.id);
      expect(ids, id).not.toContain('northPole');
      expect(ids, id).not.toContain('southPole');
    }
  });

  it('the drawn biome is the one science reports, all round every world', () => {
    for (const id of ROCKY) {
      const arcs = biomeArcsOf(regionsOf(id));
      for (let deg = -180; deg < 540; deg += 1.7) {
        expect(biomeAt(arcs, deg * DEG)?.id, `${id} ${deg}`).toBe(regionAt(getBody(sim.bodies, id), deg * DEG, catalog)?.id);
      }
    }
  });

  it('Cradle has two seas, its launch site is on land, and old biome ids are kept', () => {
    const arcs = biomeArcsOf(regionsOf('cradle'));
    expect(arcs.filter((arc) => arc.kind === 'sea').map((arc) => arc.id).sort()).toEqual(['ocean', 'polarSea']);
    const pad = catalog.bodies.cradle!.launchSite!.longitudeRad;
    expect(biomeAt(arcs, pad)?.id).toBe('plains');
    for (const old of ['plains', 'dunes', 'badlands', 'crags']) expect(arcs.some((arc) => arc.id === old)).toBe(true);
  });
});

describe('seas follow the biomes', () => {
  const look: PlanetLook = { groundColor: 0x567f3f, soilColor: 0x5a4632, surface: 'grass', seaColor: 0x2a5f93, biomes: biomeArcsOf(regionsOf('cradle')) };
  const R = 640_000;

  it('isSea is true exactly in the sea biomes', () => {
    expect(isSea(look, R, 320 * DEG)).toBe(true);
    expect(isSea(look, R, 250 * DEG)).toBe(true);
    expect(isSea(look, R, 90 * DEG)).toBe(false);
    expect(isSea(look, R, 289.9 * DEG)).toBe(false);
    expect(isSea(look, R, 290.1 * DEG)).toBe(true);
  });

  it('sea stretches end at the biome boundaries', () => {
    const stretches = seaIntervals(look, R, 280 * DEG, 370 * DEG);
    expect(stretches).toHaveLength(1);
    expect(stretches[0]![0] / DEG).toBeCloseTo(290, 9);
    expect(stretches[0]![1] / DEG).toBeCloseTo(358, 9);
  });
});

describe('drawing', () => {
  const R = 640_000;
  const arcs = biomeArcsOf(regionsOf('cradle'));

  it('the ground ring and the dirt under it keep their share of the radius at every zoom', () => {
    const far = layerDepths(R, 1e-5);
    const near = layerDepths(R, 5);
    expect(far.groundM).toBe(near.groundM);
    expect(far.dirtM).toBe(near.dirtM);
    expect(far.coreM).toBe(near.coreM);
  });

  it('colours change smoothly across a boundary, centred on it', () => {
    const plains = arcs.find((arc) => arc.id === 'plains')!;
    const dunes = arcs.find((arc) => arc.id === 'dunes')!;
    const at = (deg: number) => biomeGroundColorAt(arcs, deg * DEG, 0x567f3f);
    expect(at(100)).toBe(plains.color);
    expect(at(150)).toBe(dunes.color);
    const mid = at(125);
    expect(mid).not.toBe(plains.color);
    expect(mid).not.toBe(dunes.color);
    // Each step along the blend is small.
    let last = at(122.5);
    for (let deg = 122.6; deg <= 127.5; deg += 0.1) {
      const c = at(deg);
      for (const s of [16, 8, 0]) expect(Math.abs(((c >> s) & 255) - ((last >> s) & 255))).toBeLessThanOrEqual(12);
      last = c;
    }
  });

  it('a gradient gets enough slices that no step shows, and few when small on screen', () => {
    expect(sliceCount(2, 0x000000, 0xffffff)).toBe(2);
    expect(sliceCount(1000, 0x567f3f, 0xb9a46c)).toBeGreaterThanOrEqual(Math.abs(0xb9 - 0x56) * 0.9);
    expect(sliceCount(1000, 0x123456, 0x123456)).toBe(1);
  });

  it('a sea is a basin: no depth at its shores, deepest in the middle, the same depth in metres at any zoom', () => {
    const depthsOf = (pxPerM: number) => {
      const g = new Recorder();
      const k = pxPerM;
      const frame: PlanetFrame = { cx: 0, cy: 0, k, flip: false, rotationRad: 0, radiusM: R, n: 4096 };
      drawBiomes(g, frame, arcs, 0x567f3f, layerDepths(R, pxPerM), pxPerM, null);
      // The deepest point drawn in the Great ocean's colour, in metres below the radius.
      const ocean = arcs.find((arc) => arc.id === 'ocean')!;
      let deepest = 0;
      for (const p of g.polys.filter((poly) => poly.color === ocean.color)) {
        for (let j = 0; j < p.points.length; j += 2) deepest = Math.max(deepest, R - Math.hypot(p.points[j]!, p.points[j + 1]!) / k);
      }
      return { deepest, count: g.polys.length };
    };
    const small = depthsOf(200 / R);
    const large = depthsOf(20_000 / R);
    expect(small.deepest).toBeGreaterThan(0.08 * R);
    expect(large.deepest / small.deepest).toBeCloseTo(1, 2);
    // Small on screen, few slices; large, more, but bounded.
    expect(small.count).toBeLessThan(large.count);
    expect(large.count).toBeLessThan(2500);
  });

  it('close up only the part in view is drawn', () => {
    const g = new Recorder();
    const frame: PlanetFrame = { cx: 0, cy: 0, k: 1, flip: false, rotationRad: 0, radiusM: R, n: 2 ** 22 };
    drawBiomes(g, frame, arcs, 0x567f3f, layerDepths(R, 2), 2, { fromLon: 289.9 * DEG, toLon: 290.1 * DEG });
    expect(g.polys.length).toBeGreaterThan(0);
    for (const p of g.polys) {
      for (let j = 0; j < p.points.length; j += 2) {
        const lon = Math.atan2(p.points[j + 1]!, p.points[j]!) / DEG + 360;
        expect(lon).toBeGreaterThan(289.89);
        expect(lon).toBeLessThan(290.11);
      }
    }
  });
});

describe('arcs from regions', () => {
  it('reads degrees and colours, and wraps negative starts', () => {
    const arcs: readonly BiomeArc[] = biomeArcsOf([
      { id: 'a', fromDeg: -10, toDeg: 10, look: { kind: 'land', color: '#102030' } },
      { id: 'b', fromDeg: 10, toDeg: 350, look: { kind: 'sea', color: '#000080' } },
    ]);
    expect(arcs[0]!.id).toBe('b');
    expect(arcs[1]!.fromRad / DEG).toBeCloseTo(350, 9);
    expect(arcs[1]!.color).toBe(0x102030);
    expect(biomeAt(arcs, 0)?.id).toBe('a');
  });
});
