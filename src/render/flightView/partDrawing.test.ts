import { describe, expect, it } from 'vitest';
import { testSim } from '../../sim/testing/sim';
import { assemble } from '../../sim/vessel/assemble';
import { blueprintFromStack } from '../../sim/vessel/blueprint';
import { PALETTE } from '../palette';
import { drawVessel } from './vesselGraphic';

const { catalog } = testSim();

/** A stand-in for a PixiJS Graphics that records every fill colour it is asked for. */
function recorder(): { g: never; fills: Set<number> } {
  const fills = new Set<number>();
  const handler: ProxyHandler<object> = {
    get: (_target, name) => {
      if (name === 'fill') return (style: number | { color: number }) => (fills.add(typeof style === 'number' ? style : style.color), proxy);
      return () => proxy;
    },
  };
  const proxy: object = new Proxy({}, handler);
  return { g: proxy as never, fills };
}

function colorsFor(stack: Parameters<typeof blueprintFromStack>[1], inFlight = false): Set<number> {
  const { g, fills } = recorder();
  drawVessel(g, assemble(blueprintFromStack('test', stack), catalog), 0, inFlight);
  return fills;
}

describe('every kind of part reaches its own drawing', () => {
  it('draws the solid motor as an engine (its own casing colour), not as a tank', () => {
    expect(colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'm', partId: 'solid-motor' }]).has(PALETTE.engineSolid)).toBe(true);
  });

  it('draws a heat shield with the ablator colour', () => {
    expect(colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'h', partId: 'heat-shield' }]).has(PALETTE.ablator)).toBe(true);
  });

  it('draws a decoupler shroud over an engine sitting on a decoupler, and none without one', () => {
    const withShroud = colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'e', partId: 'engine-v' }, { id: 'd', partId: 'decoupler' }, { id: 't', partId: 'tank' }]);
    const without = colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'e', partId: 'engine-v' }, { id: 't', partId: 'tank' }]);
    expect(withShroud.has(PALETTE.shroud)).toBe(true);
    expect(without.has(PALETTE.shroud)).toBe(false);
  });

  it('in flight a decoupler at the bottom keeps its shroud (2026-12-19: a dropped stage takes its decoupler); a dropped piece keeps an empty cup', () => {
    const upper = colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'e', partId: 'engine-v' }, { id: 'd', partId: 'decoupler' }], true);
    expect(upper.has(PALETTE.shroud)).toBe(true);
    const dropped = colorsFor([{ id: 'd', partId: 'decoupler' }, { id: 't', partId: 'tank' }, { id: 'e', partId: 'engine-a' }], true);
    expect(dropped.has(PALETTE.shroud)).toBe(true);
  });

  it('draws a tapered decoupler and a shroud that widens to the tank above its engine', () => {
    const tapered = colorsFor([{ id: 'c', partId: 'capsule' }, { id: 'd', partId: 'decoupler', params: { diameterM: 1.25, topFraction: 0.5 } }, { id: 't', partId: 'tank' }]);
    expect(tapered.has(PALETTE.decoupler)).toBe(true);
    const shrouded = colorsFor([{ id: 't', partId: 'tank', params: { diameterM: 2 } }, { id: 'e', partId: 'engine-v' }, { id: 'd', partId: 'decoupler' }, { id: 'b', partId: 'tank' }]);
    expect(shrouded.has(PALETTE.shroud)).toBe(true);
  });

});
