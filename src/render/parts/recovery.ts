import { PALETTE, shade } from '../palette';
import { band, flange, hazard, lod, rivets, seam, stringers, sx, type Pen } from './kit';

/**
 * Recovery and landing (Milestone PA, family D): the main and drogue chute packs, the landing leg in any pose, the heat shield and
 * the inflatable heat shield folded or inflated.
 */

/** The main parachute pack: a bolted base ring, an orange canvas drum under three straps and a belly strap, a dark cap and a red pull ring. */
export function drawChutePack(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const at = (t: number): number => y + h * t;
  g.roundRect(cx - half, at(0.12), d, h * 0.7, Math.min(half, h) * 0.18).fill(PALETTE.packCanvas);
  stringers(g, cx, at(0.16), at(0.8), half, half, 3, PALETTE.packStrap, d * 0.07);
  g.rect(cx - half, at(0.44), d, h * 0.07).fill(PALETTE.packStrap);
  if (lod(2)) {
    for (const theta of [-Math.PI / 3, 0, Math.PI / 3]) g.rect(sx(cx, half, theta) - d * 0.03, at(0.43), d * 0.06, h * 0.09).fill(PALETTE.metalLight);
  }
  // The cap, domed, and the pull ring.
  g.roundRect(cx - half * 0.86, at(0.76), d * 0.86, h * 0.18, h * 0.08).fill(PALETTE.metalDark);
  seam(g, cx, at(0.82), half * 0.86, PALETTE.metalMid);
  g.roundRect(cx - half * 0.22, at(0.9), d * 0.22, h * 0.1, h * 0.04).fill(PALETTE.accentRed);
  if (lod(1)) g.roundRect(cx - half * 0.12, at(0.925), d * 0.12, h * 0.05, h * 0.02).fill(PALETTE.metalDark);
  flange(g, cx, y, half, h * 0.14, PALETTE.metalMid);
}

/** The drogue pack: squat, white canvas with red chevrons, a dark cap with a small vent, on a bolted ring. */
export function drawDroguePack(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const at = (t: number): number => y + h * t;
  g.roundRect(cx - half, at(0.2), d, h * 0.58, Math.min(half, h) * 0.2).fill(PALETTE.chuteWhite);
  if (lod(1)) {
    const n = 4;
    for (let k = 0; k < n; k += 1) {
      const x0 = cx - half + (d * k) / n;
      g.poly([x0, at(0.28), x0 + d / (2 * n), at(0.62), x0 + d / n, at(0.28), x0 + d / n, at(0.42), x0 + d / (2 * n), at(0.74), x0, at(0.42)]).fill(PALETTE.chuteRed);
    }
  } else g.rect(cx - half, at(0.4), d, h * 0.2).fill(PALETTE.chuteRed);
  g.roundRect(cx - half * 0.8, at(0.74), d * 0.8, h * 0.26, h * 0.1).fill(PALETTE.metalDark);
  if (lod(2)) g.rect(cx - half * 0.3, at(0.86), d * 0.3, h * 0.06).fill(PALETTE.metalBlack);
  flange(g, cx, y, half, h * 0.2, PALETTE.metalMid);
}

/** What a landing leg is drawn from: its hinge, the middle of its foot's underside, its pad width, strut thickness and housing height. */
export interface LegShape {
  readonly hinge: { readonly x: number; readonly y: number };
  readonly foot: { readonly x: number; readonly y: number };
  readonly padWidthM: number;
  readonly strutM: number;
  readonly housingM: number;
  readonly padM: number;
}

/**
 * A landing leg in any pose: a bolted housing at its hinge with a hazard band, a shock-absorber strut (a thick sleeve, a collar, a
 * polished rod), and a foot pad wider at its sole.
 */
export function drawLegShape(g: Pen, leg: LegShape): void {
  const { hinge, foot, padWidthM, strutM, housingM, padM } = leg;
  const half = padWidthM / 2;
  const padTop = { x: foot.x, y: foot.y + padM };
  const dx = padTop.x - hinge.x;
  const dy = padTop.y - hinge.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const strip = (from: number, to: number, width: number, color: number): void => {
    const nx = -uy * (width / 2);
    const ny = ux * (width / 2);
    const ax = hinge.x + ux * from * length;
    const ay = hinge.y + uy * from * length;
    const bx = hinge.x + ux * to * length;
    const by = hinge.y + uy * to * length;
    g.poly([ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]).fill(color);
  };
  // The rod, the sleeve over its upper part, and the collar between.
  strip(0.5, 1, strutM * 0.55, PALETTE.metalLight);
  if (lod(2)) strip(0.5, 0.98, strutM * 0.14, PALETTE.bolt);
  strip(0, 0.56, strutM, PALETTE.metalMid);
  if (lod(1)) strip(0.04, 0.54, strutM * 0.25, shade(PALETTE.metalMid, 1.2));
  strip(0.52, 0.58, strutM * 1.25, PALETTE.metalDark);
  // The foot pad: a sole wider than its top, with a light rim.
  g.poly([foot.x - half, foot.y, foot.x + half, foot.y, foot.x + half * 0.7, foot.y + padM, foot.x - half * 0.7, foot.y + padM]).fill(PALETTE.metalDark);
  g.rect(foot.x - half * 0.7, foot.y + padM * 0.72, padWidthM * 0.7, padM * 0.28).fill(PALETTE.metalMid);
  g.rect(foot.x - half, foot.y, padWidthM, padM * 0.22).fill(PALETTE.metalBlack);
  // The housing.
  const top = hinge.y + housingM / 2;
  g.rect(hinge.x - half, hinge.y - housingM / 2, padWidthM, housingM).fill(PALETTE.metalDark);
  g.rect(hinge.x - half * 0.78, hinge.y - housingM * 0.3, padWidthM * 0.78, housingM * 0.6).fill(PALETTE.metalMid);
  if (lod(1)) hazard(g, hinge.x - half, top - housingM * 0.18, padWidthM, housingM * 0.14, padWidthM * 0.2);
  g.circle(hinge.x, hinge.y, strutM * 0.42).fill(PALETTE.metalLight);
  if (lod(2)) g.circle(hinge.x, hinge.y, strutM * 0.2).fill(PALETTE.metalBlack);
}

