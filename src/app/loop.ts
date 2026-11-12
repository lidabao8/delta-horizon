import { FIXED_DT_S } from '../sim/constants';

/** The most real time one frame may ask the sim to catch up on. A longer gap is simply dropped. */
const MAX_CATCH_UP_S = 0.25;

export interface LoopCallbacks {
  /** Advance the game by one fixed step. */
  step(): void;
  /**
   * Draw a frame. `alpha` is how far the present moment is between the last
   * two steps (0–1), for interpolation; `frameS` is the real time since the
   * previous frame.
   */
  frame(alpha: number, frameS: number): void;
}

/**
 * Runs the game: fixed 60 Hz steps, however fast or slow frames arrive, with
 * rendering interpolated between steps. While the tab is hidden nothing
 * runs, and no time is owed when it comes back.
 */
export function startLoop(callbacks: LoopCallbacks): { stop(): void } {
  let accumulatorS = 0;
  let lastMs: number | null = null;
  let handle = 0;
  let stopped = false;

  const onFrame = (nowMs: number): void => {
    if (stopped) return;
    handle = requestAnimationFrame(onFrame);
    const frameS = lastMs === null ? 0 : (nowMs - lastMs) / 1000;
    lastMs = nowMs;

    accumulatorS += Math.min(frameS, MAX_CATCH_UP_S);
    while (accumulatorS >= FIXED_DT_S) {
      callbacks.step();
      accumulatorS -= FIXED_DT_S;
    }
    callbacks.frame(accumulatorS / FIXED_DT_S, frameS);
  };

  const onVisibility = (): void => {
    // Forget the time spent hidden, so returning does not fast-forward the game.
    lastMs = null;
    accumulatorS = 0;
  };

  document.addEventListener('visibilitychange', onVisibility);
  handle = requestAnimationFrame(onFrame);

  return {
    stop(): void {
      stopped = true;
      cancelAnimationFrame(handle);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
