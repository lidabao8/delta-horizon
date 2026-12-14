import { wrapPi } from '../sim/math/angles';
import type { Vec2 } from '../sim/math/vec2';

/**
 * The flight camera. All positions are float64 and relative to the centre of
 * the body being flown around; only differences from `focus` (small numbers)
 * are ever handed to PixiJS. This file has no PixiJS in it.
 */
export interface Camera {
  /** The world point at the centre of the screen. */
  readonly focus: Vec2;
  /** Pixels per metre. */
  readonly zoom: number;
  /**
   * How far the view is turned: the world direction π/2 + rotationRad points
   * up on screen. Zero means world +y is up.
   */
  readonly rotationRad: number;
  readonly screenWidth: number;
  readonly screenHeight: number;
}

/** Screen position (pixels, y down) of a world point. */
export function worldToScreen(camera: Camera, point: Vec2): Vec2 {
  const dx = point.x - camera.focus.x;
  const dy = point.y - camera.focus.y;
  const c = Math.cos(camera.rotationRad);
  const s = Math.sin(camera.rotationRad);
  // Turn the world by −rotation, then flip y for the screen.
  return {
    x: camera.screenWidth / 2 + (dx * c + dy * s) * camera.zoom,
    y: camera.screenHeight / 2 - (-dx * s + dy * c) * camera.zoom,
  };
}

/** The world point under a screen point: `worldToScreen` undone. */
export function screenToWorld(camera: Camera, screen: Vec2): Vec2 {
  const u = (screen.x - camera.screenWidth / 2) / camera.zoom;
  const w = -(screen.y - camera.screenHeight / 2) / camera.zoom;
  const c = Math.cos(camera.rotationRad);
  const s = Math.sin(camera.rotationRad);
  return { x: camera.focus.x + u * c - w * s, y: camera.focus.y + u * s + w * c };
}

/** Distance in metres from the focus to the farthest corner of the screen. */
export const viewRadiusM = (camera: Camera): number =>
  Math.hypot(camera.screenWidth, camera.screenHeight) / 2 / camera.zoom;

/** Milestone LF (B4.2): far enough out to see the whole of a world from low orbit, SFS-style, without the map. */
export const MIN_ZOOM = 0.00035;
export const MAX_ZOOM = 60;
export const DEFAULT_ZOOM = 14;

const smooth01 = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Milestone LF: how far the map has faded in over the flight view as it zooms out toward the hand-over (0 none, 1 fully):
 * from 6× to 1.6× the farthest zoom, so orbits appear well before the switch and the sun's glow is gone by then.
 */
export const mapFadeIn = (zoom: number): number => smooth01(Math.log((MIN_ZOOM * 6) / zoom) / Math.log(6 / 1.6));

/** How far the flight view has turned north up as it zooms out (0 not at all, 1 fully): from 40× to 21× the farthest zoom, well before the map fades in. */
export const northUpBlend = (zoom: number): number => smooth01(Math.log((MIN_ZOOM * 40) / zoom) / Math.log(40 / 21));

/** Zooms by a mouse-wheel delta, keeping within the allowed range. */
export const zoomByWheel = (zoom: number, wheelDeltaY: number): number =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * Math.exp(-wheelDeltaY * 0.0015)));

/**
 * Keeps the camera turned toward local vertical near a surface. Below
 * `fullBelowM` the view is fully aligned (the ground is level and "up" is
 * up); the alignment blends out by `noneAboveM`, above which the view holds
 * its orientation in non-rotating space.
 */
/**
 * 2026-12-13 (the user: "camera tilts to match planet when you enter atmosphere"): the altitudes between which the camera
 * turns to the local horizon. A world with air: from its top (none) down to 70% of it (full), so the view levels as the
 * vessel enters the air. An airless world keeps the tuning's fixed band.
 */
export function alignmentBand(atmosphereTopM: number | undefined, fallbackFullBelowM: number, fallbackNoneAboveM: number): { readonly fullBelowM: number; readonly noneAboveM: number } {
  if (!(atmosphereTopM && atmosphereTopM > 0)) return { fullBelowM: fallbackFullBelowM, noneAboveM: fallbackNoneAboveM };
  return { fullBelowM: atmosphereTopM * 0.7, noneAboveM: atmosphereTopM };
}

export class VerticalAlignment {
  /** How far local vertical has turned from world +y, tracked without wrapping so it never jumps. */
  private turnRad = 0;
  private previousVerticalRad: number | null = null;

  /** Returns the camera rotation for a vessel whose local vertical points at `verticalRad`. */
  update(verticalRad: number, altitudeM: number, fullBelowM: number, noneAboveM: number): number {
    if (this.previousVerticalRad === null) {
      this.turnRad = wrapPi(verticalRad - Math.PI / 2);
    } else {
      this.turnRad += wrapPi(verticalRad - this.previousVerticalRad);
    }
    this.previousVerticalRad = verticalRad;

    const t = Math.min(1, Math.max(0, (altitudeM - fullBelowM) / (noneAboveM - fullBelowM)));
    const weight = 1 - t * t * (3 - 2 * t); // smoothstep from 1 down to 0
    // While unaligned nothing is visible of the turn, so drop whole revolutions
    // and re-entry never has to unwind several orbits' worth.
    if (weight === 0) this.turnRad = wrapPi(this.turnRad);
    return weight * this.turnRad;
  }

  reset(): void {
    this.previousVerticalRad = null;
    this.turnRad = 0;
  }
}

/** How fast a wheel zoom eases to where it was sent, per second in log space: about 90% of the way in a quarter of a second. */
export const ZOOM_EASE_PER_S = 9;

/**
 * 2026-12-12: one frame of a zoom easing toward its target (both px per m), in log space, so every wheel step glides in
 * instead of jumping. After a long gap (a hidden tab) it lands on the target.
 */
export function easeZoom(zoom: number, target: number, dtS: number, ratePerS = ZOOM_EASE_PER_S): number {
  if (zoom === target || !(dtS > 0)) return zoom;
  if (dtS >= 0.5) return target;
  const next = zoom * Math.pow(target / zoom, 1 - Math.exp(-ratePerS * dtS));
  return Math.abs(Math.log(target / next)) < 1e-3 ? target : next;
}
