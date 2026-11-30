import { Graphics } from 'pixi.js';
import type { ArcView } from './arc';
import { hash01 } from './ground';
import { shade } from '../palette';

/** One cloud every this many metres along the ground (some places have none). */
const SPACING_M = 2600;
/** How fast the clouds drift with the wind, along the ground (m/s). */
const DRIFT_MS = 4;

/**
 * Clouds (Milestone LF, SFS style): flat, low-poly cumulus drifting at a few kilometres in a world's air, which a climbing
 * rocket passes through. Each is a cluster of faceted lumps with a flat base: a shaded underside and a flat bright top, no
 * gradients. Drawing only. Placed by body-fixed longitude, so they turn with the world, plus a slow drift.
 */
export class CloudLayer {
  readonly container = new Graphics();

  update(view: ArcView, radiusM: number, rotationRad: number, timeS: number, color: number | null, topAltitudeM: number): void {
    const g = this.container.clear();
    if (color === null || topAltitudeM <= 0 || view.zoom * 300 < 2) return;
    const lowM = Math.min(1500, topAltitudeM * 0.03);
    const highM = Math.min(5000, topAltitudeM * 0.1);
    const driftRad = (timeS * DRIFT_MS) / radiusM;
    const stepRad = SPACING_M / radiusM;
    const reachRad = (view.viewRadiusM + 3000) / radiusM;
    const centre = view.focusAngleRad - rotationRad - driftRad;
    const first = Math.floor((centre - reachRad) / stepRad);
    const last = Math.ceil((centre + reachRad) / stepRad);
    if (last - first > 400) return;
    const under = shade(color, 0.84);
    for (let k = first; k <= last; k += 1) {
      if (hash01(k * 3 + 1) > 0.55) continue;
      const altitudeM = lowM + (highM - lowM) * hash01(k * 3 + 2);
      const widthM = 700 + 1800 * hash01(k * 3 + 3);
      const a = rotationRad + driftRad + (k + hash01(k * 5)) * stepRad;
      const r = radiusM + altitudeM;
      const cx = view.centreX + r * Math.cos(a);
      const cy = view.centreY + r * Math.sin(a);
      if (Math.hypot(cx, cy) > view.viewRadiusM + widthM) continue;
      // The cloud's own frame: u along the ground, v up.
      const up = { x: Math.cos(a), y: Math.sin(a) };
      const along = { x: -up.y, y: up.x };
      const at = (u: number, v: number): [number, number] => [cx + along.x * u + up.x * v, cy + along.y * u + up.y * v];
      const lumps = cloudLumps(k, widthM);
      // The shaded underside: every lump, cut at the flat base.
      for (const lump of lumps) {
        const points = lumpPolygon(lump, 0, 0, at);
        if (points.length >= 6) g.poly(points).fill(under);
      }
      // The bright top: the same lumps a little smaller and higher, cut above the base band.
      const band = widthM * 0.07;
      for (const lump of lumps) {
        const points = lumpPolygon({ ...lump, r: lump.r * 0.9 }, widthM * 0.04, band, at);
        if (points.length >= 6) g.poly(points).fill(color);
      }
    }
  }
}

interface Lump {
  readonly u: number;
  readonly v: number;
  readonly r: number;
  readonly turn: number;
}

/** A cloud's lumps: one big one in the middle and smaller ones either side, all sitting on the base. */
function cloudLumps(k: number, widthM: number): Lump[] {
  const count = 3 + Math.floor(hash01(k * 11) * 3);
  const lumps: Lump[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const r = widthM * (0.2 + 0.14 * (1 - Math.abs(t)) + 0.06 * hash01(k * 13 + i));
    lumps.push({ u: t * widthM * 0.32, v: r * (0.25 + 0.3 * hash01(k * 17 + i)), r, turn: hash01(k * 19 + i) });
  }
  return lumps;
}

/** A lump as a seven-sided polygon, raised by `lift`, with everything below `cutV` cut off flat. */
function lumpPolygon(lump: Lump, lift: number, cutV: number, at: (u: number, v: number) => [number, number]): number[] {
  const sides = 7;
  const points: [number, number][] = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = ((i + lump.turn) / sides) * 2 * Math.PI;
    points.push([lump.u + lump.r * Math.cos(angle), lump.v + lift + lump.r * Math.sin(angle)]);
  }
  // Keep the part above the cut (one clipping plane).
  const kept: [number, number][] = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    const pIn = p[1] >= cutV;
    const qIn = q[1] >= cutV;
    if (pIn) kept.push(p);
    if (pIn !== qIn) {
      const t = (cutV - p[1]) / (q[1] - p[1]);
      kept.push([p[0] + (q[0] - p[0]) * t, cutV]);
    }
  }
  return kept.flatMap(([u, v]) => at(u, v));
}
