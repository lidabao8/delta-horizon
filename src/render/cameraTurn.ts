import { wrapPi } from '../sim/math/angles';

/**
 * 2026-12-12: the flight camera's turn, eased with a little inertia. A critically damped spring follows the angle the
 * camera should have (the horizon, the nose or north), so a change starts gently, speeds up and settles without overshoot,
 * instead of snapping. Drawing only: nothing in the sim reads it.
 */
export class CameraTurn {
  private angleRad: number | null = null;
  private rateRadS = 0;

  /**
   * Moves the eased angle toward `targetRad` over `dtS` seconds and returns it. `stiffness` (per second) sets how quickly
   * it catches up: it settles in about 5 / stiffness seconds. A first call, or one after a long gap, lands on the target.
   */
  update(targetRad: number, dtS: number, stiffness: number): number {
    if (this.angleRad === null || !(dtS > 0) || dtS > 0.25) {
      this.angleRad = targetRad;
      this.rateRadS = 0;
      return targetRad;
    }
    // The exact solution of a critically damped spring over the step, measured from the target (the short way round).
    const offset = wrapPi(this.angleRad - targetRad);
    const decay = Math.exp(-stiffness * dtS);
    const push = (this.rateRadS + stiffness * offset) * dtS;
    const nextOffset = (offset + push) * decay;
    this.rateRadS = (this.rateRadS - stiffness * push) * decay;
    this.angleRad = targetRad + nextOffset;
    return this.angleRad;
  }

  /** Forgets the eased angle: the next update lands on its target (a new flight, a jump). */
  reset(): void {
    this.angleRad = null;
    this.rateRadS = 0;
  }
}
