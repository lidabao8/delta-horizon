import { Container, Graphics, GraphicsContext, type FillGradient } from 'pixi.js';
import { mixColor, nightShade } from './planetShape';
import { laidRamp, makeRamp, rampMatrix, sampledStops } from './smoothShade';

/**
 * A world's clouds (Milestone LF, SFS style): flat low-poly cumulus at fixed body-fixed longitudes, drifting slowly. The same
 * clouds at every zoom. Close up the flight view draws the few in sight each frame; from farther out the whole ring is drawn
 * from geometry made once (in slices round the world, each tinted for dusk and night where it is), in the flight view and
 * on the map alike. Drawing only.
 */

/** About one cloud spot every this many metres round the world (some have none). */
export const CLOUD_SPACING_M = 2600;
/** How fast the clouds drift with the wind (m/s). */
export const CLOUD_DRIFT_MS = 4;
/** The ring is made in this many slices, each tinted on its own. */
export const CLOUD_SECTORS = 64;

export interface CloudSpot {
  /** Body-fixed longitude before drift (rad). */
  readonly lonRad: number;
  readonly altitudeM: number;
  readonly widthM: number;
  readonly index: number;
}

function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** How many cloud spots round a world: a whole number, so the ring closes. */
export const cloudPeriod = (radiusM: number): number => Math.max(8, Math.round((2 * Math.PI * radiusM) / CLOUD_SPACING_M));

/** The cloud at spot `k` (any integer, wrapped round the world), or null where there is none. */
export function cloudAt(k: number, radiusM: number, topAltitudeM: number): CloudSpot | null {
  const period = cloudPeriod(radiusM);
  const i = ((k % period) + period) % period;
  if (hash01(i * 3 + 1) > 0.55) return null;
  const lowM = Math.min(1500, topAltitudeM * 0.03);
  const highM = Math.min(5000, topAltitudeM * 0.1);
  return {
    lonRad: ((k + hash01(i * 5)) * 2 * Math.PI) / period,
    altitudeM: lowM + (highM - lowM) * hash01(i * 3 + 2),
    widthM: 700 + 1800 * hash01(i * 3 + 3),
    index: i,
  };
}

/** The drift so far (rad), added to every cloud's longitude. */
export const cloudDriftRad = (timeS: number, radiusM: number): number => (timeS * CLOUD_DRIFT_MS) / radiusM;

interface Lump {
  readonly u: number;
  readonly v: number;
  readonly r: number;
  readonly turn: number;
}

function lumps(index: number, widthM: number): Lump[] {
  const count = 3 + Math.floor(hash01(index * 11) * 3);
  const out: Lump[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = (i / (count - 1)) * 2 - 1;
    const r = widthM * (0.2 + 0.14 * (1 - Math.abs(t)) + 0.06 * hash01(index * 13 + i));
    out.push({ u: t * widthM * 0.32, v: r * (0.25 + 0.3 * hash01(index * 17 + i)), r, turn: hash01(index * 19 + i) });
  }
  return out;
}

/** A lump as a seven-sided polygon, raised by `lift`, cut flat below `cutV`. */
function lumpPolygon(lump: Lump, lift: number, cutV: number, at: (u: number, v: number) => [number, number]): number[] {
  const sides = 7;
  const points: [number, number][] = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = ((i + lump.turn) / sides) * 2 * Math.PI;
    points.push([lump.u + lump.r * Math.cos(angle), lump.v + lift + lump.r * Math.sin(angle)]);
  }
  const kept: [number, number][] = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    const pIn = p[1] >= cutV;
    const qIn = q[1] >= cutV;
    if (pIn) kept.push(p);
    if (pIn !== qIn) kept.push([p[0] + (q[0] - p[0]) * ((cutV - p[1]) / (q[1] - p[1])), cutV]);
  }
  return kept.length >= 3 ? kept.flatMap(([u, v]) => at(u, v)) : [];
}

/** The shaded underside's brightness against the top's. */
const UNDER = 0.84;

/**
 * Draws one cloud standing on the world at angle `a` (rad, in the drawing's axes, y up) around centre (cx, cy): a shaded
 * underside and a bright top, in `top` and `under` colours.
 */
