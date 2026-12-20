import { Container, Graphics } from 'pixi.js';
import { drawNight, drawPlanet, nightShade, facetCount, facetHeightM, isSea, mixColor, pushSurface, surfaceStripDepths, type PlanetFrame, type PlanetLook } from '../planetShape';
import { PALETTE, shade } from '../palette';
import {
  defaultFloorDepthM,
  drawGasGiant,
  drawGasGiantRings,
  gasGiantPiece,
  isGasGiantLook,
  resolveRings,
  visibleRingIntervals,
  type RingLook,
} from '../gasGiant';
import { pushArc, visibleHalfAngle, type ArcView } from './arc';
import { PAD_BLEND_M, PAD_FLAT_M } from '../../sim/bodies/terrain';
import { faceSpinRad } from '../planetSpin';
import { biomeAt, biomeGroundColorAt, type BiomeArc } from '../biomeSurface';
import { drawBackdropRidges } from './backdropRidges';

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
  /** The world's id, for its texture seen whole from space. */
  readonly planetId?: string;
  /** Milestone LF: the sim's terrain height at a body-fixed longitude (m); the ground is drawn along it. Absent: flat. */
  readonly heightAt?: (longitudeRad: number) => number;
  /** The highest the terrain reaches above the radius (m). */
  readonly terrainMaxM?: number;
  /** True for a gas giant: draw cloud bands and no solid ground or crush floor. */
  readonly gasGiant?: boolean;
  /** Depth of the crush floor below the cloud tops (m), for gas giant cloud strata. */
  readonly floorDepthM?: number;
  /** Optional ring override (defaults from `planetId`, e.g. Titanus). */
  readonly rings?: RingLook;
  /** The world's biomes, from its science regions (`biomeSurface.ts`): drawn on the ground, and where its seas are. */
  readonly biomes?: readonly BiomeArc[];
}

export interface PadPlacement {
  /** Body-fixed longitude of the pad's centre. */
  readonly longitudeRad: number;
}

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

