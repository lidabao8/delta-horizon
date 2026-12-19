import { PALETTE, shade } from '../palette';
import { tankSkin } from '../tankSkins';
import { band, flange, hazard, lod, rivets, seam, stringers, sx, type Pen } from './kit';

/**
 * Tanks and structure (Milestone PA, family B): the tank in every skin and size, the stack decoupler (its approved look kept), the
 * tapering decoupler, the radial decoupler, the strut, both docking ports, and the shroud a decoupler puts round an engine.
 */

/**
 * A propellant tank, symmetric about its centre line: the skin's body, bolted end rings in the skin's band colour, weld lines just
 * inside them, panel seams about every metre and faint stringers. Looks alike from 0.375 m to 9.5 m long.
 */
export function drawTank(g: Pen, cx: number, y: number, h: number, d: number, skinId?: string): void {
  const half = d / 2;
  const skin = tankSkin(skinId);
  const ring = Math.min(0.12, h * 0.1);
  g.rect(cx - half, y, d, h).fill(skin.body);
  if (skin.pattern === 'stripes' && skin.accent !== undefined) {
    for (let at = y + ring + 0.5; at + 0.3 < y + h - ring; at += 1.4) g.rect(cx - half, at, d, 0.3).fill(skin.accent);
  } else if (skin.pattern === 'halves' && skin.accent !== undefined) {
    const sections = Math.max(1, Math.round((h - 2 * ring) / 1.6));
    for (let i = 0; i < sections; i += 1) {
      const from = y + ring + ((h - 2 * ring) * i) / sections;
      g.rect(i % 2 === 0 ? cx - half : cx, from, half, (h - 2 * ring) / sections).fill(skin.accent);
    }
  }
  const seamColor = shade(skin.body, 0.8);
  stringers(g, cx, y + ring, y + h - ring, half, half, Math.max(4, Math.round(d * 4)), shade(skin.body, 0.93), Math.min(0.014, d * 0.01), 2);
  // Weld lines just inside the end rings, and panel seams between.
  seam(g, cx, y + ring + 0.05, half, seamColor, 0.012);
  seam(g, cx, y + h - ring - 0.05, half, seamColor, 0.012);
  const panels = Math.max(1, Math.round((h - 2 * ring) / 1.1));
  for (let i = 1; i < panels; i += 1) seam(g, cx, y + ring + ((h - 2 * ring) * i) / panels, half, seamColor);
  flange(g, cx, y, half, ring, skin.band);
  flange(g, cx, y + h - ring, half, ring, skin.band, true);
}

/**
 * A stack decoupler as approved on 2026-11-30: a dark studded ring at the foot, an opaque body of blue-grey panels between pale ribs
 * spaced by angle (bunching at the edges, each shaded across), and an amber collar on the engine's side with a dark arrow pointing up.
 */
export function drawDecouplerCage(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const foot = h * 0.13;
  const collar = h * 0.24;
  const cageY = y + foot;
  const cageH = h - foot - collar;
  g.rect(cx - half, cageY, d, cageH).fill(0x8ea3b9);
  drawRibs(g, (_t, k) => cx + half * k, cageY, cageH, 6, 0xdce7f2);
  g.rect(cx - half, y, d, foot).fill(0x59606b);
  g.rect(cx - half, y + foot * 0.78, d, foot * 0.22).fill(0x8a93a0);
  // The studs stay inside the foot ring, so nothing drawn reaches below the part (2026-12-12).
  for (let i = 0; i < 15; i += 1) g.circle(cx - half + (d * (i + 0.5)) / 15, y + foot * 0.42, Math.min(0.03, d / 50, foot * 0.4)).fill(0xdfe4ea);
  g.rect(cx - half, y + h - collar, d, collar).fill(PALETTE.decouplerStripe);
  g.poly([cx - half * 0.2, y + h - collar * 0.85, cx + half * 0.2, y + h - collar * 0.85, cx, y + h - collar * 0.12]).fill(0x2d3139);
}

