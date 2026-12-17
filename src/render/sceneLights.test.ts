import { describe, expect, it } from 'vitest';
import {
  MAX_POINT_LIGHTS,
  ambientColors,
  explosionLight,
  exhaustLight,
  exhaustLightColor,
  lightsForVessel,
  mergeLights,
  moveLight,
  nozzleShadow,
  plasmaLight,
  pointLightAt,
  sunColor,
  type ExhaustSource,
  type PointLight,
} from './sceneLights';
import { groundPool } from './flightView/groundGlow';

const engine = (over: Partial<ExhaustSource> = {}): ExhaustSource => ({ x: 0, y: 0, dirX: 0, dirY: -1, nozzleWidthM: 1, output: 1, kind: 'chemical', ...over });

describe('engine light', () => {
  it('sits just below the nozzle, in front of the plane, and is brighter and reaches farther with output', () => {
    const full = exhaustLight(engine(), 0)!;
    const low = exhaustLight(engine({ output: 0.2 }), 0)!;
    expect(full.y).toBeLessThan(0);
    expect(full.z).toBeGreaterThan(0);
    expect(full.intensity).toBeGreaterThan(low.intensity * 2);
    expect(full.reachM).toBeGreaterThan(low.reachM);
    expect(exhaustLight(engine({ output: 0 }), 0)).toBeNull();
  });

  it('takes the flame’s colour: orange for a chemical flame, blue-white for fusion, violet while spooling, blue for an ion beam', () => {
    const chem = exhaustLightColor('chemical');
    expect(chem[0]).toBeGreaterThan(chem[2]);
    const fusion = exhaustLightColor('fusion');
    expect(fusion[2]).toBeGreaterThan(fusion[0]);
    expect(exhaustLightColor('fusion', 0)[1]).toBeLessThan(fusion[1]);
    const ion = exhaustLightColor('electric');
    expect(ion[2]).toBeGreaterThan(ion[0]);
    expect(exhaustLight(engine({ kind: 'electric' }), 1)!.intensity).toBeLessThan(exhaustLight(engine(), 1)!.intensity);
  });

  it('is bright at full throttle and dim at low throttle', () => {
    const full = exhaustLight(engine(), 0)!;
    const low = exhaustLight({ ...engine(), output: 0.2 }, 0)!;
    expect(low.intensity).toBeLessThan(full.intensity * 0.15);
    expect(low.reachM).toBeLessThan(full.reachM * 0.6);
  });

  it('lights a face turned toward the flame, not one turned away, and less the farther it is', () => {
    const light = exhaustLight(engine(), 0)!;
    // A booster's side beside the flame, facing it (normal toward −x from x = 1.5).
    const facing = pointLightAt(light, [1.5, -0.5, 0.3], [-1, 0, 0]);
    const away = pointLightAt(light, [1.5, -0.5, 0.3], [1, 0, 0]);
    const far = pointLightAt(light, [8, -0.5, 0.3], [-1, 0, 0]);
    expect(facing).toBeGreaterThan(0.4);
    expect(away).toBeLessThan(facing * 0.3);
    expect(far).toBeLessThan(facing * 0.3);
  });

  it('is partly hidden by its own engine from what stands straight above the nozzle, but not from what is beside it', () => {
    const light = exhaustLight(engine(), 0)!;
    // 2026-12-13: the flame's glow spills round the nozzle, so the part above keeps 45% of the light.
    expect(nozzleShadow(light, 0, 1)).toBeCloseTo(0.45, 2);
    expect(nozzleShadow(light, 1.2, 1)).toBeGreaterThan(0.95);
    expect(nozzleShadow(light, 0, -1)).toBe(1);
    // A tank straight above its own engine gets less from the flame than the same tank off to the side.
    expect(pointLightAt(light, [0, 2, 0.5], [0, 0, 1])).toBeLessThan(pointLightAt(light, [1.6, 2, 0.5], [0, 0, 1]));
    expect(pointLightAt(light, [0, 2, 0.5], [0, 0, 1])).toBeGreaterThan(0.02);
  });
});

