import type { Camera } from '../render/camera';

/**
 * The 3D look's camera (3D look plan, L1, 2026-12-21): a perspective camera that sees the flat game's plane from a small angle.
 * At the focus it shows the plane at exactly the 2D camera's scale and turn, so a 3D ship sits where the 2D ship would, and the
 * 2D effects drawn over it (particles, explosions, the re-entry and Mach shapes) stay on it near the focus. Pure numbers.
 *
 * Scene frame: the 2D camera's focus at the origin, the sim's x and y as the scene's x and y (y-up), +z out of the plane toward
 * the viewer when the tilt is zero.
 */

/** Vertical field of view (degrees). Narrow, so the perspective is gentle and the 2D overlay stays close. */
export const FOV_DEG = 30;

export interface CameraPose {
  /** Camera position, relative to the focus (m). */
  readonly position: readonly [number, number, number];
  /** The camera's up direction (unit). */
  readonly up: readonly [number, number, number];
  /** Distance from the camera to the focus (m). */
  readonly distanceM: number;
}

/**
 * Where the camera stands. `tiltRad` lifts it toward the screen's up direction (it then looks a little down on the plane);
 * `turnRad` swings it toward the screen's right. Both zero: straight at the plane, the same picture as the 2D view.
 */
export function cameraPose(camera: Camera, tiltRad: number, turnRad: number): CameraPose {
  // The world direction that points up on screen is π/2 + rotationRad; right on screen is rotationRad.
  const ux = Math.cos(Math.PI / 2 + camera.rotationRad);
  const uy = Math.sin(Math.PI / 2 + camera.rotationRad);
  const rx = Math.cos(camera.rotationRad);
  const ry = Math.sin(camera.rotationRad);
  const visibleHeightM = camera.screenHeight / camera.zoom;
  const distanceM = visibleHeightM / 2 / Math.tan(((FOV_DEG / 2) * Math.PI) / 180);
  // Out of the plane, then tipped toward screen-up by the tilt and toward screen-right by the turn.
  const cz = Math.cos(tiltRad) * Math.cos(turnRad);
  const cu = Math.sin(tiltRad);
  const cr = Math.cos(tiltRad) * Math.sin(turnRad);
  const dir: [number, number, number] = [ux * cu + rx * cr, uy * cu + ry * cr, cz];
  // Up: the screen's up, tipped back with the tilt (a hint: the camera squares it with its line of sight).
  const back = Math.sin(tiltRad);
  const up: [number, number, number] = [ux * Math.cos(tiltRad), uy * Math.cos(tiltRad), -back * Math.cos(turnRad)];
  const n = Math.hypot(up[0], up[1], up[2]) || 1;
  return {
    position: [dir[0] * distanceM, dir[1] * distanceM, dir[2] * distanceM],
    up: [up[0] / n, up[1] / n, up[2] / n],
    distanceM,
  };
}
