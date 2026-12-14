/**
 * 2026-12-13 (the user: "cutting throttle or maxing throttle shouldn't instantly create the exhaust or make it disappear; it
 * should quickly grow, or shrink from the nozzle to the tail"): the flame drawn follows the engine's output with a short lag.
 *
 * - Opening the throttle, `shown` eases up to the output, so the flame grows out of the nozzle toward its tail.
 * - Lowering it, `shown` eases down, so the flame draws back toward the nozzle.
 * - Cutting it (output 0), the flame lets go of the nozzle: `detach` runs 0 → 1, its near end drifts down the flame toward the
 *   tail and it fades, so the last gas leaves rounded, not cut off flat. At 1 the flame is gone.
 *
 * Drawing only: the sim's thrust still changes at once.
 */
export interface PlumeEase {
  /** The output the flame is drawn at, 0–1. */
  readonly shown: number;
  /** 0 attached to the nozzle, 1 fully gone (only after a cut). */
  readonly detach: number;
}

/** Per second, in the exponential approach: about 95% of the way in a quarter second growing, a fifth of a second shrinking. */
const GROW_RATE = 12;
const SHRINK_RATE = 15;
/** A cut flame leaves the nozzle and fades in this long (s). */
export const DETACH_S = 0.28;

export function stepPlumeEase(previous: PlumeEase | undefined, output: number, dtS: number): PlumeEase {
  const target = Math.min(1, Math.max(0, output));
  if (!previous) return { shown: 0, detach: 0 };
  // A long gap (a hidden tab, a jump) lands on the end state.
  if (!(dtS > 0)) return previous;
  if (dtS > 0.5) return target > 0 ? { shown: target, detach: 0 } : { shown: 0, detach: 1 };
  if (target > 0) {
    const rate = target > previous.shown ? GROW_RATE : SHRINK_RATE;
    // Relit during a cut: the flame starts again from the nozzle.
    const shown = previous.detach > 0 ? previous.shown * (1 - previous.detach) : previous.shown;
    return { shown: approach(shown, target, rate, dtS), detach: 0 };
  }
  // Cut: hold the flame's size (it shrinks a little) while it drifts off the nozzle and fades.
  return { shown: previous.shown * Math.exp(-3 * dtS), detach: Math.min(1, previous.detach + dtS / DETACH_S) };
}

const approach = (from: number, to: number, rate: number, dtS: number): number => {
  const next = to + (from - to) * Math.exp(-rate * dtS);
  return Math.abs(next - to) < 1e-3 ? to : next;
};

/** Whether a flame is still drawn at all. */
export const plumeVisible = (ease: PlumeEase): boolean => ease.detach < 1 && ease.shown > 1e-3;