/** A tapering stack decoupler: the same cage colours on straight sides narrowing to `topHalf`, with the studded foot and amber collar. */
export function drawTaperedDecoupler(g: Pen, cx: number, y: number, h: number, half: number, topHalf: number): void {
  const halfAt = (t: number): number => half + (topHalf - half) * t;
  const at = (t: number): number => y + h * t;
  band(g, cx, y, y + h, half, topHalf, 0x8ea3b9);
  stringers(g, cx, at(0.13), at(0.76), halfAt(0.13), halfAt(0.76), 6, 0xdce7f2, Math.min(0.05, half * 0.08), 0);
  band(g, cx, y, at(0.13), half, halfAt(0.13), 0x59606b);
  rivets(g, cx, at(0.065), halfAt(0.065), Math.min(0.03, half / 25, h * 0.06), 0xdfe4ea, 0.14, 1);
  band(g, cx, at(0.76), at(1), halfAt(0.76), topHalf, PALETTE.decouplerStripe);
  g.poly([cx - topHalf * 0.2, at(0.8), cx + topHalf * 0.2, at(0.8), cx, at(0.97)]).fill(0x2d3139);
}

/**
 * A radial decoupler: a chamfered clamp block in dark metal, its separation plane down the middle, hazard bands at each end and two
 * pyro bolts.
 */
export function drawRadialDecoupler(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const c = Math.min(half * 0.5, h * 0.08);
  g.poly([cx - half, y + c, cx - half + c, y, cx + half - c, y, cx + half, y + c, cx + half, y + h - c, cx + half - c, y + h, cx - half + c, y + h, cx - half, y + h - c]).fill(PALETTE.metalDark);
  g.rect(cx - half * 0.7, y + h * 0.16, d * 0.7, h * 0.68).fill(PALETTE.metalMid);
  hazard(g, cx - half * 0.7, y + h * 0.06, d * 0.7, h * 0.08, d * 0.12);
  hazard(g, cx - half * 0.7, y + h * 0.86, d * 0.7, h * 0.08, d * 0.12);
  g.rect(cx - d * 0.03, y + h * 0.16, d * 0.06, h * 0.68).fill(PALETTE.metalBlack);
  for (const t of [0.32, 0.68]) {
    g.circle(cx, y + h * t, half * 0.42).fill(PALETTE.metalLight);
    if (lod(1)) g.circle(cx, y + h * t, half * 0.2).fill(PALETTE.accentRed);
  }
}

/** A radial mount (2026-12-04): a plain bolted bracket with a cross brace, no hazard stripes (it never separates). */
export function drawRadialMount(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  const c = Math.min(half * 0.5, h * 0.08);
  g.poly([cx - half, y + c, cx - half + c, y, cx + half - c, y, cx + half, y + c, cx + half, y + h - c, cx + half - c, y + h, cx - half + c, y + h, cx - half, y + h - c]).fill(PALETTE.metalDark);
  g.rect(cx - half * 0.7, y + h * 0.08, d * 0.7, h * 0.84).fill(PALETTE.metalLight);
  if (lod(1)) {
    const w = Math.max(0.01, d * 0.08);
    g.moveTo(cx - half * 0.6, y + h * 0.14).lineTo(cx + half * 0.6, y + h * 0.86).stroke({ color: PALETTE.metalMid, width: w });
    g.moveTo(cx + half * 0.6, y + h * 0.14).lineTo(cx - half * 0.6, y + h * 0.86).stroke({ color: PALETTE.metalMid, width: w });
  }
  for (const t of [0.15, 0.85]) if (lod(1)) g.circle(cx, y + h * t, half * 0.22).fill(PALETTE.bolt);
}

