import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { isSideways, type Assembly } from '../../sim/vessel/assemble';

/**
 * Re-entry flames (Milestone LF), in the style of Spaceflight Simulator: the air rammed ahead of a fast vessel glows, and
 * flames stream back from the whole leading side of its outline: white-hot where the air hits, yellow, then orange and a
 * dim red at the tips, long and flickering, trailing behind it. Drawn from the vessel's real outline (the convex hull of its
 * parts), so the flames wrap a capsule, a long rocket lying sideways or a wide lander as they should. Drawing only.
 */

/** The outline of a vessel's parts in its drawing frame (x across, y along, metres from the core's base): a convex hull. */
const hulls = new WeakMap<Assembly, Vec2[]>();

export function vesselOutline(assembly: Assembly): Vec2[] {
  const known = hulls.get(assembly);
  if (known) return known;
  const points: Vec2[] = [];
  for (const part of [...assembly.allParts, ...assembly.sideParts]) {
    const x = -part.acrossM;
    const sideways = isSideways(part);
    const halfAcross = (sideways ? part.heightM : part.diameterM) / 2;
    const halfAlong = (sideways ? part.diameterM : part.heightM) / 2;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) points.push({ x: x + dx * halfAcross, y: part.centreM + dy * halfAlong });
  }
  const hull = convexHull(points);
  hulls.set(assembly, hull);
  return hull;
}

function convexHull(points: Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Points spaced along a closed outline, about `count` of them. */
function resample(outline: readonly Vec2[], count: number): Vec2[] {
  let perimeter = 0;
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const step = perimeter / count;
  const out: Vec2[] = [];
  let carry = 0;
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i]!;
    const b = outline[(i + 1) % outline.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let t = carry;
    while (t < len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len });
      t += step;
    }
    carry = t - len;
  }
  return out;
}

export interface ReentryPose {
  /** The vessel's outline already placed in world metres (relative to the camera focus). */
  readonly outline: readonly Vec2[];
  /** Unit vector of the vessel's motion through the air. */
  readonly flow: Vec2;
  /** 0–1: how fierce. */
  readonly strength: number;
  readonly timeS: number;
  /** Rough size of the vessel (m). */
  readonly sizeM: number;
  readonly flicker: boolean;
  /** A per-vessel number so two vessels do not flicker together. */
  readonly seed: number;
}

/** Places a vessel's outline in the world: drawing frame (x across, y along) to world metres around the camera focus. */
export function placeOutline(outline: readonly Vec2[], centre: Vec2, angleRad: number, comAcrossM: number, comM: number): Vec2[] {
  const theta = angleRad - Math.PI / 2;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return outline.map((p) => {
    const x = p.x + comAcrossM;
    const y = p.y - comM;
    return { x: centre.x + x * c - y * s, y: centre.y + x * s + y * c };
  });
}

