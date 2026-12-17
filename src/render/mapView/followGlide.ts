import type { Vec2 } from '../../sim/math/vec2';

/**
 * 2026-12-17 (the user: "In map view, can right click to have camera follow a ship or a planet"): the view's slide onto
 * a newly followed body or vessel. The view's offset from what it follows (in screen pixels) goes to nothing through a
 * critically damped spring: it starts from rest, speeds up, then settles with no overshoot, in about 0.6 s.
 */
export interface FollowGlide {
  /** Offset of the view centre from what it follows (px, y up like the map's metres, scaled by the zoom). */
  readonly offsetPx: Vec2;
  /** How fast that offset is changing (px per second). */
  readonly velocityPx: Vec2;
}

/** The spring's angular frequency (per second); about 0.6 s to settle within a few percent. */
export const FOLLOW_GLIDE_OMEGA = 9;

/** Below this offset (px) and speed (px/s) the glide is over and the view sits exactly on what it follows. */
const SETTLED_PX = 0.3;
const SETTLED_SPEED_PX = 2;

/**
 * One step of the glide (exact for a critically damped spring, so a long frame cannot overshoot). Null when it has
 * settled: the offset is then exactly zero.
 */
export function stepFollowGlide(glide: FollowGlide, dtS: number, omega = FOLLOW_GLIDE_OMEGA): FollowGlide | null {
  const decay = Math.exp(-omega * Math.max(0, dtS));
  const axis = (x: number, v: number): [number, number] => {
    const k = (v + omega * x) * dtS;
    return [(x + k) * decay, (v - omega * k) * decay];
  };
  const [x, vx] = axis(glide.offsetPx.x, glide.velocityPx.x);
  const [y, vy] = axis(glide.offsetPx.y, glide.velocityPx.y);
  if (Math.hypot(x, y) < SETTLED_PX && Math.hypot(vx, vy) < SETTLED_SPEED_PX) return null;
  return { offsetPx: { x, y }, velocityPx: { x: vx, y: vy } };
}