export function drawCloud(g: Graphics | GraphicsContext, cloud: CloudSpot, cx: number, cy: number, radiusM: number, a: number, top: number, under: number): void {
  const r = radiusM + cloud.altitudeM;
  const ox = cx + r * Math.cos(a);
  const oy = cy + r * Math.sin(a);
  const up = { x: Math.cos(a), y: Math.sin(a) };
  const along = { x: -up.y, y: up.x };
  const at = (u: number, v: number): [number, number] => [ox + along.x * u + up.x * v, oy + along.y * u + up.y * v];
  const shape = lumps(cloud.index, cloud.widthM);
  for (const lump of shape) {
    const points = lumpPolygon(lump, 0, 0, at);
    if (points.length) g.poly(points).fill(under);
  }
  const band = cloud.widthM * 0.07;
  for (const lump of shape) {
    const points = lumpPolygon({ ...lump, r: lump.r * 0.9 }, cloud.widthM * 0.04, band, at);
    if (points.length) g.poly(points).fill(top);
  }
}

/** A colour scaled channel by channel (a tint). */
export function multiplyColor(a: number, b: number): number {
  const ch = (shift: number) => Math.round((((a >> shift) & 255) * ((b >> shift) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** A cloud's colour where it stands: its world's cloud colour, pink at dusk, grey-blue at night. `angleRad` and `sunRad` in the same axes. */
export function cloudTint(color: number, angleRad: number, sunRad: number | undefined): number {
  if (sunRad === undefined) return color;
  const { duskMix, nightMix } = cloudShadeMix(Math.cos(angleRad - sunRad));
  return mixColor(mixColor(color, DUSK_PINK, duskMix), NIGHT_BLUE, nightMix);
}

const DUSK_PINK = 0xffa88a;
const NIGHT_BLUE = 0x3a4568;

/** How far a cloud's colour is mixed toward dusk pink, then toward night blue, where the star stands at `cosSun`. */
export function cloudShadeMix(cosSun: number): { duskMix: number; nightMix: number } {
  const dark = nightShade(cosSun);
  return { duskMix: 0.7 * Math.sin(Math.PI * Math.min(1, dark * 1.15)), nightMix: dark };
}

/**
 * The two mixes of `cloudTint` as one see-through colour laid over the cloud (2026-12-13, the user: smooth gradients, not
 * steps): mixing toward pink by a, then toward blue by b, is the same as laying one colour over it at 1 − (1 − a)(1 − b).
 */
export function cloudShadeOverlay(cosSun: number): { color: number; alpha: number } {
  const { duskMix: a, nightMix: b } = cloudShadeMix(cosSun);
  const alpha = 1 - (1 - a) * (1 - b);
  if (alpha <= 1e-9) return { color: DUSK_PINK, alpha: 0 };
  const wPink = (a * (1 - b)) / alpha;
  const ch = (shift: number) => Math.round(((DUSK_PINK >> shift) & 255) * wPink + ((NIGHT_BLUE >> shift) & 255) * (1 - wPink));
  return { color: (ch(16) << 16) | (ch(8) << 8) | ch(0), alpha };
}

/** Where dusk begins and night is full on the clouds, as the cosine of the angle from the star. */
const SHADE_FROM_COS = 0.1;
const SHADE_TO_COS = -0.2;
let shadeRamp: FillGradient | null | undefined;

function cloudShadeRamp(): FillGradient | null {
  if (shadeRamp === undefined) shadeRamp = makeRamp(sampledStops(32, (t) => cloudShadeOverlay(SHADE_FROM_COS + (SHADE_TO_COS - SHADE_FROM_COS) * t)));
  return shadeRamp;
}

/**
 * A world's whole ring of clouds, drawn from the geometry made once (`cloudRing`). Its container's own frame is the
 * world's, turned: y up, body-fixed longitude 0 along +x. Dusk and night are one smooth ramp laid over the clouds alone
 * (masked by a second copy of their shapes), so the colour changes smoothly from cloud to cloud and not in slices; where
 * no ramp can be made, each slice is tinted as a whole.
 */
export class CloudRingView {
  readonly container = new Container();
  private readonly slices: Graphics[];
  private readonly shade = new Graphics();
  private readonly shapes = new Container();

  constructor(key: string, private readonly radiusM: number, topAltitudeM: number) {
    const contexts = cloudRing(key, radiusM, topAltitudeM);
    this.slices = contexts.map((context) => new Graphics(context));
    this.container.addChild(...this.slices);
    this.reachM = radiusM + Math.min(5000, topAltitudeM * 0.1) + 4000;
    if (cloudShadeRamp()) {
      for (const context of contexts) this.shapes.addChild(new Graphics(context));
      this.container.addChild(this.shapes, this.shade);
      this.shade.mask = this.shapes;
    }
  }

  private readonly reachM: number;

  /**
   * 2026-12-13 (the user: "still low fps when zooming in on map"): shows only the slices (and their mask shapes) that fall in
   * the world's wedge `arc` (radians in the world's axes, from its centre) when only a piece of the world is on screen; null
   * shows the whole ring. `turnRad` as for `tint`.
   */
  cull(arc: { readonly fromRad: number; readonly toRad: number } | null, turnRad: number): void {
    const shapes = this.shapes.children;
    const half = Math.PI / CLOUD_SECTORS;
    const mid = arc ? (arc.fromRad + arc.toRad) / 2 : 0;
    const reach = arc ? Math.abs(arc.toRad - arc.fromRad) / 2 + half * 2 : 0;
    this.slices.forEach((slice, s) => {
      let shown = true;
      if (arc) {
        const centre = turnRad + ((s + 0.5) / CLOUD_SECTORS) * 2 * Math.PI;
        const off = Math.abs(Math.atan2(Math.sin(centre - mid), Math.cos(centre - mid)));
        shown = off <= reach;
      }
      slice.visible = shown;
      const shape = shapes[s];
      if (shape) shape.visible = shown;
    });
  }

  /** Colours the clouds: `turnRad` is how far the ring is turned, `sunRad` the star's direction (both in the world's axes). */
  tint(color: number, turnRad: number, sunRad: number | undefined): void {
    const ramp = cloudShadeRamp();
    this.shade.clear();
    if (!ramp || sunRad === undefined) {
      this.slices.forEach((slice, s) => {
        slice.tint = cloudTint(color, turnRad + ((s + 0.5) / CLOUD_SECTORS) * 2 * Math.PI, sunRad);
      });
      return;
    }
    for (const slice of this.slices) slice.tint = color;
    // The star's direction in the ring's own frame.
    const sx = Math.cos(sunRad - turnRad);
    const sy = Math.sin(sunRad - turnRad);
    const points: number[] = [];
    for (let i = 0; i < 96; i += 1) {
      const a = (i / 96) * 2 * Math.PI;
      points.push(this.reachM * Math.cos(a), this.reachM * Math.sin(a));
    }
    const R = this.radiusM;
    this.shade.poly(points).fill(laidRamp(ramp, rampMatrix(sx * SHADE_FROM_COS * R, sy * SHADE_FROM_COS * R, -sx, -sy, (SHADE_FROM_COS - SHADE_TO_COS) * R)));
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

const rings = new Map<string, GraphicsContext[]>();

/**
 * The whole ring of a world's clouds, made once, in slices: each a context in the world's own frame (centre at the origin,
 * y up, body-fixed longitude 0 along +x, before drift), drawn white and grey so a tint gives its colour.
 */
export function cloudRing(key: string, radiusM: number, topAltitudeM: number): GraphicsContext[] {
  const known = rings.get(key);
  if (known) return known;
  const sectors = Array.from({ length: CLOUD_SECTORS }, () => new GraphicsContext());
  const period = cloudPeriod(radiusM);
  const underGrey = Math.round(255 * UNDER);
  const under = (underGrey << 16) | (underGrey << 8) | underGrey;
  for (let k = 0; k < period; k += 1) {
    const cloud = cloudAt(k, radiusM, topAltitudeM);
    if (!cloud) continue;
    const sector = Math.floor((cloud.lonRad / (2 * Math.PI)) * CLOUD_SECTORS) % CLOUD_SECTORS;
    drawCloud(sectors[sector]!, cloud, 0, 0, radiusM, cloud.lonRad, 0xffffff, under);
  }
  rings.set(key, sectors);
  return sectors;
}

/** The underside colour for a top colour. */
export const underColor = (top: number): number => multiplyColor(top, (Math.round(255 * UNDER) << 16) | (Math.round(255 * UNDER) << 8) | Math.round(255 * UNDER));
