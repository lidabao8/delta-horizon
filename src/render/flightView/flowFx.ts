import { FillGradient, type Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';

/**
 * Re-entry and aero effects in the style of Spaceflight Simulator (2026-12-01, third pass), drawing only. Everything is drawn in
 * the **flow frame**: x runs downstream (away from where the air comes from), y across it, origin at the vessel's centre. The
 * caller places each vessel's graphics at the centre turned to the flow, so one gradient running along x (made once, then reused)
 * colours every shape: bright at the leading face, fading out downstream. No circles: smooth swept shapes and long rays, blurred by
 * the layers they sit on.
 *
 * Re-entry: a glowing envelope swept back from the vessel's silhouette, lighter rays streaming through it, a white-hot rim on the
 * leading face, and a few sparks flying off. Its colours run white, orange, then pink and violet downstream: the purple tint of
 * KSP's Firefly mod. Aero: the same shapes in translucent white, a vapor shell near Mach 1, a faint shock envelope from the nose
 * when supersonic, and thin rays when the air pushes hard.
 */

/** A vessel's outline turned into the flow frame. */
export interface FlowShape {
  /** Outline points: x downstream, y across. */
  readonly points: readonly Vec2[];
  /** Most upstream x (the leading face) and most downstream x. */
  readonly front: number;
  readonly back: number;
  /** Middle and half-width across the flow. */
  readonly midY: number;
  readonly halfWidth: number;
  /** Rough size of the vessel (m). */
  readonly sizeM: number;
}

/** The outline (already placed around the vessel's centre, in world metres) in the flow frame for flow direction `flow`. */
export function flowShape(outline: readonly Vec2[], centre: Vec2, flow: Vec2, sizeM: number): FlowShape {
  const points = outline.map((p) => {
    const dx = p.x - centre.x;
    const dy = p.y - centre.y;
    // Downstream is against the flow of the vessel through the air: −flow. Across is the frame's y once turned by
    // `flowRotation`: (flow.y, −flow.x).
    return { x: -(dx * flow.x + dy * flow.y), y: dx * flow.y - dy * flow.x };
  });
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { points, front: Math.min(...xs), back: Math.max(...xs), midY: (minY + maxY) / 2, halfWidth: Math.max(0.2, (maxY - minY) / 2), sizeM };
}

/** The rotation that turns the flow frame into the world (its x axis along −flow). */
export const flowRotation = (flow: Vec2): number => Math.atan2(-flow.y, -flow.x);

type Stop = readonly [offset: number, color: string];
const cache = new Map<string, FillGradient>();
/** A gradient along the shape's own x (local texture space): made once per name and reused every frame. */
function along(name: string, stops: readonly Stop[]): FillGradient {
  let gradient = cache.get(name);
  if (!gradient) {
    gradient = new FillGradient({ type: 'linear', start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 }, textureSpace: 'local', colorStops: stops.map(([offset, color]) => ({ offset, color })) });
    cache.set(name, gradient);
  }
  return gradient;
}

const PLASMA_ENVELOPE: readonly Stop[] = [
  [0, 'rgba(255,236,200,0.95)'],
  [0.08, 'rgba(255,150,70,0.85)'],
  [0.3, 'rgba(255,90,120,0.55)'],
  [0.6, 'rgba(170,70,230,0.3)'],
  [1, 'rgba(90,60,200,0)'],
];
const PLASMA_RAY: readonly Stop[] = [
  [0, 'rgba(255,245,230,0.9)'],
  [0.25, 'rgba(255,170,200,0.55)'],
  [0.7, 'rgba(190,120,255,0.2)'],
  [1, 'rgba(160,110,255,0)'],
];
const SPARK: readonly Stop[] = [
  [0, 'rgba(255,255,255,0)'],
  [0.6, 'rgba(255,240,230,0.9)'],
  [1, 'rgba(255,255,255,0)'],
];
const AIR_ENVELOPE: readonly Stop[] = [
  [0, 'rgba(255,255,255,0.7)'],
  [0.25, 'rgba(235,242,255,0.35)'],
  [1, 'rgba(220,232,255,0)'],
];
const AIR_RAY: readonly Stop[] = [
  [0, 'rgba(255,255,255,0.8)'],
  [0.4, 'rgba(240,246,255,0.3)'],
  [1, 'rgba(240,246,255,0)'],
];

