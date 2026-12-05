import { describe, expect, it } from 'vitest';
import type { Blueprint } from '../data/blueprintSchema';
import { moveToStage } from './stageMoves';

const bp = (stages: Record<string, number | undefined>, mirror: Record<string, string> = {}): Blueprint => ({
  formatVersion: 5,
  name: 'Test',
  parts: Object.entries(stages).map(([id, stage], index) => ({
    id,
    partId: 'engine-a',
    attachedTo: index === 0 ? null : { instanceId: 'a', node: 'bottom' as const },
    ...(stage !== undefined ? { stage } : {}),
    ...(mirror[id] ? { mirror: mirror[id] } : {}),
  })),
});
const stagesOf = (blueprint: Blueprint) => Object.fromEntries(blueprint.parts.map((part) => [part.id, part.stage]));

describe('moving parts between stages', () => {
  it('moves a part into another stage and closes up the gap it left', () => {
    expect(stagesOf(moveToStage(bp({ a: undefined, b: 0, c: 1, d: 2 }), 'd', { kind: 'into', stage: 1 }))).toEqual({ a: undefined, b: 0, c: 1, d: 1 });
    expect(stagesOf(moveToStage(bp({ a: undefined, b: 0, c: 1, d: 2 }), 'b', { kind: 'into', stage: 2 }))).toEqual({ a: undefined, b: 1, c: 0, d: 1 });
  });

  it('makes a new stage between two, moving the later ones up', () => {
    expect(stagesOf(moveToStage(bp({ a: undefined, b: 0, c: 0, d: 1 }), 'c', { kind: 'insert', at: 1 }))).toEqual({ a: undefined, b: 0, c: 1, d: 2 });
  });

  it('takes a mirror twin along', () => {
    const moved = moveToStage(bp({ a: undefined, b: 0, c: 0, d: 1 }, { b: 'c', c: 'b' }), 'b', { kind: 'into', stage: 1 });
    expect(stagesOf(moved)).toEqual({ a: undefined, b: 0, c: 0, d: 0 });
  });

  it('in flight, never touches a fired stage', () => {
    const flying = bp({ a: undefined, b: 0, c: 1, d: 2 });
    expect(moveToStage(flying, 'b', { kind: 'into', stage: 2 }, 1)).toBe(flying);
    expect(moveToStage(flying, 'd', { kind: 'insert', at: 0 }, 1)).toBe(flying);
    expect(stagesOf(moveToStage(flying, 'd', { kind: 'insert', at: 1 }, 1))).toEqual({ a: undefined, b: 0, c: 2, d: 1 });
  });
});