/**
 * A heat shield: a dark ablator frustum, widest at the face that meets the air, with ring bands, radial seams and lighter tiles at
 * their true angles, under a bolted metal collar.
 */
export function drawHeatShield(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ablatorH = h * 0.7;
  const topR = r * 0.82;
  band(g, cx, y, y + ablatorH, r, topR, PALETTE.ablator);
  const radiusAt = (t: number): number => r + (topR - r) * t;
  const line = shade(PALETTE.ablator, 0.5);
  if (lod(1)) {
    for (const t of [0.3, 0.62]) {
      const rr = radiusAt(t);
      g.rect(cx - rr, y + ablatorH * t - h * 0.012, 2 * rr, h * 0.024).fill(line);
    }
    for (let k = -4; k <= 4; k += 1) {
      const theta = (k * Math.PI) / 9;
      const x0 = sx(cx, r, theta);
      const x1 = sx(cx, topR, theta);
      const w = Math.min(h * 0.01, d * 0.004);
      g.poly([x0 - w, y, x0 + w, y, x1 + w, y + ablatorH, x1 - w, y + ablatorH]).fill(line);
    }
  }
  if (lod(2)) {
    for (let k = -4; k < 4; k += 2) {
      const t0 = ((k + 0.12) * Math.PI) / 9;
      const t1 = ((k + 0.88) * Math.PI) / 9;
      const lo = 0.34;
      const hi = 0.58;
      g.poly([sx(cx, radiusAt(lo), t0), y + ablatorH * lo, sx(cx, radiusAt(lo), t1), y + ablatorH * lo, sx(cx, radiusAt(hi), t1), y + ablatorH * hi, sx(cx, radiusAt(hi), t0), y + ablatorH * hi]).fill(shade(PALETTE.ablator, 1.2));
    }
  }
  g.rect(cx - topR, y + ablatorH, 2 * topR, h - ablatorH).fill(PALETTE.metalLight);
  g.rect(cx - topR, y + h - h * 0.06, 2 * topR, h * 0.06).fill(shade(PALETTE.metalLight, 1.1));
  rivets(g, cx, y + ablatorH + (h - ablatorH) * 0.45, topR, Math.min((h - ablatorH) * 0.16, d * 0.02), PALETTE.metalDark, Math.max(0.1, d * 0.12), 1);
}

/**
 * The inflatable heat shield. Folded (`d` its stowed width): a hub with a packed blanket ring under straps. Inflated (`inflated`):
 * a wide stack of inflated rings narrowing to the hub, in the tan thermal blanket, with the hub on top.
 */
export function drawInflatableShield(g: Pen, cx: number, y: number, h: number, d: number, inflated: boolean): void {
  const half = d / 2;
  const blanket = shade(PALETTE.nozzleCeramic, 0.84);
  if (!inflated) {
    g.roundRect(cx - half, y, d, h * 0.78, h * 0.3).fill(blanket);
    stringers(g, cx, y, y + h * 0.78, half, half, 5, PALETTE.packStrap, d * 0.035);
    g.rect(cx - half, y + h * 0.3, d, h * 0.12).fill(PALETTE.packStrap);
    g.rect(cx - half * 0.5, y + h * 0.7, d * 0.5, h * 0.3).fill(PALETTE.metalMid);
    rivets(g, cx, y + h * 0.85, half * 0.5, h * 0.04, PALETTE.metalDark, 0.08);
    return;
  }
  // The stacked rings: each a lobe with round ends, narrowing up to the hub.
  const rings = 6;
  const hub = Math.min(half * 0.32, 0.55);
  const lobe = (h * 0.8) / rings;
  for (let i = 0; i < rings; i += 1) {
    const w = half - ((half - hub) * i) / rings;
    const yy = y + i * lobe * 0.92;
    g.roundRect(cx - w, yy, 2 * w, lobe * 1.15, lobe * 0.55).fill(i % 2 === 0 ? blanket : shade(blanket, 0.88));
    if (lod(1)) g.rect(cx - w + lobe * 0.4, yy + lobe * 0.95, 2 * w - lobe * 0.8, lobe * 0.12).fill(shade(blanket, 0.7));
  }
  if (lod(1)) stringers(g, cx, y + lobe * 0.3, y + h * 0.8, half * 0.98, hub, 9, shade(blanket, 0.74), Math.max(0.01, d * 0.004));
  g.rect(cx - hub, y + h * 0.72, 2 * hub, h * 0.28).fill(PALETTE.metalMid);
  rivets(g, cx, y + h * 0.86, hub, h * 0.04, PALETTE.metalDark, 0.1);
}
