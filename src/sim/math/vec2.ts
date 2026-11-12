/** A 2D vector. Plain data, never mutated: every function returns a new value. */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export const VEC_ZERO: Vec2 = { x: 0, y: 0 };

export const vec = (x: number, y: number): Vec2 => ({ x, y });

export const vadd = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });

export const vsub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });

export const vscale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });

/** a + b·s, the building block of every integrator step. */
export const vaddScaled = (a: Vec2, b: Vec2, s: number): Vec2 => ({
  x: a.x + b.x * s,
  y: a.y + b.y * s,
});

export const vneg = (a: Vec2): Vec2 => ({ x: -a.x, y: -a.y });

export const vdot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;

/** The z component of a × b. Positive when b is counter-clockwise from a. */
export const vcross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;

export const vlenSq = (a: Vec2): number => a.x * a.x + a.y * a.y;

export const vlen = (a: Vec2): number => Math.hypot(a.x, a.y);

export const vdist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Unit vector along `a`. The zero vector stays zero rather than becoming NaN. */
export function vnorm(a: Vec2): Vec2 {
  const length = vlen(a);
  return length === 0 ? VEC_ZERO : { x: a.x / length, y: a.y / length };
}

/** Rotates `a` counter-clockwise by `angleRad`. */
export function vrot(a: Vec2, angleRad: number): Vec2 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}

/** `a` turned a quarter turn counter-clockwise. */
export const vperp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });

/** The vector of length `radius` at `angleRad`, counter-clockwise from +x. */
export const vpolar = (radius: number, angleRad: number): Vec2 => ({
  x: radius * Math.cos(angleRad),
  y: radius * Math.sin(angleRad),
});

/** The direction of `a`, counter-clockwise from +x, in (−π, π]. */
export const vangle = (a: Vec2): number => Math.atan2(a.y, a.x);

export const vlerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
