import { Container, Graphics } from 'pixi.js';
import { PALETTE, shade } from '../palette';
import { arcSegments, pushArc, visibleHalfAngle, type ArcView } from './arc';
import { PAD_BLEND_M, PAD_FLAT_M } from '../../sim/bodies/terrain';

/** Candidate spacings for the surface markings, in metres along the ground. */
const MARK_SPACINGS_M = [10, 100, 1000, 10_000, 100_000, 1_000_000];
/** A marking should be at least this wide on screen. */
const MIN_MARK_PX = 70;

export type SurfaceKind = 'grass' | 'rock' | 'sand' | 'regolith' | 'scorched';

export interface GroundStyle {
  readonly groundColor: number;
  readonly soilColor: number;
  /** Milestone LF: what the surface looks like; plain bands when left out. */
  readonly surface?: SurfaceKind;
  /** Seas on a grass world (drawing only: the sim has no water). */
  readonly seaColor?: number;
  /** The air's colour near the ground, for the haze on distant hills; none without air. */
  readonly hazeColor?: number;
  /** Clouds' colour, for the world seen whole from space. */
  readonly cloudColor?: number;
  /** Direction from the body's centre to its star (rad, body frame), for the night side seen from space. */
  readonly sunRad?: number;
  /** Milestone LF: the sim's terrain height at a body-fixed longitude (m); the ground is drawn along it. Absent: flat. */
  readonly heightAt?: (longitudeRad: number) => number;
}

export interface PadPlacement {
  /** Body-fixed longitude of the pad's centre. */
  readonly longitudeRad: number;
}

/**
 * Points along the ground (the sim's terrain), like `pushArc` at the body's radius but following the hills: each point at
 * its own body-fixed longitude's height, less `depthM` below it. With no terrain it is exactly `pushArc`.
 */
function pushGround(out: number[], view: ArcView, radiusM: number, rotationRad: number, heightAt: ((lon: number) => number) | undefined, fromRad: number, toRad: number, segments: number, depthM = 0): void {
  if (!heightAt) {
    pushArc(out, view, radiusM - depthM, fromRad, toRad, segments);
    return;
  }
  for (let i = 0; i <= segments; i += 1) {
    const angle = fromRad + ((toRad - fromRad) * i) / segments;
    const r = radiusM + heightAt(angle - rotationRad) - depthM;
    out.push(view.centreX + r * Math.cos(angle), view.centreY + r * Math.sin(angle));
  }
}

/** Enough points to follow the hills: about one every `spacingM` of ground, and never fewer than the round arc needs. */
const groundSegments = (spanRad: number, radiusM: number, zoom: number, terrain: boolean, max = 256): number =>
  terrain ? Math.min(1024, Math.max(arcSegments(spanRad, radiusM, zoom, max), Math.ceil((Math.abs(spanRad) * radiusM) / 150))) : arcSegments(spanRad, radiusM, zoom, max);

// ---- Deterministic noise along the body-fixed longitude (drawing only) ----

