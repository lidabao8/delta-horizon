import { PALETTE, shade } from '../palette';
import { lod, type Pen } from './kit';

/**
 * Science instruments (Milestone PA, family F), drawn as surface-mounted: each sits flush on its host on a bolted mounting plate
 * (`mountPlate`), with the instrument itself low on the plate, so it reads as fixed to the hull rather than standing on it.
 * - thermometer: an old mercury thermometer laid along a white scale, with its red bulb and column and the graduations;
 * - barometer: an aneroid gauge in a brass bezel, with a needle, and vents either side;
 * - magnetometer: a copper fluxgate coil between dark end caps, with a blue label;
 * - seismometer: a silver sensor dome on a base ring, with its cable to a connector;
 * - medium sampler (2026-12-19): a gold-foil collection funnel facing forward, into a sample canister;
 * - deep field camera (2026-12-19): a dark lens barrel with a sunshade and a blue glint on the glass.
 * `cx` the centre, `bottom` the base, `w` wide, `h` tall.
 */

/** The bolted mounting plate every surface-mounted part sits on: rounded, with a lighter face and a screw in each corner. */
export function mountPlate(g: Pen, cx: number, bottom: number, w: number, h: number, face: number = PALETTE.metalLight): void {
  const radius = Math.min(w, h) * 0.18;
  g.roundRect(cx - w / 2, bottom, w, h, radius).fill(PALETTE.metalMid);
  const inset = Math.min(w, h) * 0.08;
  g.roundRect(cx - w / 2 + inset, bottom + inset, w - 2 * inset, h - 2 * inset, radius * 0.7).fill(face);
  if (!lod(2)) return;
  const s = Math.min(w, h) * 0.07;
  for (const [fx, fy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) g.circle(cx + fx * (w / 2 - inset * 1.4), bottom + h / 2 + fy * (h / 2 - inset * 1.4), s).fill(PALETTE.metalDark);
}

export function drawThermometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h, PALETTE.hullWhite);
  const y = bottom + h * 0.42;
  const tubeH = h * 0.2;
  const left = cx - w * 0.3;
  const right = cx + w * 0.4;
  // The glass tube and its mercury column, the bulb at the left end.
  g.roundRect(left, y - tubeH / 2, right - left, tubeH, tubeH / 2).fill(PALETTE.glassPale);
  g.rect(left, y - tubeH * 0.22, (right - left) * 0.62, tubeH * 0.44).fill(PALETTE.accentRed);
  g.circle(left, y, h * 0.17).fill(PALETTE.glassPale);
  g.circle(left, y, h * 0.13).fill(PALETTE.accentRed);
  if (lod(2)) g.circle(left - h * 0.04, y + h * 0.05, h * 0.035).fill({ color: 0xffffff, alpha: 0.7 });
  // The graduations above the tube.
  if (lod(1)) {
    const ticks = 9;
    for (let k = 0; k <= ticks; k += 1) {
      const x = left + h * 0.22 + ((right - left - h * 0.3) * k) / ticks;
      const tall = k % 3 === 0 ? h * 0.2 : h * 0.11;
      g.rect(x - w * 0.004, y + tubeH * 0.7, w * 0.008, tall).fill(PALETTE.metalDark);
    }
  }
}

export function drawBarometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const y = bottom + h / 2;
  const r = h * 0.38;
  g.circle(cx, y, r).fill(PALETTE.foilGold);
  g.circle(cx, y, r * 0.8).fill(PALETTE.hullWhite);
  if (lod(1)) {
    for (let k = 0; k < 9; k += 1) {
      const a = Math.PI * (1.25 - (1.5 * k) / 8);
      g.circle(cx + Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.66, r * 0.045).fill(PALETTE.metalDark);
    }
  }
  // The needle, pointing up and to the right.
  const a = Math.PI * 0.35;
  const nx = -Math.sin(a) * r * 0.05;
  const ny = Math.cos(a) * r * 0.05;
  g.poly([cx + nx, y + ny, cx + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, cx - nx, y - ny]).fill(PALETTE.accentRed);
  g.circle(cx, y, r * 0.1).fill(PALETTE.metalDark);
  if (lod(2)) {
    for (const k of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) g.rect(cx + k * (r + w * 0.05 + i * w * 0.035) - w * 0.008, y - h * 0.18, w * 0.016, h * 0.36).fill(PALETTE.metalDark);
    }
  }
}

