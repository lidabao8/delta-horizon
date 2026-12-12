import { PALETTE, shade } from '../palette';
import { crinkle, led, lod, pipeRun, type Pen } from './kit';

/**
 * Comms (Milestone PA, family H): the whip and long antennas, the deployable dish, the relay dish (a big Cassegrain dish on a lattice
 * mast over a foil-wrapped relay box) and the small relay (a flat hexagonal phased-array panel on a short mast).
 */

/** A whip antenna: a bolted foot, a coiled mast with collars, a tip ball. */
export function drawWhip(g: Pen, cx: number, y: number, w: number, h: number): void {
  g.rect(cx - w * 0.5, y, w, h * 0.1).fill(PALETTE.metalDark);
  g.rect(cx - w * 0.3, y + h * 0.1, w * 0.6, h * 0.05).fill(PALETTE.metalMid);
  g.rect(cx - w * 0.08, y + h * 0.15, w * 0.16, h * 0.79).fill(PALETTE.metalLight);
  if (lod(1)) for (let k = 0; k < 4; k += 1) g.rect(cx - w * 0.14, y + h * (0.24 + 0.17 * k), w * 0.28, h * 0.025).fill(PALETTE.metalMid);
  g.circle(cx, y + Math.min(h * 0.96, h - w * 0.2), w * 0.2).fill(PALETTE.accentAmber);
}

/** A long antenna: a foot, four telescoping sections with collars, a dipole crossbar with tips, and a tip ball. */
export function drawLongAntenna(g: Pen, cx: number, y: number, w: number, h: number): void {
  g.rect(cx - w * 0.5, y, w, h * 0.08).fill(PALETTE.metalDark);
  const sections = 4;
  for (let k = 0; k < sections; k += 1) {
    const sw = w * (0.24 - 0.045 * k);
    const y0 = y + h * (0.08 + (0.84 * k) / sections);
    g.rect(cx - sw / 2, y0, sw, (h * 0.84) / sections + 0.001).fill(k % 2 === 0 ? PALETTE.metalLight : shade(PALETTE.metalLight, 0.9));
    if (lod(1)) g.rect(cx - sw * 0.75, y0, sw * 1.5, h * 0.02).fill(PALETTE.metalDark);
  }
  // The dipole crossbar spans the part's own width, tips included (2026-12-12: it reached 1.4 widths out each side, past the
  // part's box and the builder grid; the part stays 0.125 m wide, since its width also sets how much heat it takes).
  const tip = w * 0.08;
  const reach = w / 2 - tip;
  g.rect(cx - reach, y + h * 0.7, 2 * reach, h * 0.02).fill(PALETTE.metalLight);
  g.circle(cx - reach, y + h * 0.71, tip).fill(PALETTE.accentAmber);
  g.circle(cx + reach, y + h * 0.71, tip).fill(PALETTE.accentAmber);
  g.circle(cx, y + h * 0.97, w * 0.16).fill(PALETTE.accentAmber);
}

/**
 * The deployable dish: a bowl seen a little from above (its rim an ellipse), inside ribbed, the underside in light metal, a gold feed
 * horn on three struts, on a mast with a pedestal. `open` 0..1 folds it: the rim narrows and the arm drops.
 */
export function drawDish(g: Pen, cx: number, baseY: number, diameter: number, open = 1): void {
  const f = Math.min(1, Math.max(0, open));
  const R = (diameter / 2) * (0.3 + 0.7 * f);
  const lift = diameter * (0.12 + 0.34 * f);
  const rimY = baseY + lift + R * 0.5;
  const tilt = 0.55;
  g.rect(cx - diameter * 0.05, baseY, diameter * 0.1, lift + R * 0.15).fill(PALETTE.metalMid);
  g.rect(cx - diameter * 0.16, baseY, diameter * 0.32, diameter * 0.05).fill(PALETTE.metalDark);
  g.poly([cx - R, rimY, cx, rimY - R * tilt, cx + R, rimY, cx + R * 0.25, rimY - R * 0.62, cx - R * 0.25, rimY - R * 0.62]).fill(PALETTE.metalLight);
  g.ellipse(cx, rimY, R, R * tilt).fill(PALETTE.dishRim);
  g.ellipse(cx, rimY - R * tilt * 0.08, R * 0.9, R * tilt * 0.88).fill(PALETTE.dishFace);
  g.ellipse(cx, rimY - R * tilt * 0.14, R * 0.55, R * tilt * 0.5).fill(PALETTE.metalLight);
  if (lod(1)) {
    for (let k = 0; k < 8; k += 1) {
      const a = (k * Math.PI) / 4;
      const x1 = cx + Math.cos(a) * R * 0.88;
      const y1 = rimY - R * tilt * 0.08 + Math.sin(a) * R * tilt * 0.8;
      pipeRun(g, cx, rimY, x1, y1, R * 0.012, PALETTE.metalMid);
    }
  }
  if (f > 0.4) {
    const hornY = rimY + R * 0.55 * f;
    for (const a of [Math.PI * 0.15, Math.PI * 0.85, Math.PI * 1.5]) pipeRun(g, cx + Math.cos(a) * R * 0.95, rimY + Math.sin(a) * R * tilt * 0.9, cx, hornY, R * 0.014, PALETTE.metalDark, 0);
    g.circle(cx, hornY, R * 0.09).fill(PALETTE.foilGold);
  }
}

