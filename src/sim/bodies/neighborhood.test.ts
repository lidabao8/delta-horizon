import { describe, expect, it } from 'vitest';
import { BodiesFileSchema } from '../data/bodySchema';
import { readRawCatalog, testCatalog } from '../testing/catalog';
import { VEC_ZERO, vadd } from '../math/vec2';
import { bodyRootStateAt, bodyStarStateAt, bodyStateAt, buildBodySystem, getBody, isVisitable, starOf, type Body, type BodySystem } from './system';

/** Milestone N step N1: the Neighborhood is the root, with Halcyon fixed at its origin. */
const system = buildBodySystem(testCatalog().bodyList);

/** `bodyRootStateAt` as it was before Milestone N, when Halcyon was the root. */
function oldRootState(sys: BodySystem, bodyId: string, timeS: number) {
  let r = VEC_ZERO;
  let v = VEC_ZERO;
  let body: Body | null = getBody(sys, bodyId);
  while (body && body.orbit) {
    const state = bodyStateAt(body, timeS);
    r = vadd(r, state.r);
    v = vadd(v, state.v);
    body = body.parentId === null ? null : getBody(sys, body.parentId);
  }
  return { r, v };
}

const halcyonSystem = system.list.filter((body) => starOf(system, body.id)?.id === 'halcyon');

describe('the Neighborhood', () => {
  it('is the root: no mass, no size, no spin, visitable by nothing', () => {
    const space = getBody(system, 'neighborhood');
    expect(system.rootId).toBe('neighborhood');
    expect(space.isSpace).toBe(true);
    expect(space.mu).toBe(0);
    expect(space.radiusM).toBe(0);
    expect(space.rotationRateRadS).toBe(0);
    expect(space.soiRadiusM).toBe(Infinity);
    expect(isVisitable(space)).toBe(false);
    expect(isVisitable(getBody(system, 'halcyon'))).toBe(true);
    expect(system.homeId).toBe('cradle');
  });

  it('keeps every Halcyon-system state bit for bit, signs of zero included', () => {
    expect(halcyonSystem.length).toBeGreaterThanOrEqual(17);
    for (const body of halcyonSystem) {
      for (const timeS of [0, 1, 777, 9_876_543.21, 4.4e9, -3.3e7]) {
        const before = oldRootState(system, body.id, timeS);
        expect(bodyRootStateAt(system, body.id, timeS)).toEqual(before);
        expect(bodyStarStateAt(system, body.id, timeS)).toEqual(before);
        for (const value of [before.r.x, before.r.y, before.v.x, before.v.y]) {
          expect(Object.is(value, -0)).toBe(false);
        }
      }
    }
  });

  it('a fixed star returns its position and no velocity at any time', () => {
    const halcyon = getBody(system, 'halcyon');
    expect(bodyStateAt(halcyon, 123)).toEqual({ r: { x: 0, y: 0 }, v: { x: 0, y: 0 } });
    const star: Body = { ...halcyon, id: 'far', fixedPositionM: { x: 3e15, y: -2e15 } };
    expect(bodyStateAt(star, 0)).toEqual({ r: { x: 3e15, y: -2e15 }, v: { x: 0, y: 0 } });
    expect(bodyStateAt(star, 9e12)).toEqual({ r: { x: 3e15, y: -2e15 }, v: { x: 0, y: 0 } });
  });

  it('starOf finds the nearest star: itself, the planet’s, the moon’s, and none in space', () => {
    expect(starOf(system, 'halcyon')?.id).toBe('halcyon');
    expect(starOf(system, 'cradle')?.id).toBe('halcyon');
    expect(starOf(system, 'lumen')?.id).toBe('halcyon');
    expect(starOf(system, 'neighborhood')).toBeNull();
  });
});

describe('the body schema for space and fixed stars', () => {
  const parse = (edit: (bodies: any[]) => void): string => {
    const raw = readRawCatalog().bodies;
    edit(raw.bodies);
    const result = BodiesFileSchema.safeParse(raw);
    return result.success ? '' : result.error.issues.map((issue) => issue.message).join('\n');
  };
  const byId = (bodies: any[], id: string) => bodies.find((body) => body.id === id);

  it('accepts the real file', () => {
    expect(parse(() => {})).toBe('');
  });

  it('the space body must be the root and have nothing of a world', () => {
    expect(parse((b) => (byId(b, 'neighborhood').radiusM = 5))).toMatch(/no size or mass/);
    expect(parse((b) => (byId(b, 'neighborhood').star = true))).toMatch(/space body has no star/);
    expect(parse((b) => b.push({ ...byId(b, 'neighborhood'), id: 'void', parent: 'halcyon' }))).toMatch(/must be the root/);
  });

  it('only space may leave out size and mass', () => {
    expect(parse((b) => delete byId(b, 'rust').radiusM)).toMatch(/radiusM|missing or zero/);
  });

  it('a star in space needs a position and a sphere, and no orbit', () => {
    expect(parse((b) => delete byId(b, 'halcyon').position)).toMatch(/needs a position|needs an orbit/);
    expect(parse((b) => delete byId(b, 'halcyon').soiRadiusM)).toMatch(/needs soiRadiusM/);
    expect(parse((b) => (byId(b, 'rust').position = { xM: 1, yM: 2 }))).toMatch(/either a position or an orbit|only a star/);
  });

  it('Halcyon’s sphere must hold every planet’s orbit', () => {
    expect(parse((b) => (byId(b, 'halcyon').soiRadiusM = 1e11))).toMatch(/outside the parent's sphere of influence/);
  });

  it('two fixed stars’ spheres must not overlap', () => {
    expect(
      parse((b) => b.push({ ...byId(b, 'halcyon'), id: 'twin', name: 'Twin', position: { xM: 3e12, yM: 0 } })),
    ).toMatch(/overlap/);
  });

  it('luminosity is only for stars', () => {
    expect(parse((b) => (byId(b, 'rust').luminosity = 2))).toMatch(/only a star/);
  });
});
