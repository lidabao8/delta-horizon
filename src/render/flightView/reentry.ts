import type { Vec2 } from '../../sim/math/vec2';
import { isSideways, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { profile } from '../partLighting';

/**
 * A vessel's outline for the re-entry and aero effects (drawn in `flowFx.ts`), placed in the world. Drawing only.
 *
 * 2026-12-01: built from what each part looks like, not its box: every part's drawn profile (the capsule's cone, a nose cone's
 * curve, an engine's bell, a heat shield's dish; the same profiles the part lighting uses), turned the way the part lies. Thin
 * parts that would stick out as odd corners or lines (legs, antennas, struts, radiators, RCS blocks) and surface-mounted
 * parts are left out, except beams and panels placed end to end, which add their drawn strip (2026-12-19). The convex hull of those points is then resampled evenly, so the effects' edges follow it smoothly.
 */

/** The outline of a vessel's parts in its drawing frame (x across, y along, metres from the core's base). */
const hulls = new WeakMap<Assembly, Vec2[]>();

/** Parts left out of the outline: thin or flat ones, which would give the effects stray corners and lines. */
const leftOut = (part: StackPart): boolean => Boolean(part.def.overlay || part.def.leg || part.def.solar || part.def.antenna || part.def.strut || part.def.beam || part.def.radiator || part.def.rcs || part.def.launchClamp);

export function vesselOutline(assembly: Assembly): Vec2[] {
  const known = hulls.get(assembly);
  if (known) return known;
  const quads = silhouetteQuads(assembly);
  const points: Vec2[] = [];
  for (let i = 0; i < quads.length; i += 2) points.push({ x: quads[i]!, y: quads[i + 1]! });
  const hull = resampled(convexHull(points), 64);
  hulls.set(assembly, hull);
  return hull;
}

const silhouettes = new WeakMap<Assembly, Float64Array>();

/**
 * The vessel's real silhouette (2026-12-17) as four-cornered pieces in its drawing frame: every piece of every part's drawn profile
 * that the outline uses, corners in order round the piece (x, y pairs, eight numbers a piece). Unlike the convex outline it keeps
 * gaps and waists, so the shader effects (`flowShader.ts`) fit side boosters and odd shapes.
 */
export function silhouetteQuads(assembly: Assembly): Float64Array {
  const known = silhouettes.get(assembly);
  if (known) return known;
  const out: number[] = [];
  const parts = [...assembly.allParts, ...assembly.sideParts].filter((part) => !leftOut(part));
  for (const part of parts.length > 0 ? parts : [...assembly.allParts]) {
    // The part's axis in the drawing: up, down (turned end for end) or a quarter turn either way, as the part lighting has it.
    let ax = 0;
    let ay = 1;
    if (isSideways(part)) {
      ax = part.turns === 1 ? -1 : 1;
      ay = 0;
    } else if (part.reversed) ay = -1;
    const ox = -part.acrossM - (ax * part.heightM) / 2;
    const oy = part.centreM - (ay * part.heightM) / 2;
    const px = -ay;
    const py = ax;
    for (const piece of profile(part)) {
      const a0 = piece.t0 * part.heightM;
      const a1 = piece.t1 * part.heightM;
      // Round the piece: start end, one side, far end, other side.
      for (const [along, r, side] of [[a0, piece.r0, -1], [a0, piece.r0, 1], [a1, piece.r1, 1], [a1, piece.r1, -1]] as const) {
        out.push(ox + ax * along + px * r * side, oy + ay * along + py * r * side);
      }
    }
  }
  // Beams and panels (2026-12-19, the user: "draw them with the aero and reentry effects"): each adds its drawn strip, so the
  // shock, vapor and plasma wrap round panels bridging a step and trusses reaching out to side boosters.
  for (const part of assembly.overlays ?? []) {
    const corners = beamCorners(part);
    if (corners) out.push(...corners);
  }
  const quads = Float64Array.from(out);
  silhouettes.set(assembly, quads);
  return quads;
}

/**
 * The four corners of a beam or panel placed end to end, in order round its drawn strip (drawing frame, x, y pairs), as
 * `drawBeamSpan` draws it: from its middle half its span each way, half its width each side. Null for any other part.
 */
export function beamCorners(part: StackPart): number[] | null {
  if (!part.def.beam || !part.strutSpan) return null;
  const { x: sx, y: sy } = part.strutSpan;
  const length = Math.hypot(sx, sy);
  if (!(length > 1e-9)) return null;
  const cx = -part.acrossM;
  const cy = part.centreM;
  const nx = (-sy / length) * (part.diameterM / 2);
  const ny = (sx / length) * (part.diameterM / 2);
  const ax = cx - sx / 2;
  const ay = cy - sy / 2;
  const bx = cx + sx / 2;
  const by = cy + sy / 2;
  return [ax - nx, ay - ny, ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny];
}

/** A closed outline with `count` points evenly spaced along it (the same shape, finer). */
function resampled(outline: Vec2[], count: number): Vec2[] {
  if (outline.length < 3) return outline;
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
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    let t = carry;
    while (t < length) {
      out.push({ x: a.x + ((b.x - a.x) * t) / length, y: a.y + ((b.y - a.y) * t) / length });
      t += step;
    }
    carry = t - length;
  }
  return out;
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