/** A strut: a light tube between dark end clamps, with a turnbuckle in the middle. */
export function drawStrut(g: Pen, cx: number, y: number, h: number, d: number): void {
  const half = d / 2;
  g.rect(cx - half * 0.45, y, d * 0.45, h).fill(PALETTE.metalLight);
  if (lod(1)) g.rect(cx - half * 0.3, y, d * 0.12, h).fill(shade(PALETTE.metalLight, 1.12));
  const clamp = Math.min(0.14, h * 0.14);
  for (const at of [y, y + h - clamp]) {
    g.rect(cx - half, at, d, clamp).fill(PALETTE.metalDark);
    if (lod(2)) g.circle(cx, at + clamp / 2, half * 0.3).fill(PALETTE.bolt);
  }
  g.rect(cx - half * 0.7, y + h * 0.44, d * 0.7, h * 0.12).fill(PALETTE.metalMid);
  if (lod(1)) g.rect(cx - half * 0.7, y + h * 0.49, d * 0.7, h * 0.02).fill(PALETTE.metalDark);
}

/**
 * A strut placed end to end (2026-11-30): a light tube from (`cx` − span/2, `cy` − span/2) to the other end, with a dark clamp at each
 * end and a turnbuckle in the middle. `d` is its thickness. The span is in drawing metres (x right, y up).
 */
export function drawStrutSpan(g: Pen, cx: number, cy: number, span: { readonly x: number; readonly y: number }, d: number): void {
  const length = Math.hypot(span.x, span.y) || 1;
  const ux = span.x / length;
  const uy = span.y / length;
  const along = (t: number): [number, number] => [cx + span.x * (t - 0.5), cy + span.y * (t - 0.5)];
  const bar = (t0: number, t1: number, width: number, color: number): void => {
    const [x0, y0] = along(t0);
    const [x1, y1] = along(t1);
    const nx = -uy * (width / 2);
    const ny = ux * (width / 2);
    g.poly([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]).fill(color);
  };
  const clampT = Math.min(0.2, (d * 1.1) / length);
  bar(clampT * 0.5, 1 - clampT * 0.5, d * 0.45, PALETTE.metalLight);
  if (lod(1)) bar(clampT * 0.5, 1 - clampT * 0.5, d * 0.12, shade(PALETTE.metalLight, 1.12));
  const mid = Math.min(0.12, (d * 1.2) / length);
  bar(0.5 - mid / 2, 0.5 + mid / 2, d * 0.7, PALETTE.metalMid);
  if (lod(1)) bar(0.5 - mid * 0.1, 0.5 + mid * 0.1, d * 0.72, PALETTE.metalDark);
  for (const t of [0, 1]) {
    const [x, y] = along(t);
    g.circle(x, y, d * 0.55).fill(PALETTE.metalDark);
    if (lod(2)) g.circle(x, y, d * 0.22).fill(PALETTE.bolt);
  }
}

/** Guide petals in a row on a docking face (`dir` +1 pointing up, −1 down), as tall as `tall`, across `w` centred on `cx`, from `base`. */
function petals(g: Pen, cx: number, base: number, w: number, tall: number, dir: number): void {
  for (const k of [-0.62, 0, 0.62]) {
    const x = cx + (w / 2) * k;
    const pw = (w / 2) * (k === 0 ? 0.36 : 0.22);
    g.poly([x - pw, base, x + pw, base, x, base + dir * tall]).fill(k === 0 ? PALETTE.metalLight : PALETTE.metalMid);
  }
}

/**
 * A stack docking port: a bolted grey collar narrowing to its open face, where a dark seal ring and three guide petals show
 * which way it points (`facing`: up, down, or neither while docked).
 */
