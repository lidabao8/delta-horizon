import type { Graphics } from 'pixi.js';
import { PALETTE, shade } from '../palette';

/** Smooth 0..1 ramp of `x` between `a` and `b`. */
const ramp = (x: number, a: number, b: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ease-out with a small overshoot past 1 before settling (the canopy snapping full). */
const easeOutBack = (t: number): number => {
  const c = 1.9;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
};

/**
 * Draws a parachute opening and open. The origin is where the lines join the vessel and the canopy trails along +y. `open` is how far
 * it has opened, 0–1 (the sim's own fraction, so the drawn canopy is the drag the sim uses). The opening is drawn in stages (Milestone
 * PA): the pack's lid flies off and the lines pay out behind it; a long, fluttering, reefed streamer; then the canopy blossoms, swells a
 * little past full and settles. Fully open it breathes slowly with `timeS`.
 */
export function drawParachute(g: Graphics, dragAreaM2: number, open: number, timeS = 0): void {
  g.clear();
  if (open <= 0) return;

  // A canopy with drag coefficient about 1.5: Cd·A = 1.5 · π r².
  const fullRadiusM = Math.sqrt(dragAreaM2 / (1.5 * Math.PI));
  const lineWidth = Math.max(0.06, fullRadiusM * 0.012);
  const fullLinesM = fullRadiusM * 1.6;
  const drogue = dragAreaM2 < 100;
  const colours = drogue ? [PALETTE.packCanvas, PALETTE.chuteWhite] : [PALETTE.chuteRed, PALETTE.chuteWhite];

  // Stage 1: the lines pay out behind the packed canopy.
  const payout = ramp(open, 0, 0.18);
  if (open < 0.18) {
    const reach = fullLinesM * 1.25 * payout;
    const bag = Math.max(lineWidth * 3, fullRadiusM * 0.09);
    for (const k of [-0.5, 0, 0.5]) g.moveTo(0, 0).lineTo(k * bag, reach);
    g.stroke({ width: lineWidth, color: 0xcfd6e2, alpha: 0.9 });
    g.roundRect(-bag, reach, 2 * bag, bag * 2.2, bag * 0.6).fill(colours[0]!);
    g.rect(-bag, reach + bag * 0.9, 2 * bag, bag * 0.4).fill(shade(colours[0]!, 0.7));
    return;
  }
  // Stage 2: a reefed streamer, long and narrow, fluttering; stage 3: the blossom, with a small overshoot, then a slow breath.
  const blossom = ramp(open, 0.45, 1);
  const swell = open >= 1 ? 1 + 0.025 * Math.sin(timeS * 2.1) : easeOutBack(blossom);
  const flutter = blossom < 1 ? Math.sin(timeS * 23) * 0.06 * (1 - blossom) : 0;
  const radiusM = fullRadiusM * (0.12 + 0.88 * swell) * (1 + flutter);
  const lineLengthM = fullRadiusM * (1.6 + 0.9 * (1 - blossom));
  const domeM = fullRadiusM * (0.55 + 1.6 * (1 - blossom)) * (0.45 + 0.35 * blossom + (1 - blossom) * 0.6) * (open >= 1 ? 1 - 0.02 * Math.sin(timeS * 2.1) : 1);

  for (const fraction of [-1, -0.5, 0, 0.5, 1]) {
    g.moveTo(0, 0).lineTo(fraction * radiusM, lineLengthM);
  }
  g.stroke({ width: lineWidth, color: 0xcfd6e2, alpha: 0.9 });

  // The canopy: a dome above a flat rim, in alternating gores (Milestone PA): a main chute in red and white, a drogue (small) in
  // orange and white with more, narrower gores. Seams are a darker shade of each gore, not a black outline.
  const gores = drogue ? 8 : 6;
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
