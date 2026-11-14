import type { Graphics } from 'pixi.js';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { PALETTE } from '../palette';

/**
 * Draws a vessel from its parts. Coordinates are metres with the origin at
 * the centre of the core column's base, x across and y up the axis, so the
 * drawing only needs to change when the parts do. The sim's "left" (positive
 * across, counter-clockwise from the axis) is −x here: with the nose up, it is
 * on the left of the screen.
 */
export function drawVessel(g: Graphics, assembly: Assembly): void {
  g.clear();
  // Side parts behind, then each column bottom first, so each part overlaps the one below it cleanly.
  for (const part of assembly.sideParts) drawPart(g, part);
  for (const column of [...assembly.columns].reverse()) {
    for (let index = column.length - 1; index >= 0; index -= 1) drawPart(g, column[index]!);
  }
}

/** Where a part is drawn across: the sim's positive across is the drawing's −x. */
export const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

function drawPart(g: Graphics, part: StackPart): void {
  const y = part.bottomM;
  const h = part.heightM;
  const d = part.diameterM;
  const half = d / 2;
  const cx = drawnX(part);
  /** A polygon given relative to the part's centre line. */
  const poly = (points: number[]) => g.poly(points.map((value, index) => (index % 2 === 0 ? value + cx : value)));
  const rect = (x: number, ry: number, w: number, rh: number) => g.rect(cx + x, ry, w, rh);

  if (part.def.command) {
    poly([-half, y, half, y, 0.3 * d, y + h, -0.3 * d, y + h]).fill(PALETTE.capsule);
    rect(-half, y, d, h * 0.12).fill(PALETTE.capsuleShade);
    g.circle(cx, y + h * 0.55, d * 0.12).fill(PALETTE.window);
  } else if (part.def.tank) {
    const band = Math.min(0.14, h * 0.12);
    rect(-half, y, d, h).fill(PALETTE.tank);
    rect(-half, y, d, band).fill(PALETTE.tankBand);
    rect(-half, y + h - band, d, band).fill(PALETTE.tankBand);
    // A shaded side gives the cylinder some roundness.
    rect(half * 0.45, y, half * 0.55, h).fill({ color: 0x000000, alpha: 0.08 });
  } else if (part.def.engine) {
    const blockBottom = y + h * 0.6;
    poly([-0.2 * d, blockBottom, 0.2 * d, blockBottom, 0.4 * d, y, -0.4 * d, y]).fill(PALETTE.engineBell);
    rect(-0.3 * d, blockBottom, 0.6 * d, h * 0.4).fill(PALETTE.engineBlock);
  } else if (part.def.decoupler || part.def.radialDecoupler) {
    rect(-half, y, d, h).fill(PALETTE.decoupler);
    if (part.def.decoupler) rect(-half, y + h * 0.3, d, h * 0.4).fill(PALETTE.decouplerStripe);
    else rect(-half * 0.4, y, d * 0.4, h).fill(PALETTE.decouplerStripe);
  } else if (part.def.parachute) {
    g.roundRect(cx - half, y, d, h, Math.min(half, h) * 0.6).fill(PALETTE.parachutePack);
    rect(-half, y, d, h * 0.25).fill(PALETTE.capsuleShade);
  } else if (part.def.shape === 'cone') {
    // An ogive: curved sides closing to a small rounded tip.
    const points: number[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      points.push(half * (0.06 + 0.94 * (1 - t) ** 0.62), y + h * t);
    }
    for (let i = steps; i >= 0; i -= 1) points.push(-points[i * 2]!, points[i * 2 + 1]!);
    poly(points).fill(PALETTE.capsule);
    rect(-half, y, d, Math.min(0.1, h * 0.1)).fill(PALETTE.tankBand);
  } else {
    rect(-half, y, d, h).fill(PALETTE.tankBand);
  }
}

/** Width of the nozzle exit of the engine at the bottom of a stack, or 0 if there is none. */
export function nozzleWidthM(assembly: Assembly): number {
  const lowest = assembly.core.at(-1);
  return lowest?.def.engine ? lowest.diameterM * 0.8 : 0;
}