export function drawStackPort(g: Pen, cx: number, y: number, h: number, d: number, facing: string | null): void {
  const half = d / 2;
  const top = half * 0.8;
  const halfAt = (t: number): number => half + (top - half) * t;
  const at = (t: number): number => y + h * t;
  if (facing === 'up') {
    band(g, cx, y, at(0.62), half, halfAt(0.62), PALETTE.metalMid);
    band(g, cx, y, at(0.14), half, halfAt(0.14), PALETTE.metalDark);
    rivets(g, cx, at(0.07), halfAt(0.07), Math.min(0.02, h * 0.04), PALETTE.bolt, 0.12, 1);
    band(g, cx, at(0.62), at(0.74), halfAt(0.62), halfAt(0.74), PALETTE.metalBlack);
    petals(g, cx, at(0.74), 2 * halfAt(0.74), h * 0.26, 1);
  } else if (facing === 'down') {
    band(g, cx, at(0.38), at(1), halfAt(0.38), top, PALETTE.metalMid);
    band(g, cx, at(0.86), at(1), halfAt(0.86), top, PALETTE.metalDark);
    rivets(g, cx, at(0.93), halfAt(0.93), Math.min(0.02, h * 0.04), PALETTE.bolt, 0.12, 1);
    band(g, cx, at(0.26), at(0.38), halfAt(0.26), halfAt(0.38), PALETTE.metalBlack);
    petals(g, cx, at(0.26), 2 * halfAt(0.26), h * 0.26, -1);
  } else {
    band(g, cx, y, y + h, half, top, PALETTE.metalMid);
    band(g, cx, at(0.44), at(0.56), halfAt(0.44), halfAt(0.56), PALETTE.metalBlack);
    rivets(g, cx, at(0.2), halfAt(0.2), Math.min(0.02, h * 0.04), PALETTE.bolt, 0.12, 1);
  }
}

/** A side docking port: a grey block whose open face (`left` or `right` in the drawing, or neither) carries the dark seal ring and petals. */
export function drawSidePort(g: Pen, cx: number, y: number, h: number, d: number, facing: string | null): void {
  const half = d / 2;
  // The sim's left is the drawing's −x.
  const dir = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
  const bodyHalf = dir === 0 ? half : half * 0.7;
  const bodyX = cx - dir * (half - bodyHalf);
  g.rect(bodyX - bodyHalf, y, 2 * bodyHalf, h).fill(PALETTE.metalMid);
  g.rect(bodyX - bodyHalf, y, 2 * bodyHalf, h * 0.08).fill(PALETTE.metalDark);
  g.rect(bodyX - bodyHalf, y + h * 0.92, 2 * bodyHalf, h * 0.08).fill(PALETTE.metalDark);
  if (lod(2)) for (const t of [0.2, 0.5, 0.8]) g.circle(bodyX - dir * bodyHalf * 0.5, y + h * t, d * 0.04).fill(PALETTE.bolt);
  if (dir === 0) return;
  const face = bodyX + dir * bodyHalf;
  const ring = half * 0.14;
  g.rect(dir > 0 ? face : face - ring, y + h * 0.1, ring, h * 0.8).fill(PALETTE.metalBlack);
  const base = face + dir * ring;
  const reach = Math.max(0.02, Math.abs(cx + dir * half - base)) * dir;
  for (const k of [-0.62, 0, 0.62]) {
    const yy = y + h / 2 + (h * 0.4) * k;
    const pw = h * 0.4 * (k === 0 ? 0.36 : 0.22);
    g.poly([base, yy - pw, base, yy + pw, base + reach, yy]).fill(k === 0 ? PALETTE.metalLight : PALETTE.metalMid);
  }
}

/**
 * A decoupler's shroud round the engine above it, in SFS's manner: a skirt standing on the decoupler, as wide as it at its foot and as
 * the part above the engine at its top. Pale blue panels between white ribs spaced by angle round the cylinder (each panel darker on
 * its left), a white band at the top with a mount box and a downward triangle (the engine's mount seen through), and a white foot ring
 * with dark slots. Glass in the builder (the engine shows through); fully opaque once launched.
 */
