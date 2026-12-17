/**
 * Milestone T: how the Maw and Lantern look in the flight view (`docs/milestone-t.md` 1.7). Drawing only: nothing here changes the
 * sim.
 *
 * The Maw: its glowing disk of hot gas from 3 to 12 Schwarzschild radii, its shadow (black out to √27/2 ≈ 2.6 radii, where light
 * from behind is bent round it), a thin bright photon ring at the shadow's edge and a faint ring of bent starlight just outside it.
 * The plan asked for a lensing shader here. It is drawn with plain shapes instead, so a shader that fails to compile can never blank
 * the screen (the engine light shader is still the first suspect for that). It bends nothing: lensed images of stars or ships are
 * not drawn.
 *
 * Lantern: its two beams as faint wedges, only while time runs slowly enough to see them turn.
 *
 * The shapes are many times larger than the screen, so only the piece that can be on screen is made, in float64, then clipped to a
 * square round the view (Sutherland–Hodgman, which works for any shape clipped by a convex one). Points are relative to the camera
 * focus, as for the ground.
 */
import type { Graphics } from 'pixi.js';
import type { Body } from '../../sim/bodies/system';
import { schwarzschildRadiusM } from '../../sim/math/gravDilation';
import { beamAxisRad, pulsarOf } from '../../sim/world/pulsarBeam';
import { maxArcStep, type ArcView } from './arc';

/** The Maw's shadow radius, in Schwarzschild radii (√27 / 2). */
export const SHADOW_RADII = Math.sqrt(27) / 2;

/** The disk's bands, from the outside in: [outer edge (r_s), inner edge (r_s), colour, alpha]. The same colours as the map. */
const DISK_BANDS: readonly (readonly [number, number, number, number])[] = [
  [12, 9, 0x8a2a10, 0.25],
  [9, 6, 0xd2581c, 0.35],
  [6, 4, 0xffa040, 0.45],
  [4, 3, 0xfff0c8, 0.55],
];

const MAX_POINTS = 512;

/** The range of angles (seen from the body's centre) in which a point of the view can be: [centre angle, half width]. */
function viewAngles(view: ArcView): { readonly mid: number; readonly half: number } {
  const d = view.focusDistanceM;
  const v = view.viewRadiusM;
  return { mid: view.focusAngleRad, half: d > v ? Math.asin(v / d) : Math.PI };
}

function pushCircle(out: number[], view: ArcView, radiusM: number, from: number, to: number): void {
  const n = Math.min(MAX_POINTS, Math.max(2, Math.ceil(Math.abs(to - from) / maxArcStep(radiusM, view.zoom))));
  for (let i = 0; i <= n; i += 1) {
    const a = from + ((to - from) * i) / n;
    out.push(view.centreX + radiusM * Math.cos(a), view.centreY + radiusM * Math.sin(a));
  }
}

/** Clips a polygon (x, y pairs) to the square |x|, |y| ≤ half. */
export function clipToSquare(points: readonly number[], half: number): number[] {
  let poly = points.slice();
  const edges: readonly ((x: number, y: number) => number)[] = [
    (x) => half - x,
    (x) => x + half,
    (_x, y) => half - y,
    (_x, y) => y + half,
  ];
  for (const inside of edges) {
    if (poly.length < 6) return [];
    const out: number[] = [];
    const n = poly.length / 2;
    for (let i = 0; i < n; i += 1) {
      const ax = poly[2 * i]!;
      const ay = poly[2 * i + 1]!;
      const j = (i + 1) % n;
      const bx = poly[2 * j]!;
      const by = poly[2 * j + 1]!;
      const da = inside(ax, ay);
      const db = inside(bx, by);
      if (da >= 0) out.push(ax, ay);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
      }
    }
    poly = out;
  }
  return poly.length >= 6 ? poly : [];
}

/**
 * The on-screen piece of a ring between two circles round the body's centre (an inner radius of 0 gives a disc), clipped to the
 * view. Empty when none of it can be seen.
 */
export function ringInView(view: ArcView, innerM: number, outerM: number): number[] {
  const d = view.focusDistanceM;
  const v = view.viewRadiusM;
  if (d - v > outerM || d + v < innerM) return [];
  const { mid, half } = viewAngles(view);
  const points: number[] = [];
  pushCircle(points, view, outerM, mid - half, mid + half);
  if (innerM > 0) pushCircle(points, view, innerM, mid + half, mid - half);
  else points.push(view.centreX, view.centreY);
  return clipToSquare(points, v);
}

/** The on-screen piece of a wedge from the body's centre out to `reachM`, `halfWidthRad` either side of `axisRad`. */
export function wedgeInView(view: ArcView, axisRad: number, halfWidthRad: number, reachM: number): number[] {
  if (view.focusDistanceM - view.viewRadiusM > reachM) return [];
  const points: number[] = [view.centreX, view.centreY];
  pushCircle(points, view, reachM, axisRad - halfWidthRad, axisRad + halfWidthRad);
  return clipToSquare(points, view.viewRadiusM);
}

/**
 * Draws the Maw's disk, shadow and rings, or Lantern's beams, into `g` (cleared first). `beamsShown` is false while time runs too
 * fast to see the beams turn, or when flashing is reduced.
 */
export function drawCompactLook(g: Graphics, body: Body, view: ArcView, timeS: number, beamsShown: boolean): void {
  g.clear();
  if (!body.compact) return;
  if (body.compact.kind === 'blackHole') {
    const rs = schwarzschildRadiusM(body.mu);
    for (const [outer, inner, color, alpha] of DISK_BANDS) {
      const piece = ringInView(view, inner * rs, outer * rs);
      if (piece.length) g.poly(piece).fill({ color, alpha });
    }
    // The shadow: nothing from behind reaches the eye inside it.
    const shadow = ringInView(view, 0, SHADOW_RADII * rs);
    if (shadow.length) g.poly(shadow).fill({ color: 0x000000, alpha: 1 });
    // A faint ring of bent starlight just outside the shadow, then the photon ring on its edge (at least a pixel wide).
    const pixel = 1 / Math.max(view.zoom, 1e-30);
    const glow = ringInView(view, SHADOW_RADII * rs, SHADOW_RADII * rs * 1.08);
    if (glow.length) g.poly(glow).fill({ color: 0xdde8ff, alpha: 0.12 });
    const ring = ringInView(view, SHADOW_RADII * rs, SHADOW_RADII * rs + Math.max(pixel * 1.5, rs * 0.01));
    if (ring.length) g.poly(ring).fill({ color: 0xfff6e0, alpha: 0.8 });
    return;
  }
  const pulsar = pulsarOf(body);
  if (!pulsar || !beamsShown) return;
  const axis = beamAxisRad(body, pulsar, timeS);
  const halfWidth = pulsar.beamHalfWidthDeg * (Math.PI / 180);
  for (const side of [0, Math.PI]) {
    const wedge = wedgeInView(view, axis + side, halfWidth, pulsar.reachM);
    if (wedge.length) g.poly(wedge).fill({ color: 0xbcd4ff, alpha: 0.1 });
  }
}
