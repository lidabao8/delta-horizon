/**
 * A slight turn of each world's face for the look (2026-12-12, the user: "for all planets make a slight spinning animation
 * while keeping the design consistent"). The sim's own day is far too slow to see, so the face shapes (rocky plates, veins
 * and craters; a gas giant's band ripples, storm and wisps) get an extra turn in the world's own direction while the world
 * is seen whole. The turn slows to a stop as the world grows on screen and is held there, so close up nothing slides under
 * a rocket and zooming in or out never moves a shape: at any moment the face is the same at every zoom. Terrain, seas, the
 * launch site and every vessel keep the sim's angle. Drawing only, on real (not sim) time, so time warp does not speed it.
 */

/** How fast a face turns when the world is small on screen (rad per real second): about one turn in 3.5 minutes. */
export const FACE_SPIN_RAD_S = 0.03;
/**
 * Rocky worlds turn their face at this share of that speed (2026-12-13, the user: "Rocky planets rotate slower"): about one
 * turn in 10.5 minutes. Gas giants keep the full speed for their drifting bands.
 */
export const ROCKY_SPIN_SHARE = 1 / 3;
/** At or below this radius on screen (px) the face turns at full speed. */
export const SPIN_FULL_PX = 250;
/** At or above this radius on screen (px) the face is still. */
export const SPIN_STILL_PX = 900;
/** A longer gap than this (a hidden tab, a pause, a scene change) counts as this long. */
const MAX_STEP_S = 0.25;

export interface SpinState {
  readonly angleRad: number;
  readonly lastS: number;
  readonly lastRotationRad: number;
  /** +1 counter-clockwise (y up), −1 clockwise: the way the sim turns the world, learned from its angle. */
  readonly sign: number;
}

/** The share of full speed at a radius on screen: 1 when small, easing to 0 when large. */
export function spinShare(radiusPx: number): number {
  const t = Math.min(1, Math.max(0, (radiusPx - SPIN_FULL_PX) / (SPIN_STILL_PX - SPIN_FULL_PX)));
  return 1 - t * t * (3 - 2 * t);
}

/** The next state, `nowS` real seconds on, with the world `radiusPx` on screen and turned `rotationRad` by the sim. */
export function advanceSpin(state: SpinState | undefined, nowS: number, rotationRad: number, radiusPx: number): SpinState {
  if (!state) return { angleRad: 0, lastS: nowS, lastRotationRad: rotationRad, sign: 1 };
  let turned = rotationRad - state.lastRotationRad;
  turned -= 2 * Math.PI * Math.round(turned / (2 * Math.PI));
  const sign = Math.abs(turned) > 1e-12 ? Math.sign(turned) : state.sign;
  const dt = Math.min(MAX_STEP_S, Math.max(0, nowS - state.lastS));
  const angle = (state.angleRad + sign * FACE_SPIN_RAD_S * spinShare(radiusPx) * dt) % (2 * Math.PI);
  return { angleRad: angle, lastS: nowS, lastRotationRad: rotationRad, sign };
}

const states = new Map<string, SpinState>();
let clock: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

/** The extra turn of a world's face now (rad), shared by the map and the flight view so both draw the same face. */
export function faceSpinRad(bodyId: string, rotationRad: number, radiusPx: number): number {
  const next = advanceSpin(states.get(bodyId), clock(), rotationRad, radiusPx);
  states.set(bodyId, next);
  return next.angleRad;
}

/** Tests only: a fixed clock, and a clean slate. */
export function setSpinClockForTests(fn: (() => number) | null): void {
  clock = fn ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
  states.clear();
}
