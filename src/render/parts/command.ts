import { PALETTE, shade } from '../palette';
import { band, crinkle, flange, hatch, led, lod, porthole, rivets, seam, stringers, sx, type Pen } from './kit';

/**
 * Command and nose parts (Milestone PA, family A): the capsule, the probe core, the nose cone, the adapter and the fairing.
 * Each in its part's own frame: `cx` the centre line, `y` the base, `h` tall, `d` wide. Outlines match their lit profiles in
 * `partLighting.ts`.
 */

/** The capsule's top half-width, as a fraction of its diameter (its lit profile uses the same). */
export const CAPSULE_TOP = 0.3;

/**
 * The crew capsule, symmetric about its centre line: a white cone on a dark heat shield, a bolted lip, an orange band, panel seams,
 * a hatch under a big window with a glint, a small porthole each side, RCS ports at the shoulders and a docking ring on top.
 */
export function drawCapsule(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const top = CAPSULE_TOP * d;
  const halfAt = (t: number): number => half - (half - top) * t;
  const at = (t: number): number => y + h * t;
  const slice = (t0: number, t1: number, color: number): void => band(g, cx, at(t0), at(t1), halfAt(t0), halfAt(t1), color);
  slice(0, 1, PALETTE.hullWhite);
  // The heat shield and its bolted lip.
  slice(0, 0.09, PALETTE.ablator);
  slice(0.09, 0.125, PALETTE.metalMid);
  rivets(g, cx, at(0.107), halfAt(0.107), Math.min(0.02, h * 0.012), PALETTE.bolt, 0.12);
  // Panel lines: seams round the cone and faint vertical joins.
  for (const t of [0.34, 0.58, 0.82]) seam(g, cx, at(t), halfAt(t));
  stringers(g, cx, at(0.125), at(0.9), halfAt(0.125), halfAt(0.9), 6, PALETTE.hullSeam, Math.min(0.016, d * 0.012), 2);
  slice(0.2, 0.245, PALETTE.accentOrange);
  // Symmetric about the centre line: a hatch below a big window, a small porthole each side, RCS ports at the shoulders, a beacon on top.
  hatch(g, cx, at(0.385), d * 0.24, h * 0.17, PALETTE.hullSeam, shade(PALETTE.hullWhite, 0.96));
  porthole(g, cx, at(0.63), d * 0.115);
  if (lod(1)) for (const k of [-1, 1]) porthole(g, sx(cx, halfAt(0.6), k * 0.95), at(0.6), d * 0.045);
  if (lod(2)) {
    for (const theta of [-1.15, 1.15]) {
      const x = sx(cx, halfAt(0.76), theta);
      g.rect(x - d * 0.018, at(0.74), d * 0.036, h * 0.05).fill(PALETTE.metalBlack);
    }
    led(g, cx, at(0.86), d * 0.012, PALETTE.accentRed);
  }
  // The docking ring on top.
  slice(0.9, 0.93, PALETTE.metalDark);
  band(g, cx, at(0.93), at(1), top * 0.94, top * 0.9, PALETTE.metalLight);
  rivets(g, cx, at(0.965), top * 0.92, Math.min(0.014, h * 0.01), PALETTE.metalDark, 0.08);
}

/**
 * The probe core: an eight-sided avionics drum (alternate facets a shade apart), a gold foil wrap, a chamfered top plate with a
 * small sensor dome, status lights and a bolted foot.
 */
export function drawProbeCore(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const at = (t: number): number => y + h * t;
  g.rect(cx - half, at(0.06), d, h * 0.78).fill(PALETTE.metalDark);
  // The visible facets of an octagon: boundaries at −90°, −45°, 0°, 45°, 90°.
  const edges = [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2].map((theta) => sx(cx, half, theta));
  for (let k = 0; k < 4; k += 1) if (k % 2 === 1) g.rect(edges[k]!, at(0.06), edges[k + 1]! - edges[k]!, h * 0.78).fill(shade(PALETTE.metalDark, 1.18));
  // The foil wrap with its crinkle and seams.
  g.rect(cx - half, at(0.2), d, h * 0.38).fill(PALETTE.foilGold);
  crinkle(g, cx - half, at(0.2), d, h * 0.38, 11);
  if (lod(1)) for (const x of edges.slice(1, 4)) g.rect(x - d * 0.006, at(0.2), d * 0.012, h * 0.38).fill(PALETTE.foilGoldDark);
  g.rect(cx - half, at(0.2), d, h * 0.03).fill(PALETTE.foilGoldDark);
  g.rect(cx - half, at(0.55), d, h * 0.03).fill(PALETTE.foilGoldDark);
  // Status lights and a vent on the upper band.
  led(g, cx - d * 0.16, at(0.7), d * 0.016, PALETTE.accentGreen);
  led(g, cx - d * 0.08, at(0.7), d * 0.016, PALETTE.accentAmber);
  if (lod(2)) for (let k = 0; k < 4; k += 1) g.rect(cx + d * (0.06 + k * 0.05), at(0.66), d * 0.025, h * 0.09).fill(PALETTE.metalBlack);
  // The chamfered top plate and the sensor dome.
  g.poly([cx - half, at(0.84), cx + half, at(0.84), cx + half * 0.9, at(1), cx - half * 0.9, at(1)]).fill(PALETTE.metalLight);
  seam(g, cx, at(0.9), half * 0.95, PALETTE.metalMid);
  g.ellipse(cx + d * 0.18, at(1) - h * 0.005, d * 0.07, h * 0.05).fill(PALETTE.bolt);
  flange(g, cx, y, half, h * 0.06, PALETTE.metalMid);
}

