import { describe, expect, it } from 'vitest';
import { attachMoves, insideMoves, overlapsAny } from './builderMagnet';

const box = (cx: number, cy: number, w: number, h: number) => ({ x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 });
const grid = 0.25;

/** The builder's magnet (2026-12-05): a drop near the rocket is pulled to the nearest place it attaches. */
describe('builder magnet', () => {
  // A 1 m wide, 1.5 m tall tank on the axis, base at -0.75.
  const tank = box(0, 0, 1, 1.5);

  it('pulls a part dropped well above a tank down onto it, centred', () => {
    const capsule = box(0.07, 1.45, 1, 1);
    const [first] = attachMoves(capsule, [tank], grid, -0.75, 0.6);
    expect(capsule.y0 + first!.y).toBeCloseTo(0.75, 9);
    expect((capsule.x0 + capsule.x1) / 2 + first!.x).toBeCloseTo(0, 9);
  });

  it('centres a part on a narrow one rather than a grid line beside the middle', () => {
    const engine = box(0, 1, 0.5, 0.5);
    const capsule = box(0.2, 1.65, 1, 1);
    const [first] = attachMoves(capsule, [engine], grid, -0.75, 0.6);
    expect((capsule.x0 + capsule.x1) / 2 + first!.x).toBeCloseTo(0, 9);
    expect(capsule.y0 + first!.y).toBeCloseTo(1.25, 9);
  });

  it('allows a grid line off centre on a wide part', () => {
    const wide = box(0, 0, 3, 1);
    const small = box(0.9, 0.9, 0.5, 0.5);
    const moves = attachMoves(small, [wide], grid, -0.5, 0.6);
    expect(moves.some((move) => Math.abs((small.x0 + small.x1) / 2 + move.x - 1) < 1e-9 && Math.abs(small.y0 + move.y - 0.5) < 1e-9)).toBe(true);
  });

  it('sets a side part flush against a side face, nearest first', () => {
    const rcs = box(0.85, 0.2, 0.25, 0.375);
    const [first] = attachMoves(rcs, [tank], grid, -0.75, 0.6);
    expect(rcs.x0 + first!.x).toBeCloseTo(0.5, 9);
  });

  it('prefers the hull just past a thruster to the thruster\'s outer face', () => {
    const rcs = { ...box(0.625, 0.3125, 0.25, 0.375), extraM: 0.3 };
    const leg = box(0.75, -0.5, 0.375, 1.5);
    const [first] = attachMoves(leg, [tank, rcs], grid, -0.75, 0.6).filter((move) => !overlapsAny([leg], move, [tank, rcs]));
    expect(leg.x0 + first!.x).toBeCloseTo(0.5, 9);
    expect(leg.y1 + first!.y).toBeLessThanOrEqual(0.125 + 1e-9);
  });

  it('offers nothing beyond reach, and lists every move nearest first', () => {
    expect(attachMoves(box(3, 3, 0.5, 0.5), [tank], grid, -0.75, 0.6)).toEqual([]);
    const moves = attachMoves(box(0.8, 0.9, 0.5, 0.5), [tank], grid, -0.75, 2);
    for (let i = 1; i < moves.length; i += 1) expect(Math.hypot(moves[i]!.x, moves[i]!.y)).toBeGreaterThanOrEqual(Math.hypot(moves[i - 1]!.x, moves[i - 1]!.y) - 1e-12);
  });

  it('keeps an instrument wholly inside the part it is dropped on', () => {
    const [first] = insideMoves({ x: 0.5, y: 0.25 }, [tank], 0.125, 0.0625, 0.6);
    expect(0.5 + first!.x).toBeCloseTo(0.375, 9);
    expect(first!.y).toBeCloseTo(0, 9);
    expect(insideMoves({ x: 2, y: 0 }, [tank], 0.125, 0.0625, 0.6)).toEqual([]);
  });

  it('spots an overlap cheaply', () => {
    expect(overlapsAny([box(0, 1.2, 1, 1)], { x: 0, y: 0 }, [tank])).toBe(true);
    expect(overlapsAny([box(0, 1.25, 1, 1)], { x: 0, y: 0 }, [tank])).toBe(false);
  });
});
