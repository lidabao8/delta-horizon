/**
 * The wait between touchdown and the landed summary, so the vessel is
 * seen to settle (an app setting, not the sim's tuning: the sim's `landed`
 * event and its timing do not change). A key press or a lift-off in that
 * time cancels the summary; a crash is never delayed.
 */

/** Seconds of real time between touchdown and the landed summary (1.5 until 2026-11-20; lengthened at the user's request). */
export const TOUCHDOWN_PAUSE_S = 2.8;

export interface TouchdownPause<T> {
  /** The landing waiting to be shown, or null. */
  readonly pending: T | null;
  readonly waitedS: number;
}

export const noTouchdown = <T>(): TouchdownPause<T> => ({ pending: null, waitedS: 0 });

/** A landing happened: start waiting. */
export const touchedDown = <T>(landing: T): TouchdownPause<T> => ({ pending: landing, waitedS: 0 });

/** What happened during a stretch of real time while waiting. */
export interface WhileWaiting {
  /** The player pressed a key. */
  readonly keyPressed: boolean;
  /** The flown vessel is still standing on the ground. */
  readonly onGround: boolean;
  /** The flown vessel was destroyed (its own panel shows at once). */
  readonly crashed: boolean;
}

/** Moves the wait on by `realS`; `show` is the landing to show now, if its time has come. */
export function waitAfterTouchdown<T>(
  state: TouchdownPause<T>,
  realS: number,
  happened: WhileWaiting,
  pauseS = TOUCHDOWN_PAUSE_S,
): { state: TouchdownPause<T>; show: T | null } {
  if (state.pending === null) return { state, show: null };
  if (happened.keyPressed || !happened.onGround || happened.crashed) return { state: noTouchdown(), show: null };
  const waitedS = state.waitedS + realS;
  if (waitedS >= pauseS) return { state: noTouchdown(), show: state.pending };
  return { state: { pending: state.pending, waitedS }, show: null };
}