/**
 * The relay dish: a foil-wrapped relay box at the foot, a lattice mast, and a large dish facing up with a convex sub-reflector held
 * over it on four struts (a Cassegrain dish).
 */
export function drawRelayDish(g: Pen, cx: number, y: number, h: number, d: number): void {
  const R = d * 0.48;
  // The relay box.
  g.rect(cx - d * 0.24, y, d * 0.48, h * 0.2).fill(PALETTE.foilGold);
  crinkle(g, cx - d * 0.24, y, d * 0.48, h * 0.2, 5);
  g.rect(cx - d * 0.24, y + h * 0.17, d * 0.48, h * 0.03).fill(PALETTE.metalDark);
  led(g, cx - d * 0.14, y + h * 0.1, d * 0.012, PALETTE.accentCyan);
  // The lattice mast.
  const mastTop = y + h * 0.42;
  for (const k of [-1, 1]) pipeRun(g, cx + k * d * 0.08, y + h * 0.2, cx + k * d * 0.04, mastTop, d * 0.012, PALETTE.metalMid, 0);
  if (lod(1)) {
    for (let i = 0; i < 3; i += 1) {
      const a = y + h * (0.2 + 0.075 * i);
      const b = a + h * 0.075;
      pipeRun(g, cx - d * (0.08 - 0.013 * i), a, cx + d * (0.08 - 0.013 * (i + 1)), b, d * 0.007, PALETTE.metalMid);
    }
  }
  // The dish.
  const rimY = y + h * 0.68;
  const tilt = 0.42;
  g.poly([cx - R, rimY, cx + R, rimY, cx + R * 0.3, mastTop + h * 0.02, cx - R * 0.3, mastTop + h * 0.02]).fill(PALETTE.metalLight);
  g.ellipse(cx, rimY, R, R * tilt).fill(PALETTE.hullWhite);
  g.ellipse(cx, rimY - R * tilt * 0.06, R * 0.92, R * tilt * 0.86).fill(PALETTE.dishFace);
  if (lod(1)) {
    for (let k = 1; k <= 2; k += 1) {
      const s = 0.92 * (1 - k * 0.3);
      g.ellipse(cx, rimY - R * tilt * 0.06, R * s, R * tilt * 0.86 * s).fill(shade(PALETTE.dishFace, 1 - k * 0.04));
    }
  }
  // The sub-reflector on its struts.
  const subY = y + h * 0.95;
  for (const a of [0.2, 0.8]) pipeRun(g, cx + (a - 0.5) * 2 * R * 0.9, rimY, cx + (a - 0.5) * R * 0.2, subY, d * 0.008, PALETTE.metalDark, 0);
  g.ellipse(cx, subY, R * 0.16, R * 0.06).fill(PALETTE.metalMid);
  g.circle(cx, rimY - R * tilt * 0.05, R * 0.08).fill(PALETTE.foilGold);
}

/** The small relay: a flat hexagonal phased-array panel (a grid of elements) on a short mast with a pivot. */
export function drawSmallRelay(g: Pen, cx: number, y: number, h: number, d: number): void {
  g.rect(cx - d * 0.2, y, d * 0.4, h * 0.08).fill(PALETTE.metalDark);
  g.rect(cx - d * 0.05, y + h * 0.08, d * 0.1, h * 0.26).fill(PALETTE.metalMid);
  g.circle(cx, y + h * 0.34, d * 0.08).fill(PALETTE.metalDark);
  // The hexagonal panel, a light frame round a dark face of elements.
  const pcx = cx;
  const pcy = y + h * 0.66;
  const R = Math.min(d * 0.5, h * 0.34);
  const hex = (r: number): number[] => {
    const pts: number[] = [];
    for (let k = 0; k < 6; k += 1) {
      const a = (k * Math.PI) / 3;
      pts.push(pcx + Math.cos(a) * r, pcy + Math.sin(a) * r);
    }
    return pts;
  };
  g.poly(hex(R)).fill(PALETTE.metalLight);
  g.poly(hex(R * 0.86)).fill(PALETTE.glass);
  if (lod(1)) {
    const step = R * 0.24;
    for (let row = -3; row <= 3; row += 1) {
      for (let col = -3; col <= 3; col += 1) {
        const px = pcx + col * step + (row % 2 === 0 ? 0 : step / 2);
        const py = pcy + row * step * 0.87;
        if (Math.hypot(px - pcx, py - pcy) > R * 0.74) continue;
        g.circle(px, py, step * 0.22).fill(PALETTE.foilGold);
      }
    }
  }
  g.circle(pcx, pcy, R * 0.1).fill(PALETTE.metalLight);
}
