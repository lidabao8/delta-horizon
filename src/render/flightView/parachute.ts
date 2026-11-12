import type { Graphics } from 'pixi.js';
import { PALETTE, shade } from '../palette';

/**
 * Draws an open parachute. The origin is where the lines join the vessel and
 * the canopy trails along +y. `open` is how far it has opened, 0–1.
 */
export function drawParachute(g: Graphics, dragAreaM2: number, open: number): void {
  g.clear();
  if (open <= 0) return;

  // A canopy with drag coefficient about 1.5: Cd·A = 1.5 · π r².
  const fullRadiusM = Math.sqrt(dragAreaM2 / (1.5 * Math.PI));
  const radiusM = fullRadiusM * (0.25 + 0.75 * open);
  const lineLengthM = fullRadiusM * 1.6;
  const domeM = radiusM * (0.45 + 0.35 * open);

  const lineWidth = Math.max(0.06, fullRadiusM * 0.012);
  for (const fraction of [-1, -0.5, 0, 0.5, 1]) {
    g.moveTo(0, 0).lineTo(fraction * radiusM, lineLengthM);
  }
  g.stroke({ width: lineWidth, color: 0xcfd6e2, alpha: 0.9 });

  // The canopy: a dome above a flat rim, in alternating gores.
  const gores = 6;
  for (let gore = 0; gore < gores; gore += 1) {
    const left = -radiusM + (2 * radiusM * gore) / gores;
    const right = left + (2 * radiusM) / gores;
    const dome = (x: number): number => lineLengthM + domeM * Math.sqrt(Math.max(0, 1 - (x / radiusM) ** 2));
    const points: number[] = [left, lineLengthM];
    for (let i = 0; i <= 4; i += 1) {
      const x = left + ((right - left) * i) / 4;
      points.push(x, dome(x));
    }
    points.push(right, lineLengthM);
    g.poly(points).fill(gore % 2 === 0 ? PALETTE.parachutePack : shade(PALETTE.capsule, 1));
  }
}
