import { describe, expect, it } from 'vitest';
import { CameraTurn } from './cameraTurn';
import { wrapPi } from '../sim/math/angles';

const run = (turn: CameraTurn, target: number, frames: number, stiffness = 5): number[] => {
  const out: number[] = [];
  for (let i = 0; i < frames; i++) out.push(turn.update(target, 1 / 60, stiffness));
  return out;
};

describe('CameraTurn (2026-12-12)', () => {
  it('lands on the first target and after a long gap', () => {
    const turn = new CameraTurn();
    expect(turn.update(1.2, 1 / 60, 5)).toBe(1.2);
    expect(turn.update(-0.4, 1, 5)).toBe(-0.4);
  });

  it('eases in, then settles on a new target in about a second without overshoot', () => {
    const turn = new CameraTurn();
    turn.update(0, 1 / 60, 5);
    const path = run(turn, 1, 90);
    // Starts gently: the first frame moves less than the steepest frame.
    const steps = path.map((a, i) => a - (i === 0 ? 0 : path[i - 1]!));
    expect(steps[0]!).toBeLessThan(Math.max(...steps) * 0.5);
    expect(path.every((a) => a <= 1 + 1e-9)).toBe(true);
    expect(path[59]!).toBeGreaterThan(0.95);
    expect(path[89]!).toBeGreaterThan(0.99);
  });

  it('takes the short way round past half a turn', () => {
    const turn = new CameraTurn();
    turn.update(3.1, 1 / 60, 5);
    const path = run(turn, -3.1, 120);
    // From 3.1 to -3.1 the short way is up through π (0.08 rad), not down through 0 (6.2 rad): every frame moves a little.
    const steps = path.map((a, i) => Math.abs(wrapPi(a - (i === 0 ? 3.1 : path[i - 1]!))));
    expect(Math.max(...steps)).toBeLessThan(0.01);
    expect(Math.abs(Math.sin(path[119]!) - Math.sin(-3.1))).toBeLessThan(1e-3);
  });

  it('forgets its angle on reset', () => {
    const turn = new CameraTurn();
    turn.update(0, 1 / 60, 5);
    turn.reset();
    expect(turn.update(2, 1 / 60, 5)).toBe(2);
  });
});
