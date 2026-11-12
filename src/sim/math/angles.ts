export const TWO_PI = 2 * Math.PI;

/** Wraps an angle to (−π, π]. */
export function wrapPi(angleRad: number): number {
  const wrapped = angleRad - TWO_PI * Math.floor((angleRad + Math.PI) / TWO_PI);
  // The formula above gives [−π, π); move the one boundary value across.
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

/** Wraps an angle to [0, 2π). */
export function wrapTwoPi(angleRad: number): number {
  const wrapped = angleRad - TWO_PI * Math.floor(angleRad / TWO_PI);
  // Rounding can land a tiny negative input exactly on 2π.
  return wrapped >= TWO_PI ? 0 : wrapped;
}

/** The shortest signed turn from `fromRad` to `toRad`, in (−π, π]. Positive is counter-clockwise. */
export const angleDelta = (fromRad: number, toRad: number): number => wrapPi(toRad - fromRad);

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
