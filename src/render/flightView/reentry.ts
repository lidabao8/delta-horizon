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

/**
 * Draws the flames: `glow` takes the broad soft layer (meant to be blurred), `core` the crisp flame tongues and the
 * white-hot front. Both are meant to be added (blend mode `add`).
 */
export function drawReentry(glow: Graphics, core: Graphics, pose: ReentryPose): void {
  const { flow, timeS, sizeM, seed } = pose;
  if (pose.strength <= 0.003 || pose.outline.length < 3) return;
  // 2026-12-01: sizes grow from nothing with the strength, and colours fade in on a soft curve, so the effect appears smoothly.
  const strength = pose.strength;
  const fade = strength * strength * (3 - 2 * strength);
  const points = resample(pose.outline, 40);
  // How far each point lies along the flow: the most forward is 1, the most rearward 0.
  const along = points.map((p) => p.x * flow.x + p.y * flow.y);
  const front = Math.max(...along);
  const back = Math.min(...along);
  const depth = Math.max(1e-6, front - back);
  const side = { x: -flow.y, y: flow.x };
  const wave = (i: number, rate: number) => (pose.flicker ? 0.5 + 0.5 * Math.sin(timeS * rate + i * 1.7 + seed) : 0.75);

  // The white-hot shock ahead of the leading face: a bright band hugging it, a little in front.
  const leading = points.map((p, i) => ({ p, f: (along[i]! - back) / depth })).filter((q) => q.f > 0.82);
  for (const { p, f } of leading) {
    const ahead = sizeM * 0.06 * strength;
    const x = p.x + flow.x * ahead;
    const y = p.y + flow.y * ahead;
    const r = sizeM * (0.1 + 0.12 * f) * (0.25 + 0.75 * strength);
    glow.circle(x, y, r * 2.2).fill({ color: 0xff7a26, alpha: 0.35 * fade });
    core.circle(x, y, r).fill({ color: 0xfff6dc, alpha: 0.85 * fade * (0.8 + 0.2 * wave(0, 40)) });
  }

  // Flame tongues from every point that faces the flow, streaming back past the vessel.
  points.forEach((p, i) => {
    const f = (along[i]! - back) / depth; // 1 at the front
    const facing = Math.max(0, f - 0.15) / 0.85;
    if (facing <= 0) return;
    const reach = sizeM * (0.2 + 8.4 * strength) * (0.5 + 0.5 * facing) * (0.7 + 0.5 * wave(i, 23 + (i % 5) * 3));
    const width = sizeM * (0.09 + 0.12 * facing) * (0.35 + 1 * strength);
    // Tongues fan out a little from the sides, as the flow wraps the body.
    const out = (p.x - points.reduce((sx, q) => sx + q.x, 0) / points.length) * side.x + (p.y - points.reduce((sy, q) => sy + q.y, 0) / points.length) * side.y;
    const spread = Math.sign(out) * Math.min(0.35, Math.abs(out) / sizeM) * reach * 0.25;
    const tip = { x: p.x - flow.x * reach + side.x * spread, y: p.y - flow.y * reach + side.y * spread };
    const tongue = (len: number, w: number, color: number, alpha: number, g: Graphics) => {
      const end = { x: p.x + (tip.x - p.x) * len, y: p.y + (tip.y - p.y) * len };
      g.poly([p.x + side.x * w, p.y + side.y * w, end.x, end.y, p.x - side.x * w, p.y - side.y * w]).fill({ color, alpha });
    };
    tongue(1, width * 1.6, 0xd2301a, 0.28 * fade, glow);
    tongue(0.8, width * 1.1, 0xff6a1e, 0.5 * fade * facing, core);
    tongue(0.5, width * 0.75, 0xffb43c, 0.6 * fade * facing, core);
    tongue(0.22, width * 0.5, 0xfff0c0, 0.75 * fade * facing * facing, core);
  });
}
