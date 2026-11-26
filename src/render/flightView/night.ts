import type { Vec2 } from '../../sim/math/vec2';

/**
 * How dark it is where the camera looks (Milestone UX: day and night on the ground): 0 by day, up to 1 at midnight, from the angle
 * between straight up at the focus and the direction to the star, softened across dusk and dawn. It fades out with height (the
 * darkness only matters near the ground), and is 0 at the star itself. Pure: `toStar` is the star's direction from the body's centre.
 */
export function nightFraction(focus: Vec2, toStar: Vec2 | null, altitudeM: number, fadeAboveM: number): number {
  if (!toStar) return 0;
  const up = Math.hypot(focus.x, focus.y);
  const star = Math.hypot(toStar.x, toStar.y);
  if (up === 0 || star === 0) return 0;
  const cos = (focus.x * toStar.x + focus.y * toStar.y) / (up * star);
  // Day above +0.1 (the sun a little over the horizon), full night below −0.2.
  const t = Math.min(1, Math.max(0, (0.1 - cos) / 0.3));
  const dark = t * t * (3 - 2 * t);
  const fade = Math.min(1, Math.max(0, 1 - altitudeM / fadeAboveM));
  return dark * fade;
}
