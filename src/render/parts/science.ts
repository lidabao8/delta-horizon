import { PALETTE, shade } from '../palette';
import { grille, led, lod, type Pen } from './kit';

/**
 * Science instruments (Milestone PA, family F). Each sits on a small bolted foot and keeps its own colour and silhouette:
 * the thermometer a silver canister with a red probe head, the barometer a gold drum with a blue band and vents, the magnetometer a
 * white box with two booms ending in red sensor balls, the seismometer a white box on an orange plate with a ground spike.
 * `cx` the centre, `bottom` the base, `w` wide, `h` tall.
 */

/** A small bolted foot plate. */
function foot(g: Pen, cx: number, bottom: number, w: number, h: number, wide = 0.6): void {
  g.rect(cx - w * wide * 0.5, bottom, w * wide, h * 0.1).fill(PALETTE.metalDark);
  if (lod(2)) for (const k of [-1, 1]) g.circle(cx + k * w * wide * 0.36, bottom + h * 0.05, h * 0.025).fill(PALETTE.bolt);
}

export function drawThermometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  foot(g, cx, bottom, w, h);
  g.roundRect(cx - w * 0.2, bottom + h * 0.1, w * 0.4, h * 0.56, w * 0.05).fill(PALETTE.metalLight);
  g.rect(cx - w * 0.2, bottom + h * 0.44, w * 0.4, h * 0.07).fill(PALETTE.metalMid);
  if (lod(2)) g.rect(cx - w * 0.12, bottom + h * 0.18, w * 0.05, h * 0.22).fill(shade(PALETTE.metalLight, 1.12));
  g.rect(cx - w * 0.03, bottom + h * 0.66, w * 0.06, h * 0.22).fill(PALETTE.metalMid);
  g.circle(cx, bottom + h * 0.86, w * 0.11).fill(PALETTE.accentRed);
  if (lod(2)) g.circle(cx - w * 0.03, bottom + h * 0.89, w * 0.03).fill(shade(PALETTE.accentRed, 1.5));
}

export function drawBarometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  foot(g, cx, bottom, w, h, 0.72);
  g.rect(cx - w * 0.3, bottom + h * 0.1, w * 0.6, h * 0.72).fill(PALETTE.foilGold);
  g.rect(cx - w * 0.3, bottom + h * 0.44, w * 0.6, h * 0.18).fill(PALETTE.accentBlue);
  grille(g, cx, bottom + h * 0.26, w * 0.44, h * 0.12, 4, PALETTE.foilGoldDark);
  g.roundRect(cx - w * 0.33, bottom + h * 0.8, w * 0.66, h * 0.12, h * 0.04).fill(PALETTE.metalLight);
  g.rect(cx - w * 0.05, bottom + h * 0.9, w * 0.1, h * 0.1).fill(PALETTE.metalMid);
}

export function drawMagnetometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  foot(g, cx, bottom, w, h);
  g.roundRect(cx - w * 0.28, bottom + h * 0.1, w * 0.56, h * 0.5, w * 0.04).fill(PALETTE.hullWhite);
  g.rect(cx - w * 0.28, bottom + h * 0.28, w * 0.56, h * 0.1).fill(PALETTE.accentAmber);
  led(g, cx - w * 0.16, bottom + h * 0.5, h * 0.03, PALETTE.accentGreen);
  // A boom straight up and one out to the side, each ending in a sensor ball.
  g.rect(cx - w * 0.03, bottom + h * 0.6, w * 0.06, h * 0.32).fill(PALETTE.metalMid);
  g.circle(cx, bottom + h * 0.92, w * 0.07).fill(PALETTE.accentRed);
  g.rect(cx + w * 0.28, bottom + h * 0.4, w * 0.2, h * 0.06).fill(PALETTE.metalMid);
  g.circle(cx + w * 0.48, bottom + h * 0.43, w * 0.06).fill(PALETTE.accentRed);
  if (lod(2)) for (const t of [0.7, 0.8]) g.rect(cx - w * 0.05, bottom + h * t, w * 0.1, h * 0.02).fill(PALETTE.metalDark);
}

export function drawSeismometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  g.poly([cx - w * 0.08, bottom + h * 0.12, cx + w * 0.08, bottom + h * 0.12, cx, bottom]).fill(PALETTE.metalBlack);
  g.rect(cx - w * 0.4, bottom + h * 0.1, w * 0.8, h * 0.12).fill(PALETTE.accentOrange);
  if (lod(2)) for (const k of [-1, 1]) g.circle(cx + k * w * 0.32, bottom + h * 0.16, h * 0.025).fill(PALETTE.bolt);
  g.roundRect(cx - w * 0.3, bottom + h * 0.22, w * 0.6, h * 0.5, w * 0.04).fill(PALETTE.hullWhite);
  g.rect(cx - w * 0.3, bottom + h * 0.6, w * 0.6, h * 0.04).fill(PALETTE.hullSeam);
  grille(g, cx - w * 0.08, bottom + h * 0.4, w * 0.26, h * 0.14, 3, PALETTE.metalMid);
  led(g, cx + w * 0.16, bottom + h * 0.42, h * 0.03, PALETTE.accentAmber);
  g.rect(cx + w * 0.2, bottom + h * 0.72, w * 0.035, h * 0.26).fill(PALETTE.metalMid);
  g.circle(cx + w * 0.218, bottom + h * 0.98, w * 0.03).fill(PALETTE.metalDark);
}
