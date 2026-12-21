import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { worldToScreen, type Camera } from '../render/camera';
import { cameraPose, FOV_DEG } from './camera3d';

const cam: Camera = { focus: { x: 1000, y: 640000 }, zoom: 14, rotationRad: 0.4, screenWidth: 1600, screenHeight: 900 };

function project(tilt: number, turn: number, dx: number, dy: number): { x: number; y: number } {
  const pose = cameraPose(cam, tilt, turn);
  const c = new PerspectiveCamera(FOV_DEG, cam.screenWidth / cam.screenHeight, 0.1, 1e6);
  c.position.set(...pose.position);
  c.up.set(...pose.up);
  c.lookAt(0, 0, 0);
  c.updateMatrixWorld();
  const p = new Vector3(dx, dy, 0).project(c);
  return { x: ((p.x + 1) / 2) * cam.screenWidth, y: ((1 - p.y) / 2) * cam.screenHeight };
}

describe('3D look camera', () => {
  it('with no tilt shows the plane exactly as the 2D camera does', () => {
    for (const [dx, dy] of [[0, 0], [10, 0], [0, 10], [-20, 7]] as const) {
      const p3 = project(0, 0, dx, dy);
      const p2 = worldToScreen(cam, { x: cam.focus.x + dx, y: cam.focus.y + dy });
      expect(p3.x).toBeCloseTo(p2.x, 6);
      expect(p3.y).toBeCloseTo(p2.y, 6);
    }
  });

  it('keeps the focus at the middle of the screen at any tilt or turn', () => {
    const p = project(0.3, 0.5, 0, 0);
    expect(p.x).toBeCloseTo(cam.screenWidth / 2, 6);
    expect(p.y).toBeCloseTo(cam.screenHeight / 2, 6);
  });

  it('keeps the screen up as up when tilted, so the 2D overlay stays close near the focus', () => {
    const p3 = project(0.26, 0, 0, 5);
    const p2 = worldToScreen(cam, { x: cam.focus.x - Math.sin(cam.rotationRad) * 5, y: cam.focus.y + Math.cos(cam.rotationRad) * 5 });
    // A point 5 m up the screen stays on the same vertical line, within the tilt's foreshortening.
    const up = project(0.26, 0, -Math.sin(cam.rotationRad) * 5, Math.cos(cam.rotationRad) * 5);
    expect(up.x).toBeCloseTo(cam.screenWidth / 2, 3);
    expect(Math.abs(up.y - p2.y)).toBeLessThan(5 * cam.zoom * 0.1);
    expect(p3).toBeTruthy();
  });
});
