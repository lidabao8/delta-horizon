import { describe, expect, it } from 'vitest';
import { Graphics } from 'pixi.js';
import { REDRAW_BUDGET, REDRAW_PX, staleness, TinyWorlds, type TinyWorldKey } from './tinyWorlds';
import { baseStepsFor } from './mapView';

const key = (over: Partial<TinyWorldKey> = {}): TinyWorldKey => ({ radiusPx: 3, outerPx: 3, rotationRad: 0, faceSpinRad: 0, sunRad: 1, ...over });

describe('tiny worlds on the map', () => {
  it('counts a turn or a sun move by how far it shifts a drawn point', () => {
    expect(staleness(key(), key())).toBe(0);
    expect(staleness(key(), key({ rotationRad: 0.1 }))).toBeCloseTo(0.3);
    expect(staleness(key(), key({ faceSpinRad: 2 * Math.PI - 0.01 }))).toBeCloseTo(0.03);
    expect(staleness(key(), key({ sunRad: 1.05, outerPx: 8 }))).toBeCloseTo(0.4);
    expect(staleness(key(), key({ sunRad: null }))).toBe(Infinity);
  });

  it('draws a world once, moves it after, and draws it again only when stale', () => {
    const tiny = new TinyWorlds();
    let draws = 0;
    const draw = (g: Graphics) => {
      draws += 1;
      g.circle(0, 0, 3).fill(0xffffff);
    };
    tiny.begin();
    tiny.show('a', 10, 20, key(), draw);
    tiny.end();
    tiny.begin();
    tiny.show('a', 30, 40, key({ rotationRad: (0.5 * REDRAW_PX) / 3 }), draw);
    tiny.end();
    expect(draws).toBe(1);
    expect(tiny.container.children[0]!.position.x).toBe(30);
    tiny.begin();
    tiny.show('a', 30, 40, key({ rotationRad: (2 * REDRAW_PX) / 3 }), draw);
    tiny.end();
    expect(draws).toBe(2);
  });

  it('draws at most the budget of stale worlds again in a frame, and drops worlds not shown', () => {
    const tiny = new TinyWorlds();
    const drawn: string[] = [];
    const ids = Array.from({ length: REDRAW_BUDGET + 3 }, (_, i) => `w${i}`);
    tiny.begin();
    for (const id of ids) tiny.show(id, 0, 0, key(), () => drawn.push(id));
    tiny.end();
    expect(drawn.length).toBe(ids.length);
    drawn.length = 0;
    tiny.begin();
    for (const id of ids) tiny.show(id, 0, 0, key({ rotationRad: 1 }), () => drawn.push(id));
    tiny.end();
    expect(drawn.length).toBe(REDRAW_BUDGET);
    tiny.begin();
    tiny.end();
    expect(tiny.container.children.length).toBe(0);
  });

  it('starts small orbits from fewer steps and big ones from 256', () => {
    const small = { semiLatusRectumM: 1e6, eccentricity: 0 } as Parameters<typeof baseStepsFor>[0];
    expect(baseStepsFor(small, null, 1e-6)).toBe(16);
    expect(baseStepsFor(small, null, 1e-3)).toBe(256);
    expect(baseStepsFor({ ...small, eccentricity: 1.5 }, null, 1e-6)).toBe(256);
    expect(baseStepsFor(small, { fromNu: 0, toNu: 1 }, 1e-6)).toBe(256);
  });
});
