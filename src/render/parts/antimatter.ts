import { PALETTE, shade } from '../palette';
import { trefoil } from './engines';
import { band, box, flange, grille, hazard, led, lod, pipe, stringers, type Pen } from './kit';

/**
 * Antimatter (Milestone A): the Penning traps, the accelerator rings, the fusion power plant and the antimatter reactor. Simple
 * forms from the part-art kit, for a later polish.
 */

/** A Penning trap: a banded cylinder ringed by dark coil packs, a cyan field glow in the gaps and a warning band near the top. */
export function drawTrap(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const capH = Math.min(h * 0.1, d * 0.12);
  // The body sits a little inside the coil packs, which reach the part's full width.
  g.rect(cx - r * 0.94, y + capH, d * 0.94, h - 2 * capH).fill(PALETTE.hullGrey);
  stringers(g, cx, y + capH, y + h - capH, r * 0.94, r * 0.94, 8, shade(PALETTE.hullGrey, 0.86), d * 0.01, 1);
  // Coil packs, evenly up the body, each a dark band with a copper winding; cyan field glow between them.
  const coils = Math.max(2, Math.min(8, Math.round((h - 2 * capH) / (d * 0.35))));
  const span = h - 2 * capH;
  for (let k = 0; k < coils; k += 1) {
    const mid = y + capH + (span * (k + 0.5)) / coils;
    const coilH = (span / coils) * 0.42;
    g.rect(cx - r, mid - coilH / 2, d, coilH).fill(PALETTE.metalDark);
    g.rect(cx - r * 0.98, mid - coilH * 0.22, d * 0.98, coilH * 0.44).fill(PALETTE.copper);
    if (k < coils - 1 && lod(1)) g.rect(cx - r * 0.3, mid + (span / coils) * 0.42, d * 0.3, (span / coils) * 0.14).fill({ color: PALETTE.accentCyan, alpha: 0.8 });
  }
  if (lod(1)) hazard(g, cx - r * 0.6, y + h - capH - span * 0.06, d * 0.6, span * 0.04);
  flange(g, cx, y, r, capH, PALETTE.metalMid);
  flange(g, cx, y + h - capH, r, capH, PALETTE.metalMid, true);
  led(g, cx + r * 0.55, y + h - capH * 1.6, d * 0.02, PALETTE.accentCyan);
}

/** An accelerator ring seen edge-on: a wide, flat torus with a thin hub where it meets the stack, and magnet blocks along it. */
export function drawRing(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  // The ring's tube is a fraction of its height; the hub joins it to the stack through the middle.
  const tube = h * 0.55;
  const mid = y + h / 2;
  g.roundRect(cx - r, mid - tube / 2, d, tube, tube / 2).fill(PALETTE.metalMid);
  g.rect(cx - r + tube / 2, mid - tube * 0.12, d - tube, tube * 0.24).fill(PALETTE.metalDark);
  // Magnet blocks along the ring, blue at the rim of each.
  const blocks = Math.max(4, Math.min(24, Math.round(d / Math.max(h, 0.5))));
  for (let k = 0; k < blocks; k += 1) {
    const x = cx - r + tube / 2 + ((d - tube) * (k + 0.5)) / blocks;
    const w = ((d - tube) / blocks) * 0.42;
    box(g, x, mid - tube * 0.42, w, tube * 0.84, PALETTE.metalDark, 1);
    if (lod(1)) g.rect(x - w / 2, mid - tube * 0.42, w, tube * 0.1).fill(PALETTE.accentBlue);
  }
  // The hub: a short drum across the full height, with spokes out to the ring.
  const hub = Math.min(d * 0.18, Math.max(h * 1.4, 1));
  g.rect(cx - hub / 2, y, hub, h).fill(PALETTE.metalLight);
  stringers(g, cx, y, y + h, hub / 2, hub / 2, 6, shade(PALETTE.metalLight, 0.85), hub * 0.02, 1);
  if (lod(1)) for (const k of [-1, 1]) pipe(g, cx + k * hub * 0.3, y, y + h, hub * 0.04, PALETTE.metalDark, 1);
  led(g, cx, mid, Math.max(hub * 0.04, 0.04), PALETTE.accentBlue);
}

/** A fusion power plant: a white drum with a ring of copper coils round its chamber, turbine louvers and a trefoil. */
export function drawPowerPlant(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const capH = h * 0.08;
  // The drum sits a little inside the chamber band, which reaches the part's full width.
  g.rect(cx - r * 0.95, y + capH, d * 0.95, h - 2 * capH).fill(PALETTE.hullWhite);
  stringers(g, cx, y + capH, y + h - capH, r * 0.95, r * 0.95, 10, PALETTE.hullSeam, d * 0.008, 1);
  // The chamber band.
  const chamberY = y + h * 0.38;
  const chamberH = h * 0.26;
  g.rect(cx - r, chamberY, d, chamberH).fill(PALETTE.metalDark);
  for (let k = 0; k < 3; k += 1) g.rect(cx - r * 0.98, chamberY + chamberH * (0.12 + k * 0.3), d * 0.98, chamberH * 0.16).fill(PALETTE.copper);
  if (lod(1)) g.rect(cx - r * 0.2, chamberY + chamberH * 0.42, d * 0.2, chamberH * 0.16).fill(PALETTE.accentCyan);
  // Turbine louvers below, a trefoil above.
  grille(g, cx, y + h * 0.22, d * 0.7, h * 0.16, 6, PALETTE.metalMid);
  trefoil(g, cx, y + h * 0.78, r * 0.12);
  flange(g, cx, y, r, capH, PALETTE.metalMid);
  flange(g, cx, y + h - capH, r, capH, PALETTE.metalMid, true);
  led(g, cx + r * 0.6, y + h * 0.78, d * 0.015, PALETTE.accentGreen);
}

/** An antimatter reactor: a squat black core in a gold-foiled shell, a thick shield collar and a small trap feed on its side. */
export function drawAntimatterReactor(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const capH = h * 0.1;
  g.rect(cx - r, y + capH, d, h - 2 * capH).fill(PALETTE.foilGold);
  stringers(g, cx, y + capH, y + h - capH, r, r, 8, PALETTE.foilGoldDark, d * 0.01, 1);
  // The shield collar round the core, and the core's window.
  band(g, cx, y + h * 0.3, y + h * 0.7, r * 0.92, r * 0.92, PALETTE.metalBlack);
  g.rect(cx - r * 0.3, y + h * 0.44, d * 0.3, h * 0.12).fill(PALETTE.lipLight);
  if (lod(1)) hazard(g, cx - r * 0.8, y + h * 0.74, d * 0.8, h * 0.05);
  // The trap feed: a short banded pod on one side.
  g.roundRect(cx + r * 0.62, y + h * 0.16, r * 0.3, h * 0.12, r * 0.05).fill(PALETTE.metalMid);
  if (lod(1)) g.rect(cx + r * 0.62, y + h * 0.2, r * 0.3, h * 0.03).fill(PALETTE.accentCyan);
  flange(g, cx, y, r, capH, PALETTE.metalDark);
  flange(g, cx, y + h - capH, r, capH, PALETTE.metalDark, true);
  led(g, cx - r * 0.6, y + h * 0.2, d * 0.02, PALETTE.accentAmber);
}