/** The nose cone's half-width at `t` up it (0 base, 1 tip), as a fraction of its diameter (an ogive; its lit profile uses the same). */
export const noseHalf = (t: number): number => 0.5 * (0.06 + 0.94 * (1 - t) ** 0.62);

/** The nose cone: a white ogive with a dark tip cap, seams, an orange ring, and a bolted base flange. */
export function drawNoseCone(g: Pen, cx: number, y: number, h: number, d: number): void {
  const at = (t: number): number => y + h * t;
  const slice = (t0: number, t1: number, color: number): void => {
    const steps = Math.max(1, Math.ceil((t1 - t0) * 12));
    const pts: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = t0 + ((t1 - t0) * i) / steps;
      pts.push(cx + d * noseHalf(t), at(t));
    }
    for (let i = steps; i >= 0; i -= 1) {
      const t = t0 + ((t1 - t0) * i) / steps;
      pts.push(cx - d * noseHalf(t), at(t));
    }
    g.poly(pts).fill(color);
  };
  slice(0, 1, PALETTE.hullWhite);
  slice(0.86, 1, PALETTE.metalDark);
  slice(0.15, 0.19, PALETTE.accentOrange);
  for (const t of [0.4, 0.66]) seam(g, cx, at(t), d * noseHalf(t));
  if (lod(2)) {
    // Faint joins converging on the tip.
    for (let k = 0; k < 5; k += 1) {
      const theta = -Math.PI / 2 + (Math.PI * (k + 0.5)) / 5;
      const s = Math.sin(theta);
      const w = Math.min(0.012, d * 0.01) * Math.max(0.3, Math.cos(theta));
      const ts = [0, 1, 2, 3, 4, 5, 6].map((i) => 0.2 + (0.64 * i) / 6);
      const pts: number[] = [];
      for (const t of ts) pts.push(cx + d * noseHalf(t) * s - w, at(t));
      for (const t of [...ts].reverse()) pts.push(cx + d * noseHalf(t) * s + w, at(t));
      g.poly(pts).fill(PALETTE.hullSeam);
    }
  }
  flange(g, cx, y, d * noseHalf(0), Math.min(0.09, h * 0.08), PALETTE.metalMid);
}

/** The adapter: a grey conical skirt with converging stringers, a dark band, and bolted flanges at both ends. */
export function drawAdapter(g: Pen, cx: number, y: number, h: number, d: number, topFraction: number): void {
  const half = d / 2;
  const top = half * topFraction;
  const halfAt = (t: number): number => half + (top - half) * t;
  const at = (t: number): number => y + h * t;
  band(g, cx, y, y + h, half, top, PALETTE.metalLight);
  stringers(g, cx, at(0.08), at(0.92), halfAt(0.08), halfAt(0.92), Math.max(6, Math.round(d * 5)), shade(PALETTE.metalLight, 0.84), Math.min(0.03, d * 0.014));
  band(g, cx, at(0.46), at(0.56), halfAt(0.46), halfAt(0.56), PALETTE.metalDark);
  const lip = Math.min(0.1, h * 0.1);
  flange(g, cx, y, half, lip, PALETTE.metalMid);
  flange(g, cx, y + h - lip, top, lip, PALETTE.metalMid, true);
}

/**
 * A fairing, drawn over what it covers: a pale shell with an ogive top, the split line down its middle with its separation bolts,
 * stringers and a base ring.
 */
export function drawFairing(g: Pen, cx: number, bottom: number, h: number, w: number): void {
  const half = w / 2;
  const top = bottom + h;
  const shoulder = top - h * 0.28;
  const shell = { color: PALETTE.fairingShell, alpha: 0.86 };
  g.poly([cx - half, bottom, cx + half, bottom, cx + half, shoulder, cx + half * 0.78, top - h * 0.14, cx + half * 0.45, top - h * 0.04, cx, top, cx - half * 0.45, top - h * 0.04, cx - half * 0.78, top - h * 0.14, cx - half, shoulder]).fill(shell);
  if (lod(1)) {
    for (const k of [-0.62, -0.25, 0.25, 0.62]) g.rect(cx + half * k - 0.008, bottom + h * 0.06, 0.016, shoulder - bottom - h * 0.06).fill({ color: PALETTE.hullSeam, alpha: 0.6 });
    g.rect(cx - half, shoulder - 0.01, w, 0.02).fill({ color: PALETTE.hullSeam, alpha: 0.6 });
  }
  // The split line with its bolts.
  g.rect(cx - 0.014, bottom, 0.028, h * 0.97).fill({ color: PALETTE.metalDark, alpha: 0.55 });
  if (lod(2)) for (let at = bottom + 0.12; at < top - h * 0.1; at += 0.25) g.circle(cx, at, 0.018).fill({ color: PALETTE.metalDark, alpha: 0.7 });
  g.rect(cx - half, bottom, w, Math.min(0.1, h * 0.07)).fill(PALETTE.metalMid);
  g.circle(cx, top - h * 0.02, Math.min(0.05, half * 0.08)).fill(PALETTE.metalDark);
}
