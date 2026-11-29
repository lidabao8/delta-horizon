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
  // Milestone LF: below about a third open it is a reefed streamer, long and narrow; then it blossoms into the dome.
  const blossom = Math.min(1, Math.max(0, (open - 0.3) / 0.7));
  const radiusM = fullRadiusM * (0.14 + 0.86 * blossom);
  const lineLengthM = fullRadiusM * (1.6 + 0.6 * (1 - blossom));
  const domeM = fullRadiusM * (0.55 + 0.8 * (1 - blossom)) * (0.45 + 0.35 * blossom + (1 - blossom) * 0.6);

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
    g.poly(points).fill(gore % 2 === 0 ? PALETTE.parachutePack : shade(PALETTE.capsule, 1)).stroke({ width: lineWidth, color: 0x17191d, alpha: 0.8 });
  }
  // The vent at the crown and the rim's skirt.
  g.rect(-radiusM, lineLengthM - lineWidth, 2 * radiusM, lineWidth * 2).fill({ color: 0x17191d, alpha: 0.6 });
}