export { mixColor };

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
  private readonly ringsBack = new Graphics();
  private readonly hills = new Graphics();
  private readonly soil = new Graphics();
  private readonly surface = new Graphics();
  private readonly detail = new Graphics();
  private readonly pad = new Graphics();
  /** The night side's darkness, over everything on the ground (Milestone LF: the same gradient at every zoom). */
  private readonly shadeLayer = new Graphics();
  private readonly ringsFront = new Graphics();
  private padLongitudeRad: number | null = null;
  private radiusM = 1;
  private frame: PlanetFrame | null = null;

  constructor() {
    this.container.addChild(this.ringsBack, this.hills, this.soil, this.surface, this.detail, this.pad, this.shadeLayer, this.ringsFront);
  }

  update(
    view: ArcView,
    bodyRadiusM: number,
    bodyRotationRad: number,
    style: GroundStyle,
    pad: PadPlacement | null,
  ): void {
    this.ringsBack.clear();
    this.hills.clear();
    this.soil.clear();
    this.surface.clear();
    this.detail.clear();
    this.pad.clear();
    this.shadeLayer.clear();
    this.ringsFront.clear();
    this.padLongitudeRad = pad?.longitudeRad ?? null;
    this.radiusM = bodyRadiusM;
    // What of the ground can be on screen: the ground lies anywhere between the radius and the highest hills, so test the
    // radius, the ground under the camera and the hilltops (a camera on a hill sees ground far above the bare radius).
    const groundHereR = bodyRadiusM + (style.heightAt ? style.heightAt(view.focusAngleRad - bodyRotationRad) : 0);
    const halves = [bodyRadiusM, groundHereR, bodyRadiusM + (style.terrainMaxM ?? 0)]
      .map((r) => visibleHalfAngle(view, r))
      .filter((h): h is number => h !== null);
    const halfAngle = halves.length > 0 ? Math.max(...halves) : null;
    // The planet's centre on screen, or nearly all its outline: draw it whole.
    const whole = halfAngle !== null && (halfAngle >= Math.PI * 0.98 || view.focusDistanceM <= view.viewRadiusM * 1.02);

    // The world's shape (Milestone LF, SFS style): the same faceted outline as the map and the world seen whole.
    const frame: PlanetFrame = {
      cx: view.centreX,
      cy: view.centreY,
      k: 1,
      flip: false,
      rotationRad: bodyRotationRad,
      // The face's slight extra turn, shared with the map (still once the world fills the view).
      faceSpinRad: faceSpinRad(style.planetId ?? 'flight-body', bodyRotationRad, bodyRadiusM * view.zoom),
      radiusM: bodyRadiusM,
      n: facetCount(bodyRadiusM, view.zoom, whole ? 8192 : undefined),
      heightAt: style.heightAt,
    };
    this.frame = frame;
    const look: PlanetLook = {
      groundColor: style.groundColor,
      soilColor: style.soilColor,
      surface: style.surface,
      seaColor: style.seaColor,
      padLongitudeRad: this.padLongitudeRad,
      gasGiant: style.gasGiant,
      cloudColor: style.cloudColor,
      hazeColor: style.hazeColor,
      planetId: style.planetId,
      rings: style.rings,
      floorDepthM: style.floorDepthM,
      biomes: style.biomes,
    };

    // Gas giants: one drawing at every zoom (cloud layers, bands, storm, wisps), whole or the piece in view, with rings and
    // no solid ground at the cloud tops or crush floor.
    if (isGasGiantLook(look)) {
      const rings = resolveRings(look);
      const floorDepthM = style.floorDepthM ?? defaultFloorDepthM(style.planetId, bodyRadiusM);
      const piece = whole ? null : gasGiantPiece(view, bodyRadiusM, floorDepthM);
      if (rings) {
        const back = whole ? undefined : visibleRingIntervals(view, bodyRadiusM, rings, 'back');
        if (!back || back.length > 0) drawGasGiantRings(this.ringsBack, frame, look, 'back', back);
      }
      if (whole || piece) drawGasGiant(this.soil, this.surface, frame, look, view.zoom, piece);
      if (style.sunRad !== undefined && (whole || piece)) drawNight(this.shadeLayer, frame, style.sunRad, piece);
      if (rings) {
        const front = whole ? undefined : visibleRingIntervals(view, bodyRadiusM, rings, 'front');
        if (!front || front.length > 0) drawGasGiantRings(this.ringsFront, frame, look, 'front', front);
      }
      return;
    }

    // The decorative haze hills only on a world without real terrain: where the ground has hills of its own, they would read
    // as solid ground the rocket passes in front of or sinks into.
    if (style.surface && !style.heightAt) this.drawHills(view, bodyRadiusM, bodyRotationRad, style);

    if (halfAngle === null) {
      // Either the ground is out of view, or the camera is deep inside it.
      if (view.focusDistanceM < groundHereR) {
        const reach = view.viewRadiusM * 1.5;
        this.soil.rect(-reach, -reach, 2 * reach, 2 * reach).fill(style.soilColor);
      }
      return;
    }

    if (whole) {
      drawPlanet(this.soil, frame, look, view.zoom, null);
      if (style.sunRad !== undefined) drawNight(this.shadeLayer, frame, style.sunRad);
      return;
    }
    // The filled piece: a wedge from the centre wide enough to hold the whole view (its sides touch the view's circle), so no
    // part of the planet on screen is left out, however much of it shows.
    const fill = Math.asin(Math.min(1, (view.viewRadiusM * 1.02) / view.focusDistanceM));
    const half = view.viewRadiusM * 1.1;
    // The camera sits at the drawing's origin; the box keeps the world's face shapes near the view.
    const piece = { fromRad: view.focusAngleRad - fill, toRad: view.focusAngleRad + fill, deepRadiusM: 0, box: { x0: -half, y0: -half, x1: half, y1: half } };
    drawPlanet(this.soil, frame, look, view.zoom, piece);
    // 2026-12-20: soft mountains and hills on the horizon behind the ground (drawing only).
    if (style.surface) {
      drawBackdropRidges(this.hills, view, bodyRadiusM, bodyRotationRad, halfAngle, {
        surface: style.surface,
        groundColor: style.groundColor,
        ...(style.hazeColor !== undefined ? { hazeColor: style.hazeColor } : {}),
        ...(style.biomes ? { biomes: style.biomes } : {}),
        ...(style.heightAt ? { heightAt: style.heightAt } : {}),
        ...(style.terrainMaxM !== undefined ? { terrainMaxM: style.terrainMaxM } : {}),
        dark: style.sunRad === undefined ? 0 : nightShade(Math.cos(view.focusAngleRad - style.sunRad)),
      });
    }
    this.drawSurfaceBands(view, bodyRadiusM, bodyRotationRad, halfAngle, style);
    if (style.surface) this.drawDetail(view, bodyRadiusM, bodyRotationRad, halfAngle, style);
    if (pad) this.drawPad(view, bodyRadiusM, bodyRotationRad + pad.longitudeRad, halfAngle);
    if (style.sunRad !== undefined) drawNight(this.shadeLayer, frame, style.sunRad, piece);
  }

  /** Metres along the ground from the pad to a body-fixed longitude (Infinity with no pad). */
  private fromPadM(longitudeRad: number): number {
    if (this.padLongitudeRad === null) return Infinity;
    let d = longitudeRad - this.padLongitudeRad;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return Math.abs(d) * this.radiusM;
  }

  /** Height of the distant hills at a body-fixed longitude (m), fading to nothing near the pad and at sea. */
  private hillHeightM(longitudeRad: number, style: GroundStyle): number {
    const kind = style.surface!;
    const x = longitudeRad * this.radiusM;
    let h = 0.55 * valueNoise(x / 7000, 1) + 0.3 * valueNoise(x / 2200, 2) + 0.15 * valueNoise(x / 650, 4);
    h = Math.max(0, h - 0.25) / 0.75;
    const padFade = Math.min(1, Math.max(0, (this.fromPadM(longitudeRad) - PAD_CLEAR_M * 0.5) / PAD_CLEAR_M));
    if (isSea(this.look(style), this.radiusM, longitudeRad)) return 0;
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

  /**
   * Bands along the ground at regular intervals, so speed over the ground is visible: every other band a shade darker in the
   * ground layer, every tenth darker still. Drawn over the layers, on the same facets; none on the sea.
   */
  private drawSurfaceBands(view: ArcView, bodyRadiusM: number, bodyRotationRad: number, halfAngle: number, style: GroundStyle): void {
    const frame = this.frame!;
    const { topM, groundM } = surfaceStripDepths(bodyRadiusM, view.zoom);
    const spacingM = MARK_SPACINGS_M.find((spacing) => spacing * view.zoom >= MIN_MARK_PX) ?? MARK_SPACINGS_M.at(-1)!;
    const stepRad = spacingM / bodyRadiusM;
    // Band k covers body-fixed longitudes [k, k + 1) · stepRad.
    const first = Math.floor((view.focusAngleRad - halfAngle - bodyRotationRad) / stepRad);
    const last = Math.floor((view.focusAngleRad + halfAngle - bodyRotationRad) / stepRad);
    if (last - first > 2000) return;
    const subtle = style.surface !== undefined;
    for (let k = first; k <= last; k += 1) {
      const tenth = k % 10 === 0;
      if (!tenth && Math.abs(k) % 2 === 0) continue;
      if (isSea(this.look(style), bodyRadiusM, k * stepRad + stepRad / 2)) continue;
      const from = bodyRotationRad + k * stepRad;
      const to = from + stepRad;
      const points: number[] = [];
      pushSurface(points, frame, from, to, subtle ? topM : 0);
      pushSurface(points, frame, to, from, groundM);
      // In the ground's own colour there, biome blends included.
      const ground = biomeGroundColorAt(style.biomes, k * stepRad + stepRad / 2, style.groundColor);
      this.surface.poly(points).fill(shade(ground, tenth ? (subtle ? 0.93 : 0.7) : subtle ? 0.975 : 0.86));
    }
  }

  private look(style: GroundStyle): PlanetLook {
    return { groundColor: style.groundColor, soilColor: style.soilColor, surface: style.surface, seaColor: style.seaColor, padLongitudeRad: this.padLongitudeRad, biomes: style.biomes };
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
    for (let k = first; k <= last; k += 1) {
      const lon = k * stepRad;
      if (this.fromPadM(lon) < 22) continue;
      if (isSea(this.look(style), radiusM, lon)) continue;
      // Nothing grows or lies loose on an ice cap; elsewhere the small things take the biome's colour.
      if (style.biomes && biomeAt(style.biomes, lon)?.kind === 'ice') continue;
      const groundHere = biomeGroundColorAt(style.biomes, lon, style.groundColor);
      const dark = shade(groundHere, 0.82);
      const rockColor = kind === 'grass' ? 0x8a8a84 : kind === 'scorched' ? 0x3a2a24 : shade(groundHere, 0.8);
      const r = hash01(k);
      const r2 = hash01(k + 101);
      const a = rotationRad + lon + (r2 - 0.5) * stepRad * 0.8;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const sx = -uy;
      const sy = ux;
      const groundR = radiusM + facetHeightM(this.frame!, a - rotationRad);
      const bx = view.centreX + groundR * ux;
      const by = view.centreY + groundR * uy;
      const at = (across: number, up: number): [number, number] => [bx + sx * across + ux * up, by + sy * across + uy * up];
      if (kind === 'grass' && r < 0.5) {
        // Fine grass: a few thin dark blades, low and close to the surface colour.
        const h = 0.25 + r2 * 0.35;
        for (const dx of [-0.3, -0.1, 0.12, 0.28]) {
          g.poly([...at(dx - 0.03, 0), ...at(dx + 0.03, 0), ...at(dx + 0.05 * Math.sign(dx), h)]).fill({ color: dark, alpha: 0.55 });
        }
      } else if (r < (kind === 'grass' ? 0.56 : 0.42)) {
        // A rock, half sunk.
        const s = 0.2 + r2 * (kind === 'rock' || kind === 'regolith' ? 0.8 : 0.4);
        g.poly([...at(-s, -0.1), ...at(-s * 0.7, s * 0.55), ...at(s * 0.1, s * 0.75), ...at(s * 0.8, s * 0.4), ...at(s, -0.1)]).fill(rockColor);
        g.poly([...at(-s * 0.6, s * 0.5), ...at(s * 0.1, s * 0.7), ...at(s * 0.05, s * 0.4)]).fill({ color: 0xffffff, alpha: 0.08 });
      } else if (kind === 'sand' && r < 0.7) {
        // A ripple.
        g.poly([...at(-1.2, 0), ...at(0, 0.12), ...at(1.2, 0)]).fill({ color: shade(groundHere, 1.06), alpha: 0.7 });
      } else if (kind === 'scorched' && r < 0.6) {
        // A glowing crack.
        g.poly([...at(-0.6, 0.02), ...at(0, -0.4), ...at(0.6, 0.02)]).fill({ color: 0xc85a24, alpha: 0.6 });
      } else if (kind === 'regolith' && r < 0.62) {
        // A small crater's rim.
        const s = 0.8 + r2 * 1.6;
        g.poly([...at(-s, 0), ...at(-s * 0.8, s * 0.22), ...at(-s * 0.55, 0)]).fill(shade(groundHere, 1.08));
        g.poly([...at(s * 0.55, 0), ...at(s * 0.8, s * 0.22), ...at(s, 0)]).fill(shade(groundHere, 0.85));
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
