import { PALETTE, shade } from '../palette';
import { box, flange, grille, led, lod, stringers, type Pen } from './kit';

/**
 * Interstellar parts (Milestone I): ramjet scoops, magnetic sails, laser arrays, light sails, Whipple shields and the active dust
 * shield. Simple forms from the part-art kit, for a later polish. The fields themselves are far bigger than the part and are not
 * drawn.
 */

/** A Bussard ramjet or field coil: a wide intake ring at the top, a copper-wound throat, and a fusion chamber below. */
export function drawRamjet(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ringH = h * 0.18;
  // The chamber and throat, narrower than the ring.
  g.rect(cx - r * 0.7, y, d * 0.7, h - ringH).fill(PALETTE.hullWhite);
  stringers(g, cx, y, y + h - ringH, r * 0.7, r * 0.7, 8, PALETTE.hullSeam, d * 0.008, 1);
  const coils = 4;
  for (let k = 0; k < coils; k += 1) {
    const at = y + (h - ringH) * (0.35 + k * 0.14);
    g.rect(cx - r * 0.74, at, d * 0.74, h * 0.05).fill(PALETTE.copper);
  }
  if (lod(1)) grille(g, cx, y + h * 0.12, d * 0.5, h * 0.12, 5, PALETTE.metalMid);
  // The intake ring.
  const top = y + h - ringH;
  g.roundRect(cx - r, top, d, ringH, ringH / 2).fill(PALETTE.metalDark);
  g.rect(cx - r * 0.9, top + ringH * 0.35, d * 0.9, ringH * 0.3).fill(PALETTE.copper);
  if (lod(1)) g.rect(cx - r * 0.25, top + ringH * 0.42, d * 0.25, ringH * 0.16).fill({ color: PALETTE.accentCyan, alpha: 0.85 });
  flange(g, cx, y, r * 0.7, h * 0.04, PALETTE.metalMid);
  led(g, cx + r * 0.5, y + h * 0.3, d * 0.015, PALETTE.accentCyan);
}

/** A magnetic sail coil: a flat superconducting loop seen edge-on, with a cold hub across the stack. */
export function drawMagSail(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const mid = y + h / 2;
  const tube = h * 0.4;
  g.roundRect(cx - r, mid - tube / 2, d, tube, tube / 2).fill(PALETTE.copper);
  g.rect(cx - r + tube / 2, mid - tube * 0.15, d - tube, tube * 0.3).fill(shade(PALETTE.copper, 0.7));
  const hub = Math.min(d * 0.4, Math.max(h * 1.2, 0.8));
  g.rect(cx - hub / 2, y, hub, h).fill(PALETTE.hullGrey);
  stringers(g, cx, y, y + h, hub / 2, hub / 2, 6, shade(PALETTE.hullGrey, 0.85), hub * 0.02, 1);
  led(g, cx, mid, Math.max(hub * 0.05, 0.04), PALETTE.accentCyan);
}

/** A laser array: a tall square frame holding a grid of emitter apertures, with a power trunk at its base. */
export function drawLaserArray(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const baseH = h * 0.12;
  g.rect(cx - r * 0.5, y, d * 0.5, baseH).fill(PALETTE.metalDark);
  g.rect(cx - r, y + baseH, d, h - baseH).fill(PALETTE.metalBlack);
  const n = lod(1) ? 6 : 3;
  const cell = d / n;
  const rows = Math.max(1, Math.round((h - baseH) / cell));
  const cellH = (h - baseH) / rows;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const x = cx - r + cell * (i + 0.5);
      const yy = y + baseH + cellH * (j + 0.5);
      g.circle(x, yy, Math.min(cell, cellH) * 0.32).fill(PALETTE.glassMid);
      if (lod(2)) g.circle(x, yy, Math.min(cell, cellH) * 0.12).fill(PALETTE.accentRed);
    }
  }
  flange(g, cx, y + h - h * 0.03, r, h * 0.03, PALETTE.metalMid, true);
  led(g, cx + r * 0.3, y + baseH * 0.5, d * 0.01, PALETTE.accentRed);
}

/** A light sail packed for launch: a thin silver drum with a gold foil band; when lit it is a sheet far wider than the stack. */
export function drawLightSail(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  g.rect(cx - r, y, d, h).fill(PALETTE.nozzleSilver);
  g.rect(cx - r, y + h * 0.4, d, h * 0.2).fill(PALETTE.foilGold);
  if (lod(1)) g.rect(cx - r * 0.95, y + h * 0.85, d * 0.95, h * 0.08).fill(PALETTE.glassGlint);
}

/** A Whipple shield: thin spaced plates over a thick dark ablator block. */
export function drawWhipple(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  g.rect(cx - r * 0.96, y, d * 0.96, h * 0.55).fill(PALETTE.ablator);
  const plates = 3;
  for (let k = 0; k < plates; k += 1) {
    const at = y + h * (0.62 + k * 0.13);
    g.rect(cx - r, at, d, h * 0.06).fill(PALETTE.metalLight);
  }
  if (lod(1)) for (const k of [-0.7, 0, 0.7]) box(g, cx + k * r, y + h * 0.55, d * 0.03, h * 0.45, PALETTE.metalDark, 1);
}

/** An active dust shield: a shallow dish of emitters with a charged rim glow. */
export function drawDustShield(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  g.rect(cx - r * 0.6, y, d * 0.6, h * 0.5).fill(PALETTE.metalDark);
  g.roundRect(cx - r, y + h * 0.5, d, h * 0.5, h * 0.2).fill(PALETTE.dish);
  if (lod(1)) g.rect(cx - r * 0.9, y + h * 0.9, d * 0.9, h * 0.06).fill({ color: PALETTE.accentCyan, alpha: 0.8 });
  led(g, cx, y + h * 0.25, d * 0.02, PALETTE.accentCyan);
}