export function drawShroud(g: Pen, cx: number, bottomY: number, heightM: number, diameterM: number, topDiameterM = diameterM, opaque = false): void {
  const bottomHalf = diameterM / 2;
  const topHalf = topDiameterM / 2;
  const halfAt = (t: number): number => bottomHalf + (topHalf - bottomHalf) * t;
  const at = (t: number, k: number): number => cx + halfAt(t) * k;
  const glass = (color: number) => (opaque ? { color, alpha: 1 } : { color, alpha: 0.5 });
  const foot = Math.min(0.1, heightM * 0.1, diameterM * 0.08);
  const topBand = Math.min(0.12, heightM * 0.12, diameterM * 0.1);
  const y0 = bottomY + foot;
  const y1 = bottomY + heightM - topBand;
  const t0 = foot / heightM;
  const t1 = (heightM - topBand) / heightM;
  // The panels: a lighter right part and a darker left strip in each gap between ribs.
  const n = 10;
  for (let i = 0; i < n; i += 1) {
    const a0 = Math.sin(-Math.PI / 2 + (Math.PI * i) / n);
    const a1 = Math.sin(-Math.PI / 2 + (Math.PI * (i + 1)) / n);
    const am = a0 + (a1 - a0) * 0.35;
    g.poly([at(t0, a0), y0, at(t0, am), y0, at(t1, am), y1, at(t1, a0), y1]).fill(glass(0x94b3d0));
    g.poly([at(t0, am), y0, at(t0, a1), y0, at(t1, a1), y1, at(t1, am), y1]).fill(glass(0xbcd4ea));
  }
  drawRibs(g, at, bottomY, heightM, n, PALETTE.shroud);
  // The top band, with the mount box and the triangle under it.
  const white = 0xf1f3f5;
  band(g, cx, y1, bottomY + heightM, halfAt(t1), topHalf, white);
  if (lod(1)) g.rect(cx - halfAt(t1), y1 + topBand * 0.3, 2 * halfAt(t1), topBand * 0.12).fill(0xc9d0d8);
  const boxW = Math.min(diameterM * 0.16, 0.3);
  const boxH = Math.min(heightM * 0.16, boxW * 0.8);
  g.rect(cx - boxW / 2, y1 - boxH, boxW, boxH).fill(white);
  if (lod(1)) {
    g.rect(cx - boxW * 0.32, y1 - boxH * 0.8, boxW * 0.64, boxH * 0.55).fill(0xd5dbe2);
    for (const k of [-0.38, 0.38]) g.rect(cx + boxW * k - boxW * 0.05, y1 - boxH, boxW * 0.1, boxH).fill(0xdfe4ea);
  }
  g.poly([cx - boxW * 0.45, y1 - boxH, cx + boxW * 0.45, y1 - boxH, cx, y1 - boxH - boxW * 0.6]).fill(0xe3e8ed);
  // The foot ring with its slots.
  band(g, cx, bottomY, y0, bottomHalf, halfAt(t0), white);
  if (lod(1)) {
    const slots = Math.max(8, Math.round(diameterM * 12));
    for (let k = 0; k < slots; k += 1) {
      const theta = -Math.PI / 2 + (Math.PI * (k + 0.5)) / slots;
      const c = Math.cos(theta);
      if (c < 0.2) continue;
      const x = sx(cx, bottomHalf, theta);
      const w = Math.min(0.03, diameterM * 0.02) * c;
      g.rect(x - w, bottomY + foot * 0.25, 2 * w, foot * 0.5).fill(PALETTE.metalDark);
    }
  }
}

/**
 * Solid ribs on a round cage: spaced evenly by angle round the cylinder, so they bunch up toward its edges, one on each edge and
 * `n - 1` between; each is shaded across (bright in the middle, darker at its sides) so it reads as round. `at(t, k)` is the
 * x at height fraction t of the point k (−1 to 1) across the cage.
 */
