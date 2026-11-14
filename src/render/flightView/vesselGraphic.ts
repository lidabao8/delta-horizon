import type { Graphics } from 'pixi.js';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { PALETTE } from '../palette';

/**
 * Draws a vessel from its parts. Coordinates are metres with the origin at
 * the centre of the stack's base, x across and y up the axis, so the drawing
 * only needs to change when the parts do.
 */
export function drawVessel(g: Graphics, assembly: Assembly): void {
  g.clear();
  // Bottom first, so each part overlaps the one below it cleanly.
  for (let index = assembly.parts.length - 1; index >= 0; index -= 1) {
    drawPart(g, assembly.parts[index]!);
  }
}

function drawPart(g: Graphics, part: StackPart): void {
  const y = part.bottomM;
  const h = part.heightM;
  const d = part.diameterM;
  const half = d / 2;

  if (part.def.command) {
    g.poly([-half, y, half, y, 0.3 * d, y + h, -0.3 * d, y + h]).fill(PALETTE.capsule);
    g.rect(-half, y, d, h * 0.12).fill(PALETTE.capsuleShade);
    g.circle(0, y + h * 0.55, d * 0.12).fill(PALETTE.window);
  } else if (part.def.tank) {
    const band = Math.min(0.14, h * 0.12);
    g.rect(-half, y, d, h).fill(PALETTE.tank);
    g.rect(-half, y, d, band).fill(PALETTE.tankBand);
    g.rect(-half, y + h - band, d, band).fill(PALETTE.tankBand);
    // A shaded side gives the cylinder some roundness.
    g.rect(half * 0.45, y, half * 0.55, h).fill({ color: 0x000000, alpha: 0.08 });
  } else if (part.def.engine) {
    const blockBottom = y + h * 0.6;
    g.poly([-0.2 * d, blockBottom, 0.2 * d, blockBottom, 0.4 * d, y, -0.4 * d, y]).fill(PALETTE.engineBell);
    g.rect(-0.3 * d, blockBottom, 0.6 * d, h * 0.4).fill(PALETTE.engineBlock);
  } else if (part.def.decoupler) {
    g.rect(-half, y, d, h).fill(PALETTE.decoupler);
    g.rect(-half, y + h * 0.3, d, h * 0.4).fill(PALETTE.decouplerStripe);
  } else if (part.def.parachute) {
    g.roundRect(-half, y, d, h, Math.min(half, h) * 0.6).fill(PALETTE.parachutePack);
    g.rect(-half, y, d, h * 0.25).fill(PALETTE.capsuleShade);
  } else if (part.def.shape === 'cone') {
    // An ogive: curved sides closing to a small rounded tip.
    const points: number[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      points.push(half * (0.06 + 0.94 * (1 - t) ** 0.62), y + h * t);
    }
    for (let i = steps; i >= 0; i -= 1) points.push(-points[i * 2]!, points[i * 2 + 1]!);
    g.poly(points).fill(PALETTE.capsule);
    g.rect(-half, y, d, Math.min(0.1, h * 0.1)).fill(PALETTE.tankBand);
  } else {
    g.rect(-half, y, d, h).fill(PALETTE.tankBand);
  }
}

/** Width of the nozzle exit of the engine at the bottom of a stack, or 0 if there is none. */
export function nozzleWidthM(assembly: Assembly): number {
  const lowest = assembly.parts.at(-1);
  return lowest?.def.engine ? lowest.diameterM * 0.8 : 0;
}