/** Mixes two colours, 0 gives `a` and 1 gives `b`. */
function mix(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The plasma's colour from the hot front (0) to the cool tail (1): white, yellow, orange, a deep red. */
function plasmaColour(t: number): number {
  if (t < 0.18) return mix(0xfff8e8, 0xffd27a, t / 0.18);
  if (t < 0.45) return mix(0xffd27a, 0xff7a24, (t - 0.18) / 0.27);
  return mix(0xff7a24, 0xa8200e, (t - 0.45) / 0.55);
}

/**
 * Draws re-entry plasma (2026-12-01: soft, no flat flame polygons): `glow` takes the broad sheath and the long wake (meant to be
 * heavily blurred), `core` the bright skin of hot air hugging the leading face (lightly blurred). Everything is built from
 * overlapping round blobs, so after blurring and adding it reads as glowing gas, as in KSP and SFS: white where the air hits,
 * streaming back yellow, orange and red, wavering, and wrapping the sides of the vessel.
 */
export function drawReentry(glow: Graphics, core: Graphics, pose: ReentryPose): void {
  const { flow, timeS, sizeM, seed } = pose;
  if (pose.strength <= 0.003 || pose.outline.length < 3) return;
  const strength = pose.strength;
  const fade = Math.sqrt(strength * strength * (3 - 2 * strength));
  const points = resample(pose.outline, 36);
  const along = points.map((p) => p.x * flow.x + p.y * flow.y);
  const front = Math.max(...along);
  const back = Math.min(...along);
  const depth = Math.max(1e-6, front - back);
  const side = { x: -flow.y, y: flow.x };
  const centre = { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
  const across = points.map((p) => (p.x - centre.x) * side.x + (p.y - centre.y) * side.y);
  const halfWidth = Math.max(sizeM * 0.2, Math.max(...across.map(Math.abs)));
  const wave = (rate: number, phase: number) => (pose.flicker ? Math.sin(timeS * rate + phase + seed) : 0);

  // The hot skin: a bright band of overlapping blobs just ahead of every face turned into the flow.
  points.forEach((p, i) => {
    const f = (along[i]! - back) / depth; // 1 at the front
    if (f < 0.55) return;
    const facing = (f - 0.55) / 0.45;
    const r = sizeM * (0.05 + 0.08 * facing) * (0.4 + 0.6 * strength);
    const ahead = sizeM * 0.05 * strength * facing;
    const x = p.x + flow.x * ahead;
    const y = p.y + flow.y * ahead;
    core.circle(x, y, r).fill({ color: mix(0xffb050, 0xfffaf0, facing), alpha: 0.85 * fade * (0.5 + 0.5 * facing) });
    glow.circle(x, y, r * 3).fill({ color: 0xff8a30, alpha: 0.32 * fade * facing });
  });

  // The sheath: from each face turned into the flow, a stream of blobs swept back along the body, widening and cooling.
  const streams = 14;
  for (let k = 0; k < streams; k += 1) {
    const i = Math.floor((k / streams) * points.length);
    const p = points[i]!;
    const f = (along[i]! - back) / depth;
    if (f < 0.25) continue;
    const facing = (f - 0.25) / 0.75;
    const out = Math.sign(across[i]!) || 1;
    const reach = sizeM * (0.6 + 5.5 * strength) * (0.55 + 0.45 * facing) * (1 + 0.12 * wave(9 + k, k * 1.3));
    const steps = 9;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      // Swept back, bowing out past the widest part and back in behind it, with a slow waver.
      const bow = halfWidth * 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * out + sizeM * 0.06 * wave(5 + k * 0.7, t * 4 + k) * t;
      const x = p.x - flow.x * reach * t + side.x * bow;
      const y = p.y - flow.y * reach * t + side.y * bow;
      const r = sizeM * (0.07 + 0.22 * t) * (0.45 + 0.55 * strength);
      glow.circle(x, y, r).fill({ color: plasmaColour(t * 0.85 + (1 - facing) * 0.15), alpha: 0.42 * fade * (1 - t) ** 1.3 * (0.5 + 0.5 * facing) });
    }
  }

  // The wake: a long, soft, cooling trail closing in behind the vessel.
  const tail = { x: centre.x - flow.x * depth * 0.5, y: centre.y - flow.y * depth * 0.5 };
  const wakeLength = sizeM * (1 + 9 * strength);
  const wakeSteps = 14;
  for (let s = 1; s <= wakeSteps; s += 1) {
    const t = s / wakeSteps;
    const sway = sizeM * 0.12 * wave(3.1, t * 5) * t;
    const x = tail.x - flow.x * wakeLength * t + side.x * sway;
    const y = tail.y - flow.y * wakeLength * t + side.y * sway;
    const r = (halfWidth * (1.1 - 0.55 * t) + sizeM * 0.1) * (0.5 + 0.5 * strength);
    glow.circle(x, y, r).fill({ color: plasmaColour(0.35 + 0.65 * t), alpha: 0.3 * fade * (1 - t) ** 1.6 });
  }
}