export function drawRibs(g: Pen, at: (t: number, k: number) => number, bottomY: number, heightM: number, n: number, color: number): void {
  const halfAngle = (0.22 * Math.PI) / n;
  const shades = [0.74, 0.88, 1, 0.88, 0.74];
  for (let i = 0; i <= n; i += 1) {
    const centre = (i / n) * Math.PI - Math.PI / 2;
    shades.forEach((factor, strip) => {
      const lo = Math.max(-Math.PI / 2, centre - halfAngle + (strip * 2 * halfAngle) / shades.length);
      const hi = Math.min(Math.PI / 2, centre - halfAngle + ((strip + 1) * 2 * halfAngle) / shades.length);
      if (hi <= lo) return;
      const k0 = Math.sin(lo);
      const k1 = Math.sin(hi);
      g.poly([at(0, k0), bottomY, at(0, k1), bottomY, at(1, k1), bottomY + heightM, at(1, k0), bottomY + heightM]).fill(shade(color, factor));
    });
  }
}

/** What a beam or panel looks like (2026-12-19): the part data's `beam.look`. */
export type BeamLook = 'truss' | 'girder' | 'frame' | 'pipe' | 'panel' | 'foil';

/**
 * A beam or panel placed end to end (2026-12-19), centred on (`cx`, `cy`) along `span` and `w` wide: an open lattice truss, a girder
 * (an I-beam seen from the side, its web pierced by round holes), a box frame (an outline braced by a cross in every square bay), a
 * pipe with flanges, a riveted hull panel, or a panel of crinkled gold foil. Drawn in the part's own frame and turned to its span,
 * so it looks alike at any angle and from 0.1 m to 20 m long.
 */