/** A hash of an integer to [0, 1). */
export function hash01(k: number): number {
  let x = Math.imul(k | 0, 0x27d4eb2d) ^ 0x165667b1;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise of a position measured in cells, 0–1. */
export function valueNoise(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const s = f * f * (3 - 2 * f);
  return hash01(i + seed * 7919) * (1 - s) + hash01(i + 1 + seed * 7919) * s;
}

/** Mixes two colours: 0 gives `a`, 1 gives `b`. */
export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const HILL_AMPLITUDE_M: Readonly<Record<SurfaceKind, number>> = { grass: 900, rock: 1500, sand: 380, regolith: 700, scorched: 650 };
/** No decorative hills or seas this close to the pad: the sim's own flat zone (`bodies/terrain.ts`), so the two agree. */
const PAD_CLEAR_M = PAD_FLAT_M + PAD_BLEND_M;

/**
 * The ground: only the arc of the body that is on screen, a surface layer
 * banded at regular intervals so speed over the ground is visible, and the
 * launch pad. All of it turns with the body. Milestone LF adds, drawing only:
 * a lit top layer, seas on a grass world, small tufts and rocks, distant hills
 * behind the ground, and a full launch site.
 */
export class GroundLayer {
  readonly container = new Container();
  private readonly hills = new Graphics();
  private readonly soil = new Graphics();
  private readonly surface = new Graphics();
  private readonly detail = new Graphics();
  private readonly pad = new Graphics();
  private padLongitudeRad: number | null = null;
  private radiusM = 1;

  constructor() {
    this.container.addChild(this.hills, this.soil, this.surface, this.detail, this.pad);
  }

  update(
    view: ArcView,
    bodyRadiusM: number,
    bodyRotationRad: number,
    style: GroundStyle,
    pad: PadPlacement | null,
  ): void {
    this.hills.clear();
    this.soil.clear();
    this.surface.clear();
    this.detail.clear();
    this.pad.clear();
    this.padLongitudeRad = pad?.longitudeRad ?? null;
    this.radiusM = bodyRadiusM;

    // The decorative haze hills only on a world without real terrain: where the ground has hills of its own, they would read
    // as solid ground the rocket passes in front of or sinks into.
    if (style.surface && !style.heightAt) this.drawHills(view, bodyRadiusM, bodyRotationRad, style);

    const halfAngle = visibleHalfAngle(view, bodyRadiusM);
    if (halfAngle === null) {
      // Either the ground is out of view, or the camera is deep inside it.
      if (view.focusDistanceM < bodyRadiusM) {
        const reach = view.viewRadiusM * 1.5;
        this.soil.rect(-reach, -reach, 2 * reach, 2 * reach).fill(style.soilColor);
      }
      return;
    }

    if (halfAngle >= Math.PI * 0.98) {
      this.drawWholeWorld(view, bodyRadiusM, bodyRotationRad, style);
      return;
    } else {
      const from = view.focusAngleRad - halfAngle;
      const to = view.focusAngleRad + halfAngle;
      const points: number[] = [];
      pushGround(points, view, bodyRadiusM, bodyRotationRad, style.heightAt, from, to, groundSegments(2 * halfAngle, bodyRadiusM, view.zoom, Boolean(style.heightAt)));
      // Close the shape well below the bottom of the screen.
      const deepRadiusM = Math.max(0, bodyRadiusM - 2.5 * view.viewRadiusM);
      pushArc(points, view, deepRadiusM, to, from, 1);
      this.soil.poly(points).fill(style.soilColor);
    }

    this.drawSurfaceBands(view, bodyRadiusM, bodyRotationRad, halfAngle, style);
    if (style.surface) this.drawDetail(view, bodyRadiusM, bodyRotationRad, halfAngle, style);
    if (pad) this.drawPad(view, bodyRadiusM, bodyRotationRad + pad.longitudeRad, halfAngle);
  }

  /**
   * The world seen whole from space (Milestone LF, B4.1): its surface colour, seas or craters or dunes as patches, clouds,
   * and the night side away from its star. Drawing only.
   */
  private drawWholeWorld(view: ArcView, radiusM: number, rotationRad: number, style: GroundStyle): void {
    const cx = view.centreX;
    const cy = view.centreY;
    const g = this.soil;
    g.circle(cx, cy, radiusM).fill(style.groundColor);
    const kind = style.surface;
    // Patches: body-fixed, so they turn with the world.
    const patches = 26;
    for (let i = 0; i < patches; i += 1) {
      const a = rotationRad + hash01(i * 7 + 1) * Math.PI * 2;
      const d = radiusM * Math.sqrt(hash01(i * 7 + 2)) * 0.82;
      const size = radiusM * (0.08 + 0.22 * hash01(i * 7 + 3));
      const px = cx + d * Math.cos(a);
      const py = cy + d * Math.sin(a);
      if (kind === 'grass' && style.seaColor !== undefined) g.ellipse(px, py, size * 1.4, size).fill({ color: style.seaColor, alpha: 0.9 });
      else if (kind === 'regolith' || kind === 'rock') {
        g.circle(px, py, size * 0.5).fill({ color: shade(style.groundColor, 0.82), alpha: 0.9 });
        g.circle(px - size * 0.08, py + size * 0.08, size * 0.42).fill({ color: shade(style.groundColor, 0.92), alpha: 0.9 });
      } else if (kind === 'sand') g.ellipse(px, py, size * 1.8, size * 0.35).fill({ color: shade(style.groundColor, 1.12), alpha: 0.6 });
      else if (kind === 'scorched') g.circle(px, py, size * 0.4).fill({ color: 0x3a2018, alpha: 0.7 });
    }
    if (style.cloudColor !== undefined) {
      for (let i = 0; i < 18; i += 1) {
        const a = rotationRad * 0.97 + hash01(i * 5 + 40) * Math.PI * 2;
        const d = radiusM * Math.sqrt(hash01(i * 5 + 41)) * 0.85;
        const size = radiusM * (0.06 + 0.12 * hash01(i * 5 + 42));
        g.ellipse(cx + d * Math.cos(a), cy + d * Math.sin(a), size * 2, size * 0.5).fill({ color: style.cloudColor, alpha: 0.45 });
      }
    }
    g.circle(cx, cy, radiusM).stroke({ width: radiusM * 0.004, color: 0x000000, alpha: 0.35 });
    // The night side: the half away from the star, with a soft edge (two overlapping half-discs).
    if (style.sunRad !== undefined) {
      const away = style.sunRad + Math.PI;
      for (const [spread, alpha] of [[Math.PI / 2 + 0.12, 0.3], [Math.PI / 2 - 0.08, 0.45]] as const) {
        const points: number[] = [];
        pushArc(points, view, radiusM * 1.001, away - spread, away + spread, 64);
        g.poly(points).fill({ color: 0x02040a, alpha });
      }
    }
  }

  /** Metres along the ground from the pad to a body-fixed longitude (Infinity with no pad). */
  private fromPadM(longitudeRad: number): number {
    if (this.padLongitudeRad === null) return Infinity;
    let d = longitudeRad - this.padLongitudeRad;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return Math.abs(d) * this.radiusM;
  }

  /** Whether a body-fixed longitude is sea, on a grass world: broad stretches, never near the pad. */
  private isSea(longitudeRad: number, style: GroundStyle): boolean {
    if (style.surface !== 'grass' || style.seaColor === undefined) return false;
    if (this.fromPadM(longitudeRad) < PAD_CLEAR_M * 2) return false;
    return valueNoise((longitudeRad * this.radiusM) / 22_000, 3) < 0.34;
  }

  /** Height of the distant hills at a body-fixed longitude (m), fading to nothing near the pad and at sea. */
  private hillHeightM(longitudeRad: number, style: GroundStyle): number {
    const kind = style.surface!;
    const x = longitudeRad * this.radiusM;
    let h = 0.55 * valueNoise(x / 7000, 1) + 0.3 * valueNoise(x / 2200, 2) + 0.15 * valueNoise(x / 650, 4);
    h = Math.max(0, h - 0.25) / 0.75;
    const padFade = Math.min(1, Math.max(0, (this.fromPadM(longitudeRad) - PAD_CLEAR_M * 0.5) / PAD_CLEAR_M));
    if (this.isSea(longitudeRad, style)) return 0;
    return h * HILL_AMPLITUDE_M[kind] * padFade;
  }

  /**
   * Distant hills behind the ground (Milestone LF, B3.3): a hazy silhouette of body-fixed heights. Drawing only: nothing
   * stands on them.
   */
  private drawHills(view: ArcView, radiusM: number, rotationRad: number, style: GroundStyle): void {
    const amplitude = HILL_AMPLITUDE_M[style.surface!];
    if (amplitude * view.zoom < 2) return;
    const half = visibleHalfAngle(view, radiusM + amplitude);
    if (half === null || half >= Math.PI * 0.98) return;
    const from = view.focusAngleRad - half;
    const to = view.focusAngleRad + half;
    const samples = Math.min(400, Math.max(24, Math.ceil(((to - from) * radiusM) / 120)));
    const far: number[] = [];
    const near: number[] = [];
    for (let i = 0; i <= samples; i += 1) {
      const a = from + ((to - from) * i) / samples;
      const lon = a - rotationRad;
      const h = this.hillHeightM(lon, style);
      far.push(view.centreX + (radiusM + h) * Math.cos(a), view.centreY + (radiusM + h) * Math.sin(a));
      const h2 = 0.55 * this.hillHeightM(lon + 900 / radiusM, style);
      near.push(view.centreX + (radiusM + h2) * Math.cos(a), view.centreY + (radiusM + h2) * Math.sin(a));
    }
    const base: number[] = [];
    pushArc(base, view, radiusM - 50, to, from, Math.min(64, samples));
    const hazeFar = style.hazeColor !== undefined ? mixColor(shade(style.groundColor, 0.8), style.hazeColor, 0.62) : shade(style.groundColor, 0.62);
    const hazeNear = style.hazeColor !== undefined ? mixColor(shade(style.groundColor, 0.75), style.hazeColor, 0.38) : shade(style.groundColor, 0.75);
    this.hills.poly([...far, ...base]).fill(hazeFar);
    this.hills.poly([...near, ...base]).fill(hazeNear);
  }

  /** The surface layer, in bands that alternate between two shades, under a lighter top strip (sea where there is sea). */
  private drawSurfaceBands(
    view: ArcView,
    bodyRadiusM: number,
    bodyRotationRad: number,
    halfAngle: number,
    style: GroundStyle,
  ): void {
    const depthM = Math.max(1.5, 6 / view.zoom);
    const spacingM =
      MARK_SPACINGS_M.find((spacing) => spacing * view.zoom >= MIN_MARK_PX) ?? MARK_SPACINGS_M.at(-1)!;
    const stepRad = spacingM / bodyRadiusM;

    // Band k covers body-fixed longitudes [k, k + 1) · stepRad.
    const first = Math.floor((view.focusAngleRad - halfAngle - bodyRotationRad) / stepRad);
    const last = Math.floor((view.focusAngleRad + halfAngle - bodyRotationRad) / stepRad);
    if (last - first > 2000) return;

    const subtle = style.surface !== undefined;
    const colors = [style.groundColor, shade(style.groundColor, subtle ? 0.94 : 0.86)];
    const topM = Math.max(0.5, 3 / view.zoom);
    for (let k = first; k <= last; k += 1) {
      const from = bodyRotationRad + k * stepRad;
      const to = from + stepRad;
      const segments = groundSegments(stepRad, bodyRadiusM, view.zoom, Boolean(style.heightAt), 64);
      const sea = this.isSea(k * stepRad + stepRad / 2, style);
      const points: number[] = [];
      pushGround(points, view, bodyRadiusM, bodyRotationRad, style.heightAt, from, to, segments);
      pushGround(points, view, bodyRadiusM, bodyRotationRad, style.heightAt, to, from, segments, depthM);
      // Every tenth band is darker still, as a longer-range reference.
      const color = sea ? style.seaColor! : k % 10 === 0 ? shade(style.groundColor, subtle ? 0.82 : 0.7) : colors[Math.abs(k) % 2]!;
      this.surface.poly(points).fill(color);
      if (!subtle) continue;
      // The lit top strip: brighter grass, or the sea's foam line.
      const top: number[] = [];
      pushGround(top, view, bodyRadiusM, bodyRotationRad, style.heightAt, from, to, segments);
      pushGround(top, view, bodyRadiusM, bodyRotationRad, style.heightAt, to, from, segments, topM);
      this.surface.poly(top).fill(sea ? mixColor(style.seaColor!, 0xffffff, 0.45) : shade(style.groundColor, 1.18));
    }
  }

  /** Small things on the ground, every few metres when close: tufts, bushes, rocks, ripples, cracks (drawing only). */
  private drawDetail(view: ArcView, radiusM: number, rotationRad: number, halfAngle: number, style: GroundStyle): void {
    if (view.zoom < 2.5) return;
    const spacingM = 5;
    const stepRad = spacingM / radiusM;
    const first = Math.floor((view.focusAngleRad - halfAngle - rotationRad) / stepRad);
    const last = Math.floor((view.focusAngleRad + halfAngle - rotationRad) / stepRad);
    if (last - first > 900) return;
    const g = this.detail;
    const kind = style.surface!;
    const dark = shade(style.groundColor, 0.72);
    const rockColor = kind === 'grass' ? 0x8a8a84 : kind === 'scorched' ? 0x3a2a24 : shade(style.groundColor, 0.8);
    for (let k = first; k <= last; k += 1) {
      const lon = k * stepRad;
      if (this.fromPadM(lon) < 22) continue;
      if (this.isSea(lon, style)) continue;
      const r = hash01(k);
      const r2 = hash01(k + 101);
      const a = rotationRad + lon + (r2 - 0.5) * stepRad * 0.8;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const sx = -uy;
      const sy = ux;
      const groundR = radiusM + (style.heightAt ? style.heightAt(a - rotationRad) : 0);
      const bx = view.centreX + groundR * ux;
      const by = view.centreY + groundR * uy;
      const at = (across: number, up: number): [number, number] => [bx + sx * across + ux * up, by + sy * across + uy * up];
      if (kind === 'grass' && r < 0.45) {
        // A tuft: three blades.
        const h = 0.5 + r2 * 0.7;
        for (const [dx, lean] of [[-0.25, -0.15], [0, 0], [0.25, 0.15]] as const) {
          g.poly([...at(dx - 0.08, 0), ...at(dx + 0.08, 0), ...at(dx + lean, h * (dx === 0 ? 1 : 0.75))]).fill(dark);
        }
      } else if (kind === 'grass' && r < 0.55) {
        // A bush.
        const s = 0.6 + r2 * 0.8;
        for (const [dx, dy, rr] of [[-0.4, 0.4, 0.55], [0.35, 0.45, 0.5], [0, 0.75, 0.6]] as const) {
          const [cx, cy] = at(dx * s, dy * s);
          g.circle(cx, cy, rr * s).fill(shade(style.groundColor, 0.8 + 0.1 * dy));
        }
      } else if (r < (kind === 'grass' ? 0.6 : 0.42)) {
        // A rock, half sunk.
        const s = 0.3 + r2 * (kind === 'rock' || kind === 'regolith' ? 1.1 : 0.6);
        g.poly([...at(-s, -0.1), ...at(-s * 0.7, s * 0.55), ...at(s * 0.1, s * 0.75), ...at(s * 0.8, s * 0.4), ...at(s, -0.1)]).fill(rockColor);
        g.poly([...at(-s * 0.6, s * 0.5), ...at(s * 0.1, s * 0.7), ...at(s * 0.05, s * 0.4)]).fill({ color: 0xffffff, alpha: 0.15 });
      } else if (kind === 'sand' && r < 0.7) {
        // A ripple.
        g.poly([...at(-1.2, 0), ...at(0, 0.18), ...at(1.2, 0)]).fill(shade(style.groundColor, 1.1));
      } else if (kind === 'scorched' && r < 0.6) {
        // A glowing crack.
        g.poly([...at(-0.6, 0.02), ...at(0, -0.4), ...at(0.6, 0.02)]).fill(0xff6a1e);
      } else if (kind === 'regolith' && r < 0.62) {
        // A small crater's rim.
        const s = 0.8 + r2 * 1.6;
        g.poly([...at(-s, 0), ...at(-s * 0.8, s * 0.22), ...at(-s * 0.55, 0)]).fill(shade(style.groundColor, 1.08));
        g.poly([...at(s * 0.55, 0), ...at(s * 0.8, s * 0.22), ...at(s, 0)]).fill(shade(style.groundColor, 0.85));
      }
    }
  }

  /**
   * The launch site (Milestone LF, B3.5): a concrete pad with a flame trench, a lattice service tower with a swing arm,
   * floodlight masts, and the assembly hangar and a control block off to the side.
   */
  private drawPad(view: ArcView, bodyRadiusM: number, padAngleRad: number, halfAngle: number): void {
    const halfWidthM = 14;
    const towerOffsetM = 6;
    let offset = padAngleRad - view.focusAngleRad;
    offset -= 2 * Math.PI * Math.round(offset / (2 * Math.PI));
    if (Math.abs(offset) > halfAngle + 160 / bodyRadiusM) return;
    if (view.zoom * halfWidthM < 1.5) return; // too small to see

    const halfSpan = halfWidthM / bodyRadiusM;
    const slab: number[] = [];
    pushArc(slab, view, bodyRadiusM, padAngleRad - halfSpan, padAngleRad + halfSpan, 4);
    pushArc(slab, view, bodyRadiusM - 1.2, padAngleRad + halfSpan, padAngleRad - halfSpan, 4);
    this.pad.poly(slab).fill(PALETTE.padSlab);

    const edge: number[] = [];
    pushArc(edge, view, bodyRadiusM - 1.2, padAngleRad - halfSpan, padAngleRad + halfSpan, 4);
    pushArc(edge, view, bodyRadiusM - 1.7, padAngleRad + halfSpan, padAngleRad - halfSpan, 4);
    this.pad.poly(edge).fill(PALETTE.padEdge);

    // Everything else is placed in the pad's own frame: across along the ground, up away from the centre.
    const frameAt = (offsetM: number) => {
      const angle = padAngleRad + offsetM / bodyRadiusM;
      const up = { x: Math.cos(angle), y: Math.sin(angle) };
      const side = { x: -up.y, y: up.x };
      const base = { x: view.centreX + bodyRadiusM * up.x, y: view.centreY + bodyRadiusM * up.y };
      const corner = (a: number, h: number): [number, number] => [base.x + side.x * a + up.x * h, base.y + side.y * a + up.y * h];
      const quad = (acrossM: number, bottomM: number, widthM: number, heightM: number): number[] => [
        ...corner(acrossM, bottomM),
        ...corner(acrossM + widthM, bottomM),
        ...corner(acrossM + widthM, bottomM + heightM),
        ...corner(acrossM, bottomM + heightM),
      ];
      return { corner, quad };
    };

    // The flame trench: a dark slot under the rocket.
    const centre = frameAt(0);
    this.pad.poly(centre.quad(-2.2, -1.2, 4.4, 1.2)).fill(0x2b2d31);
    this.pad.poly(centre.quad(-2.2, -0.05, 4.4, 0.1)).fill(0x55585e);

    // The service tower: a lattice of two legs with cross-bracing, a swing arm toward the rocket, and a light on top.
    const tower = frameAt(towerOffsetM);
    const legW = 0.25;
    const towerW = 2;
    const towerH = 24;
    const lattice = 0x6c727c;
    this.pad.poly(tower.quad(-towerW / 2, 0, legW, towerH)).fill(lattice);
    this.pad.poly(tower.quad(towerW / 2 - legW, 0, legW, towerH)).fill(lattice);
    for (let h = 0; h < towerH; h += 2) {
      const [x0, y0] = tower.corner(-towerW / 2, h);
      const [x1, y1] = tower.corner(towerW / 2, h + 2);
      const [x2, y2] = tower.corner(towerW / 2, h);
      const [x3, y3] = tower.corner(-towerW / 2, h + 2);
      this.pad.moveTo(x0, y0).lineTo(x1, y1).moveTo(x2, y2).lineTo(x3, y3).stroke({ width: 0.12, color: lattice });
      this.pad.poly(tower.quad(-towerW / 2, h, towerW, 0.14)).fill(shade(lattice, 0.8));
    }
    this.pad.poly(tower.quad(-1.6, 0, 3.2, 0.8)).fill(PALETTE.padEdge);
    // The swing arm reaches toward the rocket near the top of a typical first stage.
    this.pad.poly(tower.quad(-towerW / 2 - 3.6, 15, 3.6, 0.45)).fill(shade(lattice, 1.15));
    this.pad.poly(tower.quad(-towerW / 2 - 3.6, 14.6, 0.3, 0.85)).fill(shade(lattice, 0.9));
    this.pad.poly(tower.quad(-0.35, towerH, 0.7, 0.7)).fill(PALETTE.padLight);
    this.pad.poly(tower.quad(-0.1, towerH + 0.7, 0.2, 2.4)).fill(lattice);

    // Floodlight masts either side.
    for (const at of [-12, 12 + towerOffsetM]) {
      const mast = frameAt(at);
      this.pad.poly(mast.quad(-0.12, 0, 0.24, 11)).fill(0x5d626b);
      this.pad.poly(mast.quad(-0.7, 11, 1.4, 0.6)).fill(0x3f434a);
      this.pad.poly(mast.quad(-0.6, 11.1, 1.2, 0.35)).fill(0xfff3c0);
    }

    // The assembly hangar and a low control block, off to the side.
    const hangar = frameAt(-70);
    this.pad.poly(hangar.quad(-22, 0, 44, 30)).fill(0xc9ccd2);
    this.pad.poly(hangar.quad(-22, 28, 44, 2)).fill(0x8d929a);
    this.pad.poly(hangar.quad(-9, 0, 18, 24)).fill(0x7b8089);
    for (let h = 2; h < 24; h += 2) this.pad.poly(hangar.quad(-9, h, 18, 0.15)).fill(0x666b73);
    for (let x = -20; x < 20; x += 4) this.pad.poly(hangar.quad(x, 26, 2.4, 1)).fill(0x6fa8dc);
    this.pad.poly(hangar.quad(-22, 0, 44, 30)).stroke({ width: 0.3, color: 0x17191d });
    this.pad.poly(hangar.quad(10, 30, 8, 0.6)).fill(0xd94a3a);
    const block = frameAt(48);
    this.pad.poly(block.quad(-6, 0, 12, 5)).fill(0xb7bbc2);
    for (let x = -5; x < 5; x += 2.5) this.pad.poly(block.quad(x, 2.2, 1.6, 1.4)).fill(0x5a8cc0);
    this.pad.poly(block.quad(-6, 0, 12, 5)).stroke({ width: 0.2, color: 0x17191d });
    this.pad.poly(block.quad(3, 5, 0.25, 4)).fill(0x5d626b);
    const dishCentre = block.corner(3.1, 9.4);
    this.pad.circle(dishCentre[0], dishCentre[1], 1.2).fill(0xdfe3ea);
  }
}
