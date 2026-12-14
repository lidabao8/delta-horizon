import { PALETTE, shade } from '../palette';
import { flange, hazard, lod, rivets, stringers, sx, type Pen } from './kit';

/**
 * Recovery and landing (Milestone PA, family D): the main and drogue chute packs, the landing leg in any pose, the heat shield and
 * the inflatable heat shield folded or inflated.
 */

/**
 * The main parachute pack (2026-12-01: low and flat, as in KSP and SFS): a bolted base ring and an orange canvas drum with a
 * domed lid under crossing straps, and a small red pull tab on top. Drawn to fill any box; at 0.5 x 0.25 m it reads as a flat puck.
 */
export function drawChutePack(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const at = (t: number): number => y + h * t;
  // The drum and its domed lid: a quarter-ellipse shoulder each side.
  const steps = 10;
  const shoulder = Math.min(half * 0.45, h * 0.55);
  const pts: number[] = [cx - half, at(0.18), cx + half, at(0.18)];
  for (let i = 0; i <= steps; i += 1) {
    const a = (Math.PI / 2) * (i / steps);
    pts.push(cx + half - shoulder + shoulder * Math.cos(a), at(0.62) + (h * 0.3) * Math.sin(a));
  }
  for (let i = steps; i >= 0; i -= 1) {
    const a = (Math.PI / 2) * (i / steps);
    pts.push(cx - half + shoulder - shoulder * Math.cos(a), at(0.62) + (h * 0.3) * Math.sin(a));
  }
  g.poly(pts).fill(PALETTE.packCanvas);
  // Shade toward the edges so the drum reads round.
  if (lod(1)) {
    g.rect(cx - half, at(0.18), d * 0.12, h * 0.44).fill({ color: 0x000000, alpha: 0.16 });
    g.rect(cx + half - d * 0.12, at(0.18), d * 0.12, h * 0.44).fill({ color: 0x000000, alpha: 0.22 });
    g.rect(cx - half * 0.55, at(0.2), d * 0.14, h * 0.62).fill({ color: 0xffffff, alpha: 0.12 });
  }
  // A belly strap and two straps over the lid.
  g.rect(cx - half, at(0.4), d, h * 0.08).fill(PALETTE.packStrap);
  stringers(g, cx, at(0.18), at(0.9), half * 0.9, half * 0.55, 2, PALETTE.packStrap, d * 0.05);
  if (lod(2)) for (const theta of [-Math.PI / 3, Math.PI / 3]) g.rect(sx(cx, half, theta) - d * 0.025, at(0.38), d * 0.05, h * 0.12).fill(PALETTE.metalLight);
  // The pull tab.
  g.roundRect(cx - half * 0.16, at(0.86), d * 0.16, h * 0.14, h * 0.05).fill(PALETTE.accentRed);
  flange(g, cx, y, half, h * 0.2, PALETTE.metalMid);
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
  /**
   * The outer sleeve's length (m, 2026-12-13): fixed, the whole leg as it lies folded, so the rod slides out of it as the leg reaches
   * out and the sleeve never stretches. Left out: the sleeve covers the upper part of the strut, whatever its length (as before).
   */
  readonly sleeveM?: number;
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
  // The rod, the sleeve over its upper part, and the collar at the sleeve's mouth. With a fixed sleeve (2026-12-13) the sleeve is
  // always that long (never past the pad) and the rod shows only where it has slid out of it; folded, the sleeve is the whole leg.
  const sleeveEnd = leg.sleeveM === undefined ? 0.56 : Math.min(1, leg.sleeveM / length);
  const collar = leg.sleeveM === undefined ? 0.06 : Math.min(sleeveEnd, (strutM * 0.5) / length);
  if (sleeveEnd < 1) {
    strip(Math.max(0, sleeveEnd - 0.06), 1, strutM * 0.55, PALETTE.metalLight);
    if (lod(2)) strip(sleeveEnd, 1 - Math.min(0.02, (1 - sleeveEnd) / 4), strutM * 0.14, PALETTE.bolt);
  }
  strip(0, sleeveEnd, strutM, PALETTE.metalMid);
  if (lod(1)) strip(0.04 * sleeveEnd, sleeveEnd - collar, strutM * 0.25, shade(PALETTE.metalMid, 1.2));
  strip(sleeveEnd - collar, Math.min(1, sleeveEnd + (leg.sleeveM === undefined ? 0.02 : 0)), strutM * 1.25, PALETTE.metalDark);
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

/** Fraction of a heat shield's height its bolted rim takes at the top; the dish fills the rest. */
export const SHIELD_RIM = 0.2;

/**
 * The heat shield dish's half-width at `t` of its height (0 the lowest point, at the centre; `1 - SHIELD_RIM` where it meets the
 * rim), as a fraction of the part's half-width: a spherical cap, so the face that meets the air is rounded, like SFS's and KSP's.
 * `aspect` is the height over the diameter.
 */
export function shieldHalf(t: number, aspect: number): number {
  const sag = (1 - SHIELD_RIM) * aspect; // the dish's depth, in diameters
  const radius = (0.25 + sag * sag) / (2 * sag); // its sphere's radius, in diameters
  const z = Math.min(sag, Math.max(0, t * aspect));
  return Math.min(1, Math.sqrt(Math.max(0, radius * radius - (radius - z) ** 2)) / 0.5);
}

/**
 * A heat shield: a rounded dish of dark ablator, curving down to its lowest point at the centre, with ring bands and radial seams that
 * follow its curve and lighter tiles between them, under a bolted metal rim that meets the part above flat and full width.
 */
export function drawHeatShield(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const aspect = h / d;
  const dishT = 1 - SHIELD_RIM;
  const w = (t: number): number => r * shieldHalf(t, aspect);
  const at = (t: number): number => y + h * t;
  const steps = 14;
  const curve = (from: number, to: number, scale = 1): number[] => {
    const pts: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = from + ((to - from) * i) / steps;
      pts.push(cx + w(t) * scale, at(t));
    }
    return pts;
  };
  // The dish outline: up the right side from the centre, across the top, and down the left.
  const right = curve(0, dishT);
  const left: number[] = [];
  for (let i = right.length - 2; i >= 0; i -= 2) left.push(2 * cx - right[i]!, right[i + 1]!);
  g.poly([...right, ...left]).fill(PALETTE.ablator);
  const line = shade(PALETTE.ablator, 0.55);
  if (lod(1)) {
    for (const t of [0.22, 0.48]) {
      const half = w(t);
      g.rect(cx - half, at(t) - h * 0.012, 2 * half, h * 0.024).fill(line);
    }
    // Radial seams converging on the centre, at their true angles round the dish.
    for (let k = -3; k <= 3; k += 1) {
      const theta = (k * Math.PI) / 8;
      const pts: number[] = [];
      const ww = Math.max(0.006, d * 0.004);
      for (let i = 1; i <= 8; i += 1) {
        const t = (dishT * i) / 8;
        pts.push(cx + w(t) * Math.sin(theta) - ww, at(t));
      }
      for (let i = 8; i >= 1; i -= 1) {
        const t = (dishT * i) / 8;
        pts.push(cx + w(t) * Math.sin(theta) + ww, at(t));
      }
      g.poly(pts).fill(line);
    }
  }
  if (lod(2)) {
    for (let k = -3; k < 3; k += 2) {
      const t0 = ((k + 0.15) * Math.PI) / 8;
      const t1 = ((k + 0.85) * Math.PI) / 8;
      const lo = 0.27;
      const hi = 0.44;
      g.poly([cx + w(lo) * Math.sin(t0), at(lo), cx + w(lo) * Math.sin(t1), at(lo), cx + w(hi) * Math.sin(t1), at(hi), cx + w(hi) * Math.sin(t0), at(hi)]).fill(shade(PALETTE.ablator, 1.22));
    }
  }
  // The rim: a bolted ring the full width, flat on top so the part above sits on it.
  g.rect(cx - r, at(dishT), d, h * SHIELD_RIM).fill(PALETTE.metalMid);
  g.rect(cx - r, at(1) - h * SHIELD_RIM * 0.3, d, h * SHIELD_RIM * 0.3).fill(PALETTE.metalLight);
  rivets(g, cx, at(dishT + SHIELD_RIM * 0.4), r, Math.min(h * SHIELD_RIM * 0.18, d * 0.016), PALETTE.metalDark, Math.max(0.08, d * 0.1), 1);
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