export function drawMagnetometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const y = bottom + h / 2;
  const coilW = w * 0.56;
  const coilH = h * 0.44;
  // Clamps, the coil with its windings, and the end caps.
  for (const k of [-0.22, 0.22]) g.rect(cx + k * w - w * 0.03, y - coilH * 0.75, w * 0.06, coilH * 1.5).fill(PALETTE.metalDark);
  g.roundRect(cx - coilW / 2, y - coilH / 2, coilW, coilH, coilH * 0.3).fill(PALETTE.copper);
  if (lod(1)) for (let k = 1; k < 10; k += 1) g.rect(cx - coilW / 2 + (coilW * k) / 10 - w * 0.004, y - coilH / 2, w * 0.008, coilH).fill(shade(PALETTE.copper, 0.7));
  g.rect(cx - coilW * 0.18, y - coilH / 2, coilW * 0.36, coilH).fill(PALETTE.accentBlue);
  for (const k of [-1, 1]) g.roundRect(cx + k * (coilW / 2) - w * 0.05, y - coilH * 0.62, w * 0.1, coilH * 1.24, w * 0.02).fill(PALETTE.metalBlack);
}

export function drawSeismometer(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const base = bottom + h * 0.22;
  const r = h * 0.4;
  g.rect(cx - r * 1.25, base - h * 0.04, r * 2.5, h * 0.1).fill(PALETTE.metalDark);
  // The dome: a half disc in silver with a lighter band and a status light.
  const pts: number[] = [];
  for (let i = 0; i <= 12; i += 1) {
    const a = Math.PI - (Math.PI * i) / 12;
    pts.push(cx + Math.cos(a) * r, base + h * 0.06 + Math.sin(a) * r);
  }
  g.poly(pts).fill(PALETTE.nozzleSilver);
  if (lod(1)) g.rect(cx - r * 0.92, base + h * 0.16, r * 1.84, h * 0.06).fill(PALETTE.metalMid);
  if (lod(2)) g.circle(cx, base + h * 0.06 + r * 0.6, h * 0.04).fill(PALETTE.accentAmber);
  // The cable to its connector.
  g.rect(cx + r, base, w * 0.12, h * 0.05).fill(PALETTE.metalBlack);
  g.rect(cx + r + w * 0.1, base - h * 0.05, w * 0.06, h * 0.16).fill(PALETTE.accentOrange);
}

export function drawMediumSampler(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const y = bottom + h / 2;
  // The canister at the left, and the funnel opening to the right (wide mouth, gold foil).
  g.roundRect(cx - w * 0.38, y - h * 0.18, w * 0.3, h * 0.36, h * 0.08).fill(PALETTE.metalDark);
  g.poly([cx - w * 0.1, y - h * 0.1, cx + w * 0.38, y - h * 0.32, cx + w * 0.38, y + h * 0.32, cx - w * 0.1, y + h * 0.1]).fill(PALETTE.foilGold);
  if (lod(1)) g.rect(cx + w * 0.34, y - h * 0.32, w * 0.04, h * 0.64).fill(PALETTE.metalBlack);
  if (lod(2)) g.circle(cx - w * 0.23, y, h * 0.06).fill(PALETTE.accentAmber);
}

export function drawDeepFieldCamera(g: Pen, cx: number, bottom: number, w: number, h: number): void {
  mountPlate(g, cx, bottom, w, h);
  const y = bottom + h / 2;
  // The barrel, its sunshade a little wider at the front, and the lens.
  g.roundRect(cx - w * 0.36, y - h * 0.2, w * 0.5, h * 0.4, h * 0.06).fill(PALETTE.metalBlack);
  g.rect(cx + w * 0.14, y - h * 0.28, w * 0.2, h * 0.56).fill(PALETTE.metalDark);
  g.ellipse(cx + w * 0.34, y, w * 0.04, h * 0.24).fill(PALETTE.accentBlue);
  if (lod(2)) g.circle(cx + w * 0.34, y - h * 0.08, h * 0.05).fill(PALETTE.glassPale);
}