export function drawBeamSpan(g: Pen, cx: number, cy: number, span: { readonly x: number; readonly y: number }, w: number, look: BeamLook): void {
  const length = Math.hypot(span.x, span.y) || 1e-3;
  const ux = span.x / length;
  const uy = span.y / length;
  // Local (s along, t across) to drawing metres; s runs −length/2 to length/2, t −w/2 to w/2.
  const at = (s: number, t: number): [number, number] => [cx + ux * s - uy * t, cy + uy * s + ux * t];
  const quad = (s0: number, s1: number, t0: number, t1: number, color: number): void => {
    const [ax, ay] = at(s0, t0);
    const [bx, by] = at(s1, t0);
    const [qx, qy] = at(s1, t1);
    const [dx, dy] = at(s0, t1);
    g.poly([ax, ay, bx, by, qx, qy, dx, dy]).fill(color);
  };
  const bar = (s0: number, t0: number, s1: number, t1: number, thick: number, color: number): void => {
    const [ax, ay] = at(s0, t0);
    const [bx, by] = at(s1, t1);
    const len = Math.hypot(bx - ax, by - ay) || 1e-6;
    const nx = (-(by - ay) / len) * (thick / 2);
    const ny = ((bx - ax) / len) * (thick / 2);
    g.poly([ax + nx, ay + ny, bx + nx, by + ny, bx - nx, by - ny, ax - nx, ay - ny]).fill(color);
  };
  const L = length / 2;
  const H = w / 2;
  const bays = (size: number): number => Math.max(1, Math.round(length / Math.max(size, 0.05)));

  if (look === 'truss') {
    const chord = Math.max(0.03, Math.min(0.12, w * 0.12));
    const lace = chord * 0.6;
    const n = bays(w);
    const bay = length / n;
    // Everything stays inside the part's box (the art is tested so): rungs and lacing are inset by half their own width.
    const inset = lace / 2;
    const rungAt = (i: number): number => Math.min(L - inset, Math.max(-L + inset, -L + i * bay));
    for (let i = 0; i < n; i += 1) {
      // Diagonals alternate, so the lacing zigzags; a rung closes each bay.
      const t0 = i % 2 === 0 ? -H + chord : H - chord;
      bar(rungAt(i) + inset, t0, rungAt(i + 1) - inset, -t0, lace, PALETTE.metalMid);
      bar(rungAt(i), -H, rungAt(i), H, lace, PALETTE.metalMid);
    }
    bar(rungAt(n), -H, rungAt(n), H, lace, PALETTE.metalMid);
    quad(-L, L, H - chord, H, PALETTE.metalLight);
    quad(-L, L, -H, -H + chord, PALETTE.metalLight);
    if (lod(1)) {
      quad(-L, L, H - chord * 0.35, H, shade(PALETTE.metalLight, 1.12));
      quad(-L, L, -H, -H + chord * 0.3, shade(PALETTE.metalLight, 0.82));
    }
    if (lod(2)) for (let i = 0; i <= n; i += 1) for (const t of [H - chord / 2, -H + chord / 2]) g.circle(...at(Math.min(L - chord / 2, Math.max(-L + chord / 2, -L + i * bay)), t), chord * 0.32).fill(PALETTE.bolt);
    return;
  }

  if (look === 'girder') {
    const flangeT = Math.max(0.02, w * 0.18);
    quad(-L, L, -H + flangeT, H - flangeT, PALETTE.metalDark);
    quad(-L, L, H - flangeT, H, PALETTE.metalMid);
    quad(-L, L, -H, -H + flangeT, PALETTE.metalMid);
    if (lod(1)) {
      quad(-L, L, H - flangeT * 0.3, H, PALETTE.metalLight);
      const web = w - 2 * flangeT;
      const n = bays(Math.max(web * 1.6, 0.2));
      const bay = length / n;
      // Round lightening holes in the web, a stiffener between each pair.
      for (let i = 0; i < n; i += 1) {
        const s = -L + (i + 0.5) * bay;
        g.circle(...at(s, 0), Math.min(web * 0.32, bay * 0.3)).fill(PALETTE.metalBlack);
        if (i > 0) bar(-L + i * bay, -H + flangeT, -L + i * bay, H - flangeT, Math.max(0.01, flangeT * 0.4), PALETTE.metalMid);
      }
    }
    quad(-L, -L + Math.min(0.04, length * 0.05), -H, H, PALETTE.metalBlack);
    quad(L - Math.min(0.04, length * 0.05), L, -H, H, PALETTE.metalBlack);
    return;
  }

  if (look === 'frame') {
    const rail = Math.max(0.025, Math.min(0.1, w * 0.08));
    const n = bays(w);
    const bay = length / n;
    for (let i = 0; i < n; i += 1) {
      // The cross braces run corner to corner inside the rails, so nothing pokes past the frame.
      const s0 = -L + i * bay + rail;
      const s1 = -L + (i + 1) * bay - rail;
      bar(s0, -H + rail, s1, H - rail, rail * 0.55, PALETTE.metalMid);
      bar(s0, H - rail, s1, -H + rail, rail * 0.55, PALETTE.metalMid);
      if (i > 0) quad(-L + i * bay - rail * 0.4, -L + i * bay + rail * 0.4, -H, H, PALETTE.metalLight);
    }
    quad(-L, L, H - rail, H, PALETTE.metalLight);
    quad(-L, L, -H, -H + rail, PALETTE.metalLight);
    quad(-L, -L + rail, -H, H, PALETTE.metalLight);
    quad(L - rail, L, -H, H, PALETTE.metalLight);
    if (lod(2)) for (let i = 0; i <= n; i += 1) for (const t of [H - rail / 2, -H + rail / 2]) g.circle(...at(Math.min(L - rail / 2, Math.max(-L + rail / 2, -L + i * bay)), t), rail * 0.35).fill(PALETTE.metalDark);
    return;
  }

  if (look === 'pipe') {
    // The tube is 80% of the width; the flanges take the full width.
    quad(-L, L, -H * 0.8, H * 0.8, PALETTE.metalMid);
    quad(-L, L, H * 0.12, H * 0.5, PALETTE.metalLight);
    if (lod(1)) quad(-L, L, H * 0.24, H * 0.36, shade(PALETTE.metalLight, 1.12));
    quad(-L, L, -H * 0.8, -H * 0.45, PALETTE.metalDark);
    const flange = Math.max(0.02, w * 0.3);
    const n = Math.max(1, Math.round(length / 2));
    for (let i = 0; i <= n; i += 1) {
      const s = Math.min(L - flange / 2, Math.max(-L + flange / 2, -L + (length * i) / n));
      quad(s - flange / 2, s + flange / 2, -H, H, PALETTE.metalDark);
      if (lod(1)) quad(s - flange / 2, s - flange / 4, -H, H, PALETTE.metalMid);
    }
    return;
  }

  if (look === 'panel') {
    quad(-L, L, -H, H, PALETTE.hullWhite);
    const edge = Math.max(0.015, Math.min(0.05, Math.min(w, length) * 0.06));
    quad(-L, L, -H, -H + edge, PALETTE.hullGrey);
    quad(-L, -L + edge, -H, H, PALETTE.hullGrey);
    quad(L - edge, L, -H, H, PALETTE.hullGrey);
    if (lod(1)) quad(-L, L, H - edge * 0.6, H, shade(PALETTE.hullWhite, 1.04));
    // Seams about every metre each way, rivets along the edges.
    const seamW = Math.max(0.008, edge * 0.35);
    const along = Math.max(1, Math.round(length));
    for (let i = 1; i < along; i += 1) quad(-L + (length * i) / along - seamW / 2, -L + (length * i) / along + seamW / 2, -H + edge, H, PALETTE.hullSeam);
    const across = Math.max(1, Math.round(w));
    for (let i = 1; i < across; i += 1) quad(-L + edge, L - edge, -H + (w * i) / across - seamW / 2, -H + (w * i) / across + seamW / 2, PALETTE.hullSeam);
    if (lod(2)) {
      const step = Math.max(0.12, edge * 4);
      for (let s = -L + step / 2; s < L; s += step) for (const t of [H - edge * 0.9, -H + edge * 1.4]) if (w > edge * 4) g.circle(...at(s, t), edge * 0.22).fill(PALETTE.hullSeam);
    }
    return;
  }

  // Foil: a gold sheet crinkled into facets, darker and lighter by turns.
  quad(-L, L, -H, H, PALETTE.foilGold);
  if (lod(1)) {
    const cell = Math.max(0.12, Math.min(0.4, Math.min(length, w) / 2));
    const ns = Math.max(1, Math.round(length / cell));
    const nt = Math.max(1, Math.round(w / cell));
    for (let i = 0; i < ns; i += 1) {
      for (let j = 0; j < nt; j += 1) {
        const s0 = -L + (length * i) / ns;
        const s1 = -L + (length * (i + 1)) / ns;
        const t0 = -H + (w * j) / nt;
        const t1 = -H + (w * (j + 1)) / nt;
        const [ax, ay] = at(s0, t0);
        const [bx, by] = at(s1, t0);
        const [qx, qy] = at(s1, t1);
        const [dx, dy] = at(s0, t1);
        const dark = (i * 7 + j * 3) % 3 === 0;
        if ((i + j) % 2 === 0) g.poly([ax, ay, bx, by, qx, qy]).fill(dark ? PALETTE.foilGoldDark : PALETTE.foilGoldLight);
        else g.poly([ax, ay, qx, qy, dx, dy]).fill(dark ? PALETTE.foilGoldLight : PALETTE.foilGoldDark);
      }
    }
  }
  const hem = Math.max(0.01, Math.min(0.03, Math.min(w, length) * 0.04));
  quad(-L, L, H - hem, H, PALETTE.foilGoldDark);
  quad(-L, L, -H, -H + hem, PALETTE.foilGoldDark);
}
