import { PALETTE, shade } from '../palette';
import { flange, grille, led, lod, pipe, rivets, stringers, type Pen } from './kit';

/** Control (Milestone PA, family E): the reaction wheel and the RCS block. */

/**
 * A reaction wheel: a dark steel housing between two bolted flanges, conduits at its flanks, its flywheel (rim, six spokes, gold
 * hub) seen through a round window, and a control box with two status lights.
 */
export function drawReactionWheel(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  for (const side of [-1, 1]) pipe(g, cx + side * r * 0.8, y + h * 0.1, y + h * 0.9, r * 0.06, PALETTE.metalBlack);
  g.rect(cx - r, y + h * 0.1, d, h * 0.8).fill(PALETTE.metalDark);
  stringers(g, cx, y + h * 0.1, y + h * 0.9, r, r, 8, shade(PALETTE.metalDark, 1.2), d * 0.012, 2);
  flange(g, cx, y, r, h * 0.12, PALETTE.metalMid);
  flange(g, cx, y + h * 0.88, r, h * 0.12, PALETTE.metalMid, true);
  // The flywheel through its window.
  const wy = y + h * 0.54;
  const wr = Math.min(r * 0.42, h * 0.3);
  g.circle(cx, wy, wr * 1.12).fill(PALETTE.metalMid);
  g.circle(cx, wy, wr).fill(PALETTE.metalBlack);
  g.circle(cx, wy, wr * 0.86).fill(shade(PALETTE.metalDark, 1.05));
  if (lod(1)) {
    for (let k = 0; k < 6; k += 1) {
      const a = (k * Math.PI) / 3 + 0.3;
      const nx = -Math.sin(a) * wr * 0.07;
      const ny = Math.cos(a) * wr * 0.07;
      g.poly([cx + nx, wy + ny, cx + Math.cos(a) * wr * 0.8 + nx, wy + Math.sin(a) * wr * 0.8 + ny, cx + Math.cos(a) * wr * 0.8 - nx, wy + Math.sin(a) * wr * 0.8 - ny, cx - nx, wy - ny]).fill(PALETTE.metalLight);
    }
  }
  g.circle(cx, wy, wr * 0.22).fill(PALETTE.foilGold);
  // The control box beside it.
  const bx = cx + r * 0.62;
  g.rect(bx - r * 0.16, y + h * 0.26, r * 0.32, h * 0.44).fill(PALETTE.metalBlack);
  led(g, bx, y + h * 0.58, h * 0.025, PALETTE.accentGreen);
  led(g, bx, y + h * 0.46, h * 0.025, PALETTE.accentAmber);
  grille(g, bx, y + h * 0.33, r * 0.22, h * 0.08, 4, PALETTE.metalDark);
}

/**
 * An RCS block: a mounting plate against the hull, a white quad housing with a feed line, and three cone nozzles (up, down and
 * outward) with dark throats. `outward` is the drawing's side away from the hull (+1 or −1).
 */
export function drawRcsBlock(g: Pen, cx: number, y: number, h: number, d: number, outward: number): void {
  const half = d / 2;
  const plateX = cx - outward * half;
  g.rect(outward > 0 ? plateX : plateX - d * 0.16, y + h * 0.18, d * 0.16, h * 0.64).fill(PALETTE.metalDark);
  // The housing.
  const hx = cx - outward * half * 0.05;
  const hw = d * 0.56;
  const hh = h * 0.44;
  g.roundRect(hx - hw / 2, y + h / 2 - hh / 2, hw, hh, hw * 0.18).fill(PALETTE.hullWhite);
  g.rect(hx - hw / 2, y + h / 2 - hh * 0.1, hw, hh * 0.2).fill(PALETTE.accentOrange);
  rivets(g, hx, y + h / 2 + hh * 0.32, hw / 2, d * 0.02, PALETTE.metalMid, d * 0.1, 2);
  // The nozzles: narrow at the housing, flared at the mouth, with a dark throat.
  const nozzle = Math.min(d * 0.3, h * 0.2);
  const cone = (x0: number, y0: number, x1: number, y1: number): void => {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const a = nozzle * 0.22;
    const b = nozzle * 0.5;
    g.poly([x0 + nx * a, y0 + ny * a, x1 + nx * b, y1 + ny * b, x1 - nx * b, y1 - ny * b, x0 - nx * a, y0 - ny * a]).fill(PALETTE.metalDark);
    const m = 0.82;
    const mx = x0 + (x1 - x0) * m;
    const my = y0 + (y1 - y0) * m;
    g.poly([mx + nx * b * 0.95, my + ny * b * 0.95, x1 + nx * b, y1 + ny * b, x1 - nx * b, y1 - ny * b, mx - nx * b * 0.95, my - ny * b * 0.95]).fill(PALETTE.lipHot);
  };
  cone(hx, y + h / 2 + hh / 2, hx, y + h);
  cone(hx, y + h / 2 - hh / 2, hx, y);
  cone(hx + outward * hw / 2, y + h / 2, cx + outward * half, y + h / 2);
  pipe(g, plateX + outward * d * 0.12, y + h * 0.12, y + h * 0.3, d * 0.03, PALETTE.metalBlack);
}
