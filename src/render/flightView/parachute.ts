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

  // The canopy: a dome above a flat rim, in alternating gores (Milestone PA): a main chute in red and white, a drogue (small) in
  // orange and white with more, narrower gores. Seams are a darker shade of each gore, not a black outline.
  const drogue = dragAreaM2 < 100;
  const gores = drogue ? 8 : 6;
  const colours = drogue ? [PALETTE.packCanvas, PALETTE.chuteWhite] : [PALETTE.chuteRed, PALETTE.chuteWhite];
  const dome = (x: number): number => lineLengthM + domeM * Math.sqrt(Math.max(0, 1 - (x / radiusM) ** 2));
  for (let gore = 0; gore < gores; gore += 1) {
    const left = -radiusM + (2 * radiusM * gore) / gores;
    const right = left + (2 * radiusM) / gores;
    const points: number[] = [left, lineLengthM];
    for (let i = 0; i <= 4; i += 1) {
      const x = left + ((right - left) * i) / 4;
      points.push(x, dome(x));
    }
    points.push(right, lineLengthM);
    const colour = colours[gore % 2]!;
    g.poly(points).fill(colour).stroke({ width: lineWidth * 0.8, color: shade(colour, 0.72), alpha: 0.9 });
  }
  // A band of reinforcing tape round the canopy, the crown vent, and the rim's skirt.
  for (let i = 0; i < 12; i += 1) {
    const x0 = -radiusM + (2 * radiusM * i) / 12;
    const x1 = x0 + (2 * radiusM) / 12;
    const k = 0.55;
    g.poly([x0, lineLengthM + (dome(x0) - lineLengthM) * k, x1, lineLengthM + (dome(x1) - lineLengthM) * k, x1, lineLengthM + (dome(x1) - lineLengthM) * k + lineWidth * 1.4, x0, lineLengthM + (dome(x0) - lineLengthM) * k + lineWidth * 1.4]).fill({ color: PALETTE.packStrap, alpha: 0.35 });
  }
  g.circle(0, dome(0) - lineWidth * 0.5, Math.max(lineWidth * 1.6, radiusM * 0.06)).fill({ color: PALETTE.metalBlack, alpha: 0.75 });
  g.rect(-radiusM, lineLengthM - lineWidth, 2 * radiusM, lineWidth * 2).fill({ color: shade(colours[0]!, 0.6), alpha: 0.8 });
}
