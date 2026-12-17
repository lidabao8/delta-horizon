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

/** A shape from outline points already in the flow frame (x downstream, y across), such as an eased outline. */
export function flowShapeOf(points: readonly Vec2[], sizeM: number): FlowShape {
  let front = Infinity;
  let back = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < front) front = p.x;
    if (p.x > back) back = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { points, front, back, midY: (minY + maxY) / 2, halfWidth: Math.max(0.2, (maxY - minY) / 2), sizeM };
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
  [0, 'rgba(255,236,200,0.88)'],
  [0.09, 'rgba(255,150,70,0.56)'],
  [0.3, 'rgba(255,90,120,0.35)'],
  [0.6, 'rgba(170,70,230,0.22)'],
  [1, 'rgba(90,60,200,0)'],
];
const PLASMA_ENVELOPE_HOT: readonly Stop[] = [
  [0, 'rgba(255,252,235,0.88)'],
  [0.12, 'rgba(255,190,85,0.56)'],
  [0.35, 'rgba(255,110,150,0.35)'],
  [0.68, 'rgba(185,90,240,0.2)'],
  [1, 'rgba(100,70,210,0)'],
];
const PLASMA_ENVELOPE_VIOLET: readonly Stop[] = [
  [0, 'rgba(255,220,210,0.82)'],
  [0.14, 'rgba(255,115,105,0.5)'],
  [0.4, 'rgba(220,75,185,0.33)'],
  [0.7, 'rgba(135,55,235,0.22)'],
  [1, 'rgba(70,45,185,0)'],
];
const PLASMA_RAY: readonly Stop[] = [
  [0, 'rgba(255,245,230,0.9)'],
  [0.25, 'rgba(255,170,200,0.55)'],
  [0.7, 'rgba(190,120,255,0.2)'],
  [1, 'rgba(160,110,255,0)'],
];
const PLASMA_RAY_WARM: readonly Stop[] = [
  [0, 'rgba(255,250,215,0.92)'],
  [0.25, 'rgba(255,175,90,0.6)'],
  [0.68, 'rgba(255,95,120,0.22)'],
  [1, 'rgba(220,70,150,0)'],
];
const PLASMA_RAY_VIOLET: readonly Stop[] = [
  [0, 'rgba(255,235,255,0.88)'],
  [0.28, 'rgba(235,125,255,0.52)'],
  [0.72, 'rgba(150,80,255,0.22)'],
  [1, 'rgba(120,70,220,0)'],
];
const SPARK: readonly Stop[] = [
  [0, 'rgba(255,255,255,0)'],
  [0.6, 'rgba(255,240,230,0.9)'],
  [1, 'rgba(255,255,255,0)'],
];
/** The hot rim and its halo, drawn as one continuous strip each (2026-12-17), coloured from the leading point back. */
const RIM: readonly Stop[] = [
  [0, 'rgba(255,250,240,1)'],
  [0.4, 'rgba(255,232,186,0.96)'],
  [1, 'rgba(255,206,232,0.8)'],
];
const HALO: readonly Stop[] = [
  [0, 'rgba(255,172,78,1)'],
  [0.45, 'rgba(255,104,40,0.9)'],
  [1, 'rgba(255,74,150,0.7)'],
];
const AIR_ENVELOPE: readonly Stop[] = [
  [0, 'rgba(255,255,255,0.62)'],
  [0.25, 'rgba(235,242,255,0.24)'],
  [1, 'rgba(220,232,255,0)'],
];
const AIR_RAY: readonly Stop[] = [
  [0, 'rgba(255,255,255,0.72)'],
  [0.4, 'rgba(240,246,255,0.25)'],
  [1, 'rgba(240,246,255,0)'],
];