/** The leading face: outline points in the front part of the shape, ordered across the flow. */
function leadingFace(shape: FlowShape, depthFraction: number): Vec2[] {
  const limit = shape.front + (shape.back - shape.front) * depthFraction + 0.05;
  return shape.points.filter((p) => p.x <= limit).sort((a, b) => a.y - b.y);
}

/** A cheap repeatable value in [0, 1) for blob `n`, so shapes waver but do not jump about. */
const hash = (n: number): number => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

/** A long thin ray from (x, y) downstream: a slim quad, widest at its root. */
function ray(g: Graphics, x: number, y: number, length: number, width: number, drift: number, fill: FillGradient, alpha: number): void {
  g.poly([x, y - width / 2, x + length, y + drift - width * 0.15, x + length, y + drift + width * 0.15, x, y + width / 2]).fill({ fill, alpha });
}

export interface ReentryFx {
  readonly strength: number;
  readonly timeS: number;
  readonly flicker: boolean;
  readonly seed: number;
}

/** Re-entry plasma: `glow` is blurred heavily and added, `core` lightly blurred and added. */
export function drawReentryFx(glow: Graphics, core: Graphics, shape: FlowShape, fx: ReentryFx): void {
  const s = Math.min(1, Math.max(0, fx.strength));
  if (s <= 0.003 || shape.points.length < 3) return;
  const fade = Math.min(1, 1.4 * Math.sqrt(s));
  const wave = (rate: number, phase: number): number => (fx.flicker ? Math.sin(fx.timeS * rate + phase + fx.seed) : 0);
  const face = leadingFace(shape, 0.35);
  if (face.length < 2) return;
  const length = shape.sizeM * (1.2 + 7 * s) * (1 + 0.04 * wave(7, 0));
  const spread = 1.15 + 0.55 * s;

  // The envelope: the leading face, swept back and flaring a little, closing toward the tail.
  const tail = shape.front + length;
  const envelope: number[] = [];
  for (const p of face) envelope.push(p.x - shape.sizeM * 0.04 * s, p.y);
  envelope.push(tail, shape.midY + shape.halfWidth * spread * 0.55, tail, shape.midY - shape.halfWidth * spread * 0.55);
  // Round the far end so the outline reads as a soft swept bell, with its widest point a third of the way back.
  const bulge: number[] = [];
  for (const t of [0.85, 0.6, 0.35]) bulge.push(shape.front + length * t, shape.midY - shape.halfWidth * spread * (1 - 0.4 * t));
  const upper: number[] = [];
  for (const t of [0.35, 0.6, 0.85]) upper.push(shape.front + length * t, shape.midY + shape.halfWidth * spread * (1 - 0.4 * t));
  // face runs from low y to high y: then out along the upper side, round the tail, back along the lower side.
  const poly = [...envelope.slice(0, face.length * 2), ...upper, tail, shape.midY + shape.halfWidth * spread * 0.55, tail, shape.midY - shape.halfWidth * spread * 0.55, ...bulge];
  glow.poly(poly).fill({ fill: along('plasma-envelope', PLASMA_ENVELOPE), alpha: fade });

  // Lighter rays streaming back through it from points across the leading face.
  const rays = 9;
  for (let k = 0; k < rays; k += 1) {
    const at = face[Math.min(face.length - 1, Math.floor(((k + 0.5) / rays) * face.length))]!;
    const out = (at.y - shape.midY) / shape.halfWidth;
    const reach = length * (0.45 + 0.5 * hash(k + fx.seed)) * (1 + 0.1 * wave(5 + k, k * 1.7));
    ray(glow, at.x, at.y, reach, shape.halfWidth * (0.22 + 0.15 * hash(k * 3.1)), out * shape.halfWidth * 0.35 * s, along('plasma-ray', PLASMA_RAY), 0.8 * fade);
  }

  // The white-hot rim on the leading face: a thin band hugging it, just ahead.
  const rim: number[] = [];
  const back: number[] = [];
  const thick = shape.sizeM * (0.03 + 0.07 * s);
  for (const p of face) {
    rim.push(p.x - thick, p.y);
    back.unshift(p.x + thick * 0.3, p.y);
  }
  core.poly([...rim, ...back]).fill({ color: 0xfff4dc, alpha: 0.9 * fade });
  const halo: number[] = [];
  const haloBack: number[] = [];
  for (const p of face) {
    halo.push(p.x - thick * 3, p.y);
    haloBack.unshift(p.x + thick, p.y);
  }
  glow.poly([...halo, ...haloBack]).fill({ color: 0xffa050, alpha: 0.6 * fade });

  // Sparks: short bright streaks drifting downstream, a few at a time.
  // Each spark is born at the leading face, flies back along the flow drifting outward, and fades; a new one replaces it.
  const sparks = Math.round(4 + 10 * s);
  for (let k = 0; k < sparks; k += 1) {
    const life = fx.timeS * (0.7 + hash(k) * 0.9) + hash(k * 7.7);
    const phase = life % 1;
    const generation = Math.floor(life);
    const across = hash(k * 5.3 + generation * 1.37) * 2 - 1;
    const x = shape.front + length * (0.05 + 1.1 * phase);
    const y = shape.midY + across * shape.halfWidth * (0.6 + spread * phase);
    const len = shape.sizeM * (0.35 + 0.45 * hash(k * 2.9 + generation));
    const w = shape.sizeM * 0.035;
    core.poly([x, y - w, x + len, y, x, y + w, x - len * 0.15, y]).fill({ fill: along('spark', SPARK), alpha: Math.min(1, fade * 1.3) * (1 - phase * phase) });
  }
}