describe('other lights', () => {
  it('an explosion flashes bright, then burns low, then is dark', () => {
    const flash = explosionLight(0, 0, 0.05, 5, 9)!;
    const burning = explosionLight(0, 0, 4, 5, 9, false)!;
    expect(flash.intensity).toBeGreaterThan(burning.intensity * 4);
    expect(explosionLight(0, 0, 9.5, 5, 9)).toBeNull();
    expect(explosionLight(0, 0, -1, 5, 9)).toBeNull();
  });

  it('re-entry plasma lights by its strength, none when cool', () => {
    expect(plasmaLight(0, 0, 0, 10)).toBeNull();
    expect(plasmaLight(0, 0, 1, 10)!.intensity).toBeGreaterThan(plasmaLight(0, 0, 0.3, 10)!.intensity);
  });
});

describe('placing lights', () => {
  it('merges the nearest lights down to the shader’s limit, keeping the total brightness', () => {
    const lights = Array.from({ length: 9 }, (_, i) => exhaustLight(engine({ x: (i % 3) - 1, y: Math.floor(i / 3) * 0.1 }), 0)!);
    const merged = mergeLights(lights);
    expect(merged.length).toBe(MAX_POINT_LIGHTS);
    const total = (list: readonly PointLight[]) => list.reduce((sum, l) => sum + l.intensity, 0);
    expect(total(merged)).toBeCloseTo(total(lights), 9);
  });

  it('moves a light into the world and back unchanged, its flame direction turned with it', () => {
    const light = exhaustLight(engine({ x: 0.5, y: 0 }), 0)!;
    const place = { originX: 100, originY: -40, rotationRad: 0.7 };
    const there = moveLight(light, place);
    const back = moveLight(there, place, true);
    expect(back.x).toBeCloseTo(light.x, 9);
    expect(back.y).toBeCloseTo(light.y, 9);
    expect(back.dirY).toBeCloseTo(-1, 9);
    expect(Math.hypot(there.dirX, there.dirY)).toBeCloseTo(1, 9);
  });

  it('gives a vessel only the lights near it', () => {
    const near = { ...exhaustLight(engine(), 0)!, x: 2, y: 0 };
    const far = { ...near, x: 5000 };
    const place = { originX: 0, originY: 0, rotationRad: 0 };
    expect(lightsForVessel([near, far], place, { x: 0, y: 0 }, 5)).toHaveLength(1);
  });
});

describe('sun and sky colours', () => {
  it('the sun is white in space and overhead, and turns orange then red as it nears the horizon in air', () => {
    expect(sunColor(0.1, 0)).toEqual([1, 1, 1]);
    for (const c of sunColor(1, 1)) expect(c).toBeGreaterThan(0.99);
    const low = sunColor(0.05, 1);
    expect(low[0]).toBeGreaterThan(low[1]);
    expect(low[1]).toBeGreaterThan(low[2]);
    expect(low[2]).toBeLessThan(0.4);
  });

  it('the ambient keeps its brightness and only takes a hue in daylight near a world', () => {
    const night = ambientColors(0.3, 0x88bbff, 0x664422, 0, 1, 1);
    expect(night.up).toEqual([0.3, 0.3, 0.3]);
    expect(night.down).toEqual([0.3, 0.3, 0.3]);
    const day = ambientColors(0.3, 0x88bbff, 0x664422, 1, 1, 1);
    expect(day.up[2]).toBeGreaterThan(day.up[0]);
    expect(day.down[0]).toBeGreaterThan(day.down[2]);
    const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    expect(lum(day.up)).toBeCloseTo(0.3, 2);
  });
});

describe('light on the ground', () => {
  it('is bright under a low flame and fades and widens as the flame climbs', () => {
    const light = exhaustLight(engine(), 0)!;
    const low = groundPool(light, 0.5);
    const high = groundPool(light, 20);
    expect(low.alpha).toBeGreaterThan(high.alpha * 4);
    expect(high.radiusM).toBeGreaterThan(low.radiusM);
  });
});

describe('beam-core light (2026-12-17)', () => {
  it('is white at full power', () => {
    expect(exhaustLightColor('beamCore', 1)).toEqual([1, 1, 1]);
  });
});