/** Inset fraction from extreme minY/maxY so grazing flat side walls do not snap across the hull at 0 deg AoA. */
const PROFILE_EDGE_INSET = 0.02;
/** Samples the upstream boundary of a closed convex outline at `count` evenly spaced y values across its span. */
export function frontProfile(shape: FlowShape, count = 24): Vec2[] {
  const pts = shape.points;
  const n = pts.length;
  if (n < 3 || count < 2) return [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const span = maxY - minY;
  if (span < 1e-6) return [];
  const out: Vec2[] = [];
  for (let i = 0; i < count; i += 1) {
    const u = PROFILE_EDGE_INSET + (1 - 2 * PROFILE_EDGE_INSET) * (i / (count - 1));
    const y = minY + u * span;
    let bestX = Infinity;
    for (let j = 0; j < n; j += 1) {
      const a = pts[j]!;
      const b = pts[(j + 1) % n]!;
      if ((a.y <= y && b.y >= y) || (b.y <= y && a.y >= y)) {
        const dy = b.y - a.y;
        const x = Math.abs(dy) < 1e-9 ? Math.min(a.x, b.x) : a.x + ((b.x - a.x) * (y - a.y)) / dy;
        if (x < bestX) bestX = x;
      }
    }
    if (!Number.isFinite(bestX)) {
      let nearest = pts[0]!;
      let bestDy = Math.abs(nearest.y - y);
      for (let j = 1; j < n; j += 1) {
        const d = Math.abs(pts[j]!.y - y);
        if (d < bestDy) {
          bestDy = d;
          nearest = pts[j]!;
        }
      }
      bestX = nearest.x;
    }
    out.push({ x: bestX, y });
  }
  return out;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Smooth multi-frequency drift in [-1, 1] for gentle frame-to-frame and along-hull variation. */
function turbulence(timeS: number, seed: number, offset: number, active: boolean): number {
  if (!active) return 0;
  const p = seed * 1.73 + offset;
  return 0.55 * Math.sin(timeS * 4.3 + p) + 0.3 * Math.sin(timeS * 8.9 + p * 1.9) + 0.15 * Math.sin(timeS * 15.1 + p * 3.1);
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

function sampleProfile(face: readonly Vec2[], u: number): Vec2 {
  const pos = clamp01(u) * (face.length - 1);
  const i = Math.min(face.length - 2, Math.floor(pos));
  const t = pos - i;
  const a = face[i]!;
  const b = face[i + 1]!;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Soft-weighted leading anchor: tracks a pointed nose tip and stays centered on a flat leading face. */
function leadingAnchor(face: readonly Vec2[], shape: FlowShape): Vec2 {
  const depth = Math.max(0.1, shape.back - shape.front);
  const scale = Math.max(0.08, depth * 0.08);
  let wx = 0;
  let wy = 0;
  let wSum = 0;
  for (const p of face) {
    const w = Math.exp(-(p.x - shape.front) / scale);
    wx += p.x * w;
    wy += p.y * w;
    wSum += w;
  }
  return wSum > 0 ? { x: wx / wSum, y: wy / wSum } : { x: shape.front, y: shape.midY };
}

/** Soft-weighted axial position of the widest cross-section: steady on flat sides as well as curved hulls. */
function widestX(shape: FlowShape): number {
  const scale = Math.max(0.06, shape.halfWidth * 0.12);
  let wx = 0;
  let wSum = 0;
  for (const p of shape.points) {
    const gap = Math.max(0, shape.halfWidth - Math.abs(p.y - shape.midY));
    const w = Math.exp(-gap / scale);
    wx += p.x * w;
    wSum += w;
  }
  return wSum > 0 ? wx / wSum : (shape.front + shape.back) * 0.5;
}

/** What every effect is anchored to, worked out once per frame from one shape so the pieces move together. */
export interface FlowGeometry {
  /** The leading face, sampled across the flow from low y to high y. */
  readonly face: readonly Vec2[];
  /** The nose: where the shock cone starts (a pointed tip, or the middle of a flat face). */
  readonly nose: Vec2;
  /** How far downstream the widest cross-section sits: where the vapor shell starts. */
  readonly widestX: number;
}

export function flowGeometry(shape: FlowShape): FlowGeometry | null {
  const face = frontProfile(shape, 24);
  if (face.length < 2) return null;
  return { face, nose: leadingAnchor(face, shape), widestX: widestX(shape) };
}

export interface ReentryFx {
  readonly strength: number;
  readonly timeS: number;
  readonly flicker: boolean;
  readonly seed: number;
}

/** Sizes shared by every piece of the re-entry effect at one moment. */
interface ReentryLook {
  readonly s: number;
  readonly fade: number;
  readonly length: number;
  readonly spread: number;
  readonly bright: number;
  readonly colorShift: number;
  readonly turb: (offset: number) => number;
}

function reentryLook(shape: FlowShape, fx: ReentryFx): ReentryLook {
  const s = Math.min(1, Math.max(0, fx.strength));
  const turb = (offset: number): number => turbulence(fx.timeS, fx.seed, offset, fx.flicker);
  return {
    s,
    fade: Math.min(1, 1.4 * Math.sqrt(s)),
    length: shape.sizeM * (1.2 + 7 * s) * (1 + 0.08 * turb(0.3)),
    spread: (1.15 + 0.55 * s) * (1 + 0.05 * turb(2.1)),
    bright: 1 + 0.1 * turb(4.7),
    colorShift: 0.5 + 0.5 * turb(8.9),
    turb,
  };
}

/** The envelope's length and spread at this moment: the shader draws the same sizes as the simple shapes. */
export function reentrySizes(shape: FlowShape, fx: ReentryFx): { s: number; length: number; spread: number; bright: number; colorShift: number; fade: number; lead: number; thick: number; shimmer: number } {
  const { s, length, spread, bright, colorShift, fade, turb } = reentryLook(shape, fx);
  return { s, length, spread, bright, colorShift, fade, lead: shape.sizeM * s * 0.04, thick: shape.sizeM * (0.03 + 0.07 * s), shimmer: turb(2.3) };
}

/** The aero shapes' sizes at this moment, for the shader: vapor length and flare, shock length and the tangent of the Mach angle. */
export function aeroSizes(shape: FlowShape, fx: AeroFx): { vaporLength: number; vaporFlare: number; shockLength: number; tanMach: number } {
  const wave = fx.flicker ? Math.sin(fx.timeS * 3.5 + fx.seed) : 0;
  const mu = Math.asin(Math.min(1, 1 / Math.max(1.0001, fx.mach)));
  return {
    vaporLength: shape.sizeM * (0.8 + 0.5 * fx.vapor) * (1 + 0.025 * wave),
    vaporFlare: (2.1 + 0.4 * fx.vapor) / 1.05,
    shockLength: shape.sizeM * 2.2,
    tanMach: Math.tan(mu),
  };
}

/** Re-entry plasma: `glow` is blurred heavily and added, `core` lightly blurred and added. */
export function drawReentryFx(glow: Graphics, core: Graphics, shape: FlowShape, fx: ReentryFx, geometry: FlowGeometry | null = flowGeometry(shape)): void {
  if (fx.strength <= 0.003 || shape.points.length < 3 || !geometry) return;
  drawReentryBody(glow, core, shape, fx, geometry);
  drawReentryParticles(glow, core, shape, fx, geometry);
}

/** The envelope, the hot rim and its halo: the parts the shader draws instead when it can (`flowShader.ts`). */
export function drawReentryBody(glow: Graphics, core: Graphics, shape: FlowShape, fx: ReentryFx, geometry: FlowGeometry): void {
  const look = reentryLook(shape, fx);
  const { s, fade, length, spread, bright, colorShift, turb } = look;
  if (s <= 0.003) return;
  const face = geometry.face;
  const hullDepth = Math.max(0.1, shape.back - shape.front);

  // The envelope: steady, ripple-free leading face swept back and flaring gently toward the tail.
  const tail = shape.front + length;
  const lead = shape.sizeM * s * 0.04;
  const envelope: number[] = [];
  for (let i = 0; i < face.length; i += 1) {
    const p = face[i]!;
    envelope.push(p.x - lead, p.y);
  }
  // Round the far end so the outline reads as a soft swept bell, with its widest point a third of the way back.
  const bulge: number[] = [];
  for (const t of [0.85, 0.6, 0.35]) {
    const ripple = 1 + 0.04 * turb(t * 5.1 + 5.2);
    bulge.push(shape.front + length * t, shape.midY - shape.halfWidth * spread * (1 - 0.4 * t) * ripple);
  }
  const upper: number[] = [];
  for (const t of [0.35, 0.6, 0.85]) {
    const ripple = 1 + 0.04 * turb(t * 5.1 + 12.4);
    upper.push(shape.front + length * t, shape.midY + shape.halfWidth * spread * (1 - 0.4 * t) * ripple);
  }
  // face runs from low y to high y: then out along the upper side, round the tail, back along the lower side.
  const poly = [...envelope, ...upper, tail, shape.midY + shape.halfWidth * spread * 0.55, tail, shape.midY - shape.halfWidth * spread * 0.55, ...bulge];
  glow.poly(poly).fill({ fill: along('plasma-envelope', PLASMA_ENVELOPE), alpha: clamp01(fade * bright * (0.64 + 0.18 * (1 - Math.abs(colorShift - 0.5) * 2))) });
  const accentAlpha = clamp01(fade * bright * Math.abs(colorShift - 0.5) * 0.85);
  if (accentAlpha > 0.01) {
    const accentFill = colorShift >= 0.5 ? along('plasma-envelope-hot', PLASMA_ENVELOPE_HOT) : along('plasma-envelope-violet', PLASMA_ENVELOPE_VIOLET);
    glow.poly(poly).fill({ fill: accentFill, alpha: accentAlpha });
  }

  // The white-hot rim and the orange-magenta halo on the leading face (2026-12-17): one continuous strip each, so no seams
  // where pieces overlap. Thickness tapers to nothing where the face turns away from the flow; colour runs along the flow.
  const baseThick = shape.sizeM * (0.03 + 0.07 * s);
  const thickAt = face.map((p) => baseThick * clamp01(1 - (p.x - shape.front) / (hullDepth * 0.65)));
  const rim: number[] = [];
  const halo: number[] = [];
  for (let i = 0; i < face.length; i += 1) rim.push(face[i]!.x - thickAt[i]!, face[i]!.y);
  for (let i = face.length - 1; i >= 0; i -= 1) rim.push(face[i]!.x + thickAt[i]! * 0.2, face[i]!.y);
  for (let i = 0; i < face.length; i += 1) halo.push(face[i]!.x - thickAt[i]! * 2.8, face[i]!.y);
  for (let i = face.length - 1; i >= 0; i -= 1) halo.push(face[i]!.x + thickAt[i]! * 0.6, face[i]!.y);
  const shimmer = turb(2.3);
  core.poly(rim).fill({ fill: along('rim', RIM), alpha: clamp01(fade * (0.82 + 0.12 * shimmer)) });
  glow.poly(halo).fill({ fill: along('halo', HALO), alpha: clamp01(fade * (0.44 + 0.12 * shimmer)) });
}

/** Rays and sparks streaming back from the leading face: drawn as shapes on either path. */
export function drawReentryParticles(glow: Graphics, core: Graphics, shape: FlowShape, fx: ReentryFx, geometry: FlowGeometry): void {
  const { s, fade, length, spread, turb } = reentryLook(shape, fx);
  if (s <= 0.003) return;
  const face = geometry.face;
  // Fewer, softer rays streaming back from the leading face, lighter over the middle so the hull shows through.
  const rays = 5;
  const rayFills = [along('plasma-ray', PLASMA_RAY), along('plasma-ray-warm', PLASMA_RAY_WARM), along('plasma-ray-violet', PLASMA_RAY_VIOLET)] as const;
  for (let k = 0; k < rays; k += 1) {
    const u = (k + 0.5) / rays;
    const at = sampleProfile(face, u);
    const out = (at.y - shape.midY) / shape.halfWidth;
    const local = turb(k * 3.7 + 1.5);
    const reach = length * (0.46 + 0.44 * hash(k + fx.seed)) * (1 + 0.12 * local);
    const width = shape.halfWidth * (0.24 + 0.14 * hash(k * 3.1)) * (1 + 0.1 * turb(k * 5.1 + 7.2));
    const drift = out * shape.halfWidth * 0.35 * s + shape.halfWidth * 0.04 * turb(k * 4.3 + 2.9);
    const edgeWeight = 0.5 + 0.5 * Math.min(1, Math.abs(out));
    const alpha = clamp01(0.58 * fade * edgeWeight * (1 + 0.14 * turb(k * 6.7 + 0.8)));
    // Each ray keeps one colour: switching colour as the turbulence crossed a level made rays jump (2026-12-17).
    const fill = rayFills[k % 3]!;
    ray(glow, at.x, at.y, reach, width, drift, fill, alpha);
  }

  // Sparks: fast bright streaks tearing off the leading face and fading quickly downstream.
  // A fractional count: the last spark fades in and out with strength instead of popping (2026-12-17).
  const count = 3 + 6 * s;
  for (let k = 0; k < Math.ceil(count); k += 1) {
    const weight = clamp01(count - k);
    const rate = 2.6 + hash(k) * 3.0;
    const life = fx.timeS * rate + hash(k * 7.7);
    const phase = ((life % 1) + 1) % 1;
    const generation = Math.floor(life);
    const u = hash(k * 5.3 + generation * 1.37);
    const origin = sampleProfile(face, u);
    const across = u * 2 - 1;
    const travel = length * (0.95 + 0.55 * hash(k * 4.1 + generation));
    const x = origin.x + travel * phase;
    const y = origin.y + across * shape.halfWidth * spread * 0.95 * phase;
    const len = shape.sizeM * (0.4 + 0.5 * hash(k * 2.9 + generation)) * (1 - 0.45 * phase);
    const w = shape.sizeM * 0.03;
    // Each spark fades in over its first tenth of life as well as out, so none appears at full brightness.
    const alpha = clamp01(fade * 1.3) * weight * Math.min(1, phase / 0.1) * Math.pow(1 - phase, 2.6);
    if (alpha <= 0.01) continue;
    core.poly([x, y - w, x + len, y, x, y + w, x - len * 0.15, y]).fill({ fill: along('spark', SPARK), alpha });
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
export function drawAeroFx(g: Graphics, shape: FlowShape, fx: AeroFx, geometry: FlowGeometry | null = flowGeometry(shape)): void {
  if (shape.points.length < 3 || fx.vapor + fx.shock + fx.streaks < 0.005 || !geometry) return;
  drawAeroBody(g, shape, fx, geometry);
  drawAeroStreaks(g, shape, fx, geometry);
}

/** The vapor shell and the shock envelope: the parts the shader draws instead when it can. Both hang from the same geometry. */
export function drawAeroBody(g: Graphics, shape: FlowShape, fx: AeroFx, geometry: FlowGeometry): void {
  const wave = (rate: number, phase: number): number => (fx.flicker ? Math.sin(fx.timeS * rate + phase + fx.seed) : 0);
  if (fx.vapor > 0.005) {
    // A vapor shell: from the widest part, a smooth bell flaring back and fading.
    const x0 = geometry.widestX;
    const length = shape.sizeM * (0.8 + 0.5 * fx.vapor) * (1 + 0.025 * wave(3.5, 0));
    const w0 = shape.halfWidth * 1.05;
    const w1 = shape.halfWidth * (2.1 + 0.4 * fx.vapor);
    const pts: number[] = [];
    for (const t of [0, 0.25, 0.5, 0.75, 1]) pts.push(x0 + length * t, shape.midY + w0 + (w1 - w0) * Math.sqrt(t));
    for (const t of [1, 0.75, 0.5, 0.25, 0]) pts.push(x0 + length * t, shape.midY - w0 - (w1 - w0) * Math.sqrt(t));
    g.poly(pts).fill({ fill: along('air-envelope', AIR_ENVELOPE), alpha: Math.min(1, 1.1 * fx.vapor) });
  }

  if (fx.shock > 0.005) {
    // The shock envelope: from just ahead of the nose (one point for both its position and its aim), opening at the Mach angle.
    const mu = Math.asin(Math.min(1, 1 / Math.max(1.0001, fx.mach)));
    const length = shape.sizeM * 2.2;
    const nose = geometry.nose;
    const x0 = nose.x - shape.sizeM * 0.04;
    const open = Math.tan(mu) * length;
    const pts: number[] = [x0, nose.y];
    for (const t of [0.15, 0.4, 0.7, 1]) pts.push(x0 + length * t, nose.y + open * t);
    for (const t of [1, 0.7, 0.4, 0.15]) pts.push(x0 + length * t, nose.y - open * t);
    g.poly(pts).fill({ fill: along('air-envelope', AIR_ENVELOPE), alpha: 0.75 * fx.shock });
  }
}

/** Two thin rays off the shoulders at high dynamic pressure: drawn as shapes on either path. */
export function drawAeroStreaks(g: Graphics, shape: FlowShape, fx: AeroFx, geometry: FlowGeometry): void {
  const wave = (rate: number, phase: number): number => (fx.flicker ? Math.sin(fx.timeS * rate + phase + fx.seed) : 0);
  const face = geometry.face;
  if (fx.streaks > 0.005) {
    // Two clean flank rays streaming off the shoulders, sampled continuously from the front profile.
    const flanks = [0.1, 0.9] as const;
    for (let k = 0; k < flanks.length; k += 1) {
      const at = sampleProfile(face, flanks[k]!);
      const out = k === 0 ? -1 : 1;
      const length = shape.sizeM * (0.85 + 1.65 * fx.streaks) * (0.8 + 0.25 * hash(k + fx.seed)) * (1 + 0.035 * wave(2.8 + k * 0.7, k));
      ray(g, at.x, at.y, length, shape.sizeM * 0.075, out * length * 0.05, along('air-ray', AIR_RAY), Math.min(1, 0.9 * fx.streaks));
    }
  }
}