export interface AeroFx {
  readonly mach: number;
  readonly vapor: number;
  readonly shock: number;
  readonly streaks: number;
  readonly timeS: number;
  readonly flicker: boolean;
  readonly seed: number;
}

/** Mach effects: translucent white swept shapes on a lightly blurred layer. */
export function drawAeroFx(g: Graphics, shape: FlowShape, fx: AeroFx): void {
  if (shape.points.length < 3 || fx.vapor + fx.shock + fx.streaks < 0.005) return;
  const wave = (rate: number, phase: number): number => (fx.flicker ? Math.sin(fx.timeS * rate + phase + fx.seed) : 0);
  const nose = shape.points.reduce((best, p) => (p.x < best.x ? p : best));
  // The widest point across, and how far back it is.
  const widest = shape.points.reduce((best, p) => (Math.abs(p.y - shape.midY) > Math.abs(best.y - shape.midY) ? p : best));

  if (fx.vapor > 0.005) {
    // A vapor shell: from the widest part, a smooth bell flaring back and fading.
    const x0 = widest.x;
    const length = shape.sizeM * (0.8 + 0.5 * fx.vapor) * (1 + 0.05 * wave(9, 0));
    const w0 = shape.halfWidth * 1.05;
    const w1 = shape.halfWidth * (2.1 + 0.4 * fx.vapor);
    const pts: number[] = [];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) pts.push(x0 + length * t, shape.midY + w0 + (w1 - w0) * Math.sqrt(t));
    for (const t of [1, 0.75, 0.5, 0.25, 0]) pts.push(x0 + length * t, shape.midY - w0 - (w1 - w0) * Math.sqrt(t));
    g.poly(pts).fill({ fill: along('air-envelope', AIR_ENVELOPE), alpha: Math.min(1, 1.1 * fx.vapor) });
  }

  if (fx.shock > 0.005) {
    // The shock envelope: from just ahead of the nose, opening at the Mach angle, faint and smooth.
    const mu = Math.asin(Math.min(1, 1 / Math.max(1.0001, fx.mach)));
    const length = shape.sizeM * 2.2;
    const x0 = nose.x - shape.sizeM * 0.04;
    const open = Math.tan(mu) * length;
    const pts: number[] = [x0, nose.y];
    for (const t of [0.15, 0.4, 0.7, 1]) pts.push(x0 + length * t, nose.y + open * t);
    for (const t of [1, 0.7, 0.4, 0.15]) pts.push(x0 + length * t, nose.y - open * t);
    g.poly(pts).fill({ fill: along('air-envelope', AIR_ENVELOPE), alpha: 0.75 * fx.shock });
  }

  if (fx.streaks > 0.005) {
    // Thin rays streaming off the sides.
    const face = leadingFace(shape, 0.9);
    const count = 6;
    for (let k = 0; k < count; k += 1) {
      const at = face[Math.min(face.length - 1, Math.floor(((k + 0.5) / count) * face.length))]!;
      const out = Math.sign(at.y - shape.midY) || 1;
      if (Math.abs(at.y - shape.midY) < shape.halfWidth * 0.5) continue;
      const length = shape.sizeM * (0.8 + 1.8 * fx.streaks) * (0.7 + 0.4 * hash(k + fx.seed)) * (1 + 0.08 * wave(6 + k, k));
      ray(g, at.x, at.y, length, shape.sizeM * 0.06, out * length * 0.05, along('air-ray', AIR_RAY), Math.min(1, 1.1 * fx.streaks));
    }
  }
}
