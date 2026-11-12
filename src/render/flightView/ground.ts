import { Container, Graphics } from 'pixi.js';
import { PALETTE, shade } from '../palette';
import { arcSegments, pushArc, visibleHalfAngle, type ArcView } from './arc';

/** Candidate spacings for the surface markings, in metres along the ground. */
const MARK_SPACINGS_M = [10, 100, 1000, 10_000, 100_000, 1_000_000];
/** A marking should be at least this wide on screen. */
const MIN_MARK_PX = 70;

export interface GroundStyle {
  readonly groundColor: number;
  readonly soilColor: number;
}

export interface PadPlacement {
  /** Body-fixed longitude of the pad's centre. */
  readonly longitudeRad: number;
}

/**
 * The ground: only the arc of the body that is on screen, a surface layer
 * banded at regular intervals so speed over the ground is visible, and the
 * launch pad. All of it turns with the body.
 */
export class GroundLayer {
  readonly container = new Container();
  private readonly soil = new Graphics();
  private readonly surface = new Graphics();
  private readonly pad = new Graphics();

  constructor() {
    this.container.addChild(this.soil, this.surface, this.pad);
  }

  update(
    view: ArcView,
    bodyRadiusM: number,
    bodyRotationRad: number,
    style: GroundStyle,
    pad: PadPlacement | null,
  ): void {
    this.soil.clear();
    this.surface.clear();
    this.pad.clear();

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
      this.soil.circle(view.centreX, view.centreY, bodyRadiusM).fill(style.soilColor);
    } else {
      const from = view.focusAngleRad - halfAngle;
      const to = view.focusAngleRad + halfAngle;
      const points: number[] = [];
      pushArc(points, view, bodyRadiusM, from, to, arcSegments(2 * halfAngle, bodyRadiusM, view.zoom));
      // Close the shape well below the bottom of the screen.
      const deepRadiusM = Math.max(0, bodyRadiusM - 2.5 * view.viewRadiusM);
      pushArc(points, view, deepRadiusM, to, from, 1);
      this.soil.poly(points).fill(style.soilColor);
    }

    this.drawSurfaceBands(view, bodyRadiusM, bodyRotationRad, halfAngle, style);
    if (pad) this.drawPad(view, bodyRadiusM, bodyRotationRad + pad.longitudeRad, halfAngle);
  }

  /** The surface layer, in bands that alternate between two shades. */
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

    const colors = [style.groundColor, shade(style.groundColor, 0.86)];
    for (let k = first; k <= last; k += 1) {
      const from = bodyRotationRad + k * stepRad;
      const to = from + stepRad;
      const segments = arcSegments(stepRad, bodyRadiusM, view.zoom, 64);
      const points: number[] = [];
      pushArc(points, view, bodyRadiusM, from, to, segments);
      pushArc(points, view, bodyRadiusM - depthM, to, from, segments);
      // Every tenth band is darker still, as a longer-range reference.
      const color = k % 10 === 0 ? shade(style.groundColor, 0.7) : colors[Math.abs(k) % 2]!;
      this.surface.poly(points).fill(color);
    }
  }

  private drawPad(view: ArcView, bodyRadiusM: number, padAngleRad: number, halfAngle: number): void {
    const halfWidthM = 14;
    const towerOffsetM = 6;
    let offset = padAngleRad - view.focusAngleRad;
    offset -= 2 * Math.PI * Math.round(offset / (2 * Math.PI));
    if (Math.abs(offset) > halfAngle + 60 / bodyRadiusM) return;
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

    // A service tower beside the rocket: something fixed to judge lift-off against.
    const towerAngle = padAngleRad + towerOffsetM / bodyRadiusM;
    const up = { x: Math.cos(towerAngle), y: Math.sin(towerAngle) };
    const side = { x: -up.y, y: up.x };
    const base = {
      x: view.centreX + bodyRadiusM * up.x,
      y: view.centreY + bodyRadiusM * up.y,
    };
    const quad = (acrossM: number, bottomM: number, widthM: number, heightM: number): number[] => {
      const corner = (a: number, h: number): [number, number] => [
        base.x + side.x * a + up.x * h,
        base.y + side.y * a + up.y * h,
      ];
      return [
        ...corner(acrossM, bottomM),
        ...corner(acrossM + widthM, bottomM),
        ...corner(acrossM + widthM, bottomM + heightM),
        ...corner(acrossM, bottomM + heightM),
      ];
    };
    this.pad.poly(quad(-0.5, 0, 1, 15)).fill(PALETTE.padTower);
    this.pad.poly(quad(-1.2, 0, 2.4, 0.8)).fill(PALETTE.padEdge);
    for (const heightM of [4, 8, 12]) {
      this.pad.poly(quad(-0.5, heightM, 1, 0.25)).fill(PALETTE.padEdge);
    }
    this.pad.poly(quad(-0.3, 15, 0.6, 0.6)).fill(PALETTE.padLight);
  }
}
