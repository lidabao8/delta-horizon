import { describe, expect, it } from 'vitest';
import type { StackPart } from '../../sim/vessel/assemble';
import { testCatalog } from '../../sim/testing/catalog';
import { pickStackPart } from './builderView';

/** A stand-in part: only what the pick reads (where it is drawn, its size, its definition). */
const at = (partId: string, bottomM: number, heightM: number, diameterM: number): StackPart => {
  const def = testCatalog().parts[partId]!;
  return { instanceId: partId, def, bottomM, heightM, diameterM, acrossM: 0, turns: 0 } as unknown as StackPart;
};

describe('picking a part in the builder (2026-12-17)', () => {
  const catalog = testCatalog();
  const engineId = Object.values(catalog.parts).find((def) => def.engine && !def.decoupler)!.id;
  const decouplerId = Object.values(catalog.parts).find((def) => def.decoupler && def.resize)!.id;

  it('picks a stack decoupler tucked up under an engine, though the engine comes first in the list', () => {
    const engine = at(engineId, 0.1, 1, 1);
    const decoupler = at(decouplerId, 0, 0.25, 1);
    // In the overlap the decoupler (drawn in front, as the shroud) wins.
    expect(pickStackPart([engine, decoupler], { x: 0, y: 0.2 }, 0)?.instanceId).toBe(decouplerId);
    // Above it, the engine.
    expect(pickStackPart([engine, decoupler], { x: 0, y: 0.6 }, 0)?.instanceId).toBe(engineId);
    // Nothing there: nothing.
    expect(pickStackPart([engine, decoupler], { x: 3, y: 0.2 }, 0)).toBeNull();
  });
});
