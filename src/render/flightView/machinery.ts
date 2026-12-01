import type { Graphics } from 'pixi.js';
import { shade } from '../palette';

/**
 * Industrial parts drawn in 2.5D: the art is flat, but every shape is the true projection of a solid of revolution seen from a camera
 * tilted a little above the horizon (`TILT`), so a ring is an ellipse whose front half curves down, a cap shows as an ellipse,
 * radial fins and spokes sit at their real angles, and a dish's rim is a tilted ellipse. Nothing here is a shaded layer pretending to be
 * round: positions come from `x = r·sin θ`, `y = h − r·cos θ·sin(tilt)`, with θ = 0 facing the viewer. Colours are flat; the part
 * lighting shades them as it does every other part.
 */

export const TILT = 0.3;
const SIN_T = Math.sin(TILT);

type Pen = Graphics;

/** The points of the front (nearer) half of a ring of radius `r` at height `y`, left to right. */
function frontArc(cx: number, y: number, r: number, steps = 14): number[] {
  const out: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const a = Math.PI + (Math.PI * i) / steps;
    out.push(cx + r * Math.cos(a), y + r * SIN_T * Math.sin(a));
  }
  return out;
}

/** The same arc, right to left. */
const backwards = (points: number[]): number[] => {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i]!, points[i + 1]!);
  return out;
};

/** A full ellipse (a ring seen from above its plane). */
export function ring(g: Pen, cx: number, y: number, r: number, color: number): void {
  g.ellipse(cx, y, r, r * SIN_T).fill(color);
}

/**
 * A cylinder of radius `r` standing from `yBottom` to `yTop` (the top and bottom ellipses' centres): its side, its rounded foot, and
 * its top face. `top` is the colour of the top face.
 */
export function drum(g: Pen, cx: number, yBottom: number, yTop: number, r: number, side: number, top: number): void {
  g.rect(cx - r, yBottom, 2 * r, yTop - yBottom).fill(side);
  g.poly(frontArc(cx, yBottom, r)).fill(side);
  ring(g, cx, yTop, r, top);
}

/** A band round a cylinder at height `y`, `thick` tall: its front is bounded by two curved arcs. */
export function band(g: Pen, cx: number, y: number, r: number, thick: number, color: number): void {
  g.poly([...frontArc(cx, y + thick / 2, r), ...backwards(frontArc(cx, y - thick / 2, r))]).fill(color);
}

/** A point on a cylinder's surface at height `y`, angle `theta` (0 faces the viewer). */
export const onSurface = (cx: number, y: number, r: number, theta: number): { x: number; y: number } => ({ x: cx + r * Math.sin(theta), y: y - r * Math.cos(theta) * SIN_T });

/** Round heads (bolts, rivets) along the front of a ring at `y`: `count` of them between the angles ±`spread`. */
export function studs(g: Pen, cx: number, y: number, r: number, count: number, size: number, color: number, spread = 1.35): void {
  for (let i = 0; i < count; i += 1) {
    const theta = count === 1 ? 0 : -spread + (2 * spread * i) / (count - 1);
    const p = onSurface(cx, y, r, theta);
    g.ellipse(p.x, p.y, size * Math.max(0.35, Math.cos(theta)), size).fill(color);
  }
}

/** A radial plate (a fin) standing on a cylinder at angle `theta`, from radius `r0` out to `r1`, between heights `y0` and `y1`. */
export function fin(g: Pen, cx: number, y0: number, y1: number, r0: number, r1: number, theta: number, color: number): void {
  const a = onSurface(cx, 0, r0, theta);
  const b = onSurface(cx, 0, r1, theta);
  g.poly([a.x, y0 + a.y, b.x, y0 + b.y, b.x, y1 + b.y, a.x, y1 + a.y]).fill(color);
}

/** A vertical pipe: a thin cylinder with a lit stripe and a round top. */
export function pipe(g: Pen, x: number, y0: number, y1: number, r: number, color: number): void {
  g.rect(x - r, y0, 2 * r, y1 - y0).fill(color);
  g.rect(x - r * 0.35, y0, r * 0.5, y1 - y0).fill(shade(color, 1.35));
  g.ellipse(x, y1, r, r * SIN_T).fill(shade(color, 1.2));
}

/** A flange: a short wide drum with bolt heads along its front. */
export function flange(g: Pen, cx: number, y: number, r: number, thick: number, color: number): void {
  drum(g, cx, y, y + thick, r, color, shade(color, 1.25));
  studs(g, cx, y + thick * 0.5, r, Math.max(5, Math.round(r * 24)), Math.min(thick * 0.22, r * 0.05), shade(color, 0.6));
}

/**
 * A heat shield: a metal rim ring (with bolt heads) over a convex dish of dark ablator, the side that meets the air, drawn as the true
 * silhouette of a shallow spherical cap seen from the tilted camera, with concentric ring lines and radial seams on its face.
 */
export function drawHeatShield(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ry = r * SIN_T;
  const rimH = Math.max(h * 0.3, ry * 2.2);
  const rimBottom = y + h - rimH;
  // The dish: its silhouette is, at each x, the lowest point of the cap's surface over that column.
  const bulge = Math.max(0.02, rimBottom - (y + ry));
  const surfaceLow = (x: number): number => {
    let low = Infinity;
    for (let f = Math.abs(x) / r; f <= 1.0001; f += 0.02) {
      const across = Math.sqrt(Math.max(0, 1 - (x / (f * r)) ** 2));
      low = Math.min(low, rimBottom - bulge * (1 - f * f) - f * r * across * SIN_T);
    }
    return Number.isFinite(low) ? low : rimBottom;
  };
  const left: number[] = [];
  const right: number[] = [];
  const samples = 24;
  for (let i = 0; i <= samples; i += 1) {
    const x = -r + (2 * r * i) / samples;
    left.push(cx + x, surfaceLow(x));
  }
  g.poly([...left, cx + r, rimBottom, cx - r, rimBottom]).fill(0x4b3a31);
  void right;
  // Seams: concentric rings and radial lines, each a true curve on the dish.
  const point = (f: number, theta: number): [number, number] => [cx + f * r * Math.sin(theta), rimBottom - bulge * (1 - f * f) - f * r * Math.cos(theta) * SIN_T];
  const line = (pts: [number, number][], width: number, color: number): void => {
    for (let i = 1; i < pts.length; i += 1) {
      const [x0, y0] = pts[i - 1]!;
      const [x1, y1] = pts[i]!;
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = (-(y1 - y0) / len) * (width / 2);
      const ny = ((x1 - x0) / len) * (width / 2);
      g.poly([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]).fill(color);
    }
  };
  for (const f of [0.35, 0.68]) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 20; i += 1) pts.push(point(f, -Math.PI / 2 + (Math.PI * i) / 20));
    line(pts, Math.max(0.008, d * 0.012), 0x2a1f1a);
  }
  for (let k = -3; k <= 3; k += 1) {
    const theta = (k * Math.PI) / 7;
    line([point(0.05, theta), point(0.35, theta), point(0.68, theta), point(1, theta)], Math.max(0.008, d * 0.01), 0x2a1f1a);
  }
  // Scorched patches: lighter tiles between the seams.
  for (let k = -3; k < 3; k += 1) {
    const t0 = ((k + 0.2) * Math.PI) / 7;
    const t1 = ((k + 0.8) * Math.PI) / 7;
    g.poly([...point(0.4, t0), ...point(0.64, t0), ...point(0.64, t1), ...point(0.4, t1)]).fill(0x6a5040);
  }
  // The metal rim over it.
  drum(g, cx, rimBottom, y + h - ry, r, 0xa7adb8, 0xcfd4dc);
  studs(g, cx, rimBottom + rimH * 0.4, r, 11, Math.min(rimH * 0.14, d * 0.02), 0x5d646f);
}

/** A reaction wheel: a steel housing with flanges, a flywheel (rim, spokes and hub) visible on its top, conduits and a control box. */
export function drawReactionWheel(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ry = r * SIN_T;
  const top = y + h - ry;
  const bottom = y + ry;
  // Conduits behind the housing's flanks.
  for (const side of [-1, 1]) pipe(g, cx + side * r * 0.82, bottom, top + h * 0.12, r * 0.06, 0x2f333a);
  drum(g, cx, bottom, top, r, 0x5d646f, 0x3a3f48);
  flange(g, cx, y, r * 1.02, h * 0.1, 0x8b909a);
  flange(g, cx, top - h * 0.16, r * 1.02, h * 0.1, 0x8b909a);
  // The flywheel on the top face: an outer ring, six spokes at their true angles, a hub.
  g.ellipse(cx, top, r * 0.78, r * 0.78 * SIN_T).fill(0x2a2e35);
  g.ellipse(cx, top, r * 0.7, r * 0.7 * SIN_T).fill(0x4d545f);
  for (let k = 0; k < 6; k += 1) {
    const a = (k * Math.PI) / 3 + 0.3;
    const x1 = cx + Math.cos(a) * r * 0.66;
    const y1 = top + Math.sin(a) * r * 0.66 * SIN_T;
    const nx = -Math.sin(a) * r * 0.035;
    const ny = Math.cos(a) * r * 0.035 * SIN_T;
    g.poly([cx + nx, top + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, cx - nx, top - ny]).fill(0xaeb4be);
  }
  g.ellipse(cx, top, r * 0.2, r * 0.2 * SIN_T).fill(0xd9a441);
  // A control box on the front with a status light.
  const boxW = r * 0.5;
  const boxH = h * 0.26;
  g.rect(cx - boxW / 2, y + h * 0.3, boxW, boxH).fill(0x2a2e35);
  g.rect(cx - boxW * 0.4, y + h * 0.3 + boxH * 0.55, boxW * 0.8, boxH * 0.25).fill(0x3a3f48);
  g.circle(cx - boxW * 0.28, y + h * 0.3 + boxH * 0.22, boxH * 0.1).fill(0x6fd38a);
  g.circle(cx, y + h * 0.3 + boxH * 0.22, boxH * 0.1).fill(0xe0b23a);
}

/** An RTG: a dark core drum with a hot band, six radial fins at their true angles (the far ones first), and a capped top. */
export function drawRtg(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d * 0.3;
  const ry = r * SIN_T;
  const bottom = y + ry + h * 0.06;
  const top = y + h - ry - h * 0.06;
  const finR1 = d / 2;
  const angles = [-Math.PI / 2 + 0.1, -Math.PI / 3, -Math.PI / 6 - 0.3, 0.3, Math.PI / 3, Math.PI / 2 - 0.1].sort((a, b) => Math.cos(a) - Math.cos(b));
  const draw = (back: boolean): void => {
    for (const theta of angles) {
      if ((Math.cos(theta) < 0) !== back) continue;
      fin(g, cx, bottom + h * 0.04, top - h * 0.04, r, finR1, theta, back ? 0x2a2e35 : 0x3a3f48);
    }
  };
  draw(true);
  g.rect(cx - r, bottom, 2 * r, top - bottom).fill(0x4d545f);
  g.poly(frontArc(cx, bottom, r)).fill(0x4d545f);
  band(g, cx, bottom + (top - bottom) * 0.5, r, (top - bottom) * 0.12, 0xd9662f);
  band(g, cx, bottom + (top - bottom) * 0.22, r, (top - bottom) * 0.05, 0x2a2e35);
  band(g, cx, bottom + (top - bottom) * 0.78, r, (top - bottom) * 0.05, 0x2a2e35);
  draw(false);
  ring(g, cx, top, r, 0x6a717d);
  g.ellipse(cx, top, r * 0.5, r * 0.5 * SIN_T).fill(0xaeb4be);
  // Mounting feet.
  g.rect(cx - r * 1.1, y, r * 2.2, h * 0.06).fill(0x59606b);
}

/** A fission reactor: a bolted base, a containment drum with a warning band and a trefoil, rod housings on top, and loop pipes with valves. */
export function drawReactor(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ry = r * SIN_T;
  const baseH = h * 0.14;
  const vesselR = r * 0.86;
  const vesselTop = y + h - ry * 0.86 - h * 0.14;
  // Loop pipes behind the vessel, up its flanks to the top.
  for (const side of [-1, 1]) {
    pipe(g, cx + side * r * 0.95, y + baseH, vesselTop + h * 0.1, r * 0.05, 0x2f333a);
    g.rect(cx + side * r * 0.95 - r * 0.07, y + h * 0.5, r * 0.14, h * 0.05).fill(0xd9662f);
    g.circle(cx + side * r * 0.95, y + h * 0.62, r * 0.08).fill(0x9aa1ab);
  }
  flange(g, cx, y, r, baseH, 0x59606b);
  drum(g, cx, y + baseH, vesselTop, vesselR, 0x8b909a, 0x6a717d);
  // The warning band: yellow and black stripes along its front.
  const bandY = y + baseH + (vesselTop - y - baseH) * 0.55;
  const bandH = (vesselTop - y - baseH) * 0.16;
  band(g, cx, bandY, vesselR, bandH, 0x1f2227);
  const stripes = 12;
  for (let k = 0; k < stripes; k += 2) {
    const t0 = -Math.PI / 2 + (Math.PI * k) / stripes;
    const t1 = -Math.PI / 2 + (Math.PI * (k + 1)) / stripes;
    const a0 = onSurface(cx, bandY + bandH / 2, vesselR, t0);
    const a1 = onSurface(cx, bandY + bandH / 2, vesselR, t1);
    const b0 = onSurface(cx, bandY - bandH / 2, vesselR, t0 + 0.12);
    const b1 = onSurface(cx, bandY - bandH / 2, vesselR, t1 + 0.12);
    g.poly([a0.x, a0.y, a1.x, a1.y, b1.x, b1.y, b0.x, b0.y]).fill(0xe0b23a);
  }
  // A trefoil on the front, above the band.
  const sym = onSurface(cx, y + baseH + (vesselTop - y - baseH) * 0.25, vesselR, 0);
  const sr = vesselR * 0.2;
  g.circle(sym.x, sym.y, sr).fill(0xe0b23a);
  for (let k = 0; k < 3; k += 1) {
    const a = (k * 2 * Math.PI) / 3 + Math.PI / 2;
    g.poly([sym.x, sym.y, sym.x + Math.cos(a - 0.5) * sr * 0.95, sym.y + Math.sin(a - 0.5) * sr * 0.95, sym.x + Math.cos(a + 0.5) * sr * 0.95, sym.y + Math.sin(a + 0.5) * sr * 0.95]).fill(0x1f2227);
  }
  g.circle(sym.x, sym.y, sr * 0.2).fill(0xe0b23a);
  // Control-rod housings on the top face, and a pressure gauge on the side.
  for (const dx of [-0.42, 0, 0.42]) {
    pipe(g, cx + dx * vesselR, vesselTop, y + h - ry * 0.4, vesselR * 0.09, 0x4d545f);
    ring(g, cx + dx * vesselR, y + h - ry * 0.4, vesselR * 0.12, 0xd9662f);
  }
  g.circle(cx + vesselR * 0.55, y + baseH + (vesselTop - y - baseH) * 0.28, vesselR * 0.09).fill(0xdfe3ea);
  g.circle(cx + vesselR * 0.55, y + baseH + (vesselTop - y - baseH) * 0.28, vesselR * 0.06).fill(0x2a2e35);
}

/** A battery pack: a cylindrical case with straps, a window showing a row of charged cells, status lights, and two terminals with a cable. */
export function drawBatteryPack(g: Pen, cx: number, y: number, h: number, d: number): void {
  const r = d / 2;
  const ry = r * SIN_T;
  const bottom = y + ry;
  const top = y + h - ry;
  drum(g, cx, bottom, top, r, 0x35503f, 0x24382c);
  band(g, cx, bottom + (top - bottom) * 0.12, r, (top - bottom) * 0.1, 0x1f2227);
  band(g, cx, bottom + (top - bottom) * 0.88, r, (top - bottom) * 0.1, 0x1f2227);
  // The window on the front: dark glass over five cells, each a bar whose fill shows its charge.
  const winW = r * 1.1;
  const winH = (top - bottom) * 0.5;
  const winY = bottom + (top - bottom) * 0.25 - r * SIN_T * 0.3;
  g.roundRect(cx - winW / 2, winY, winW, winH, winW * 0.05).fill(0x15191f);
  const cells = 5;
  const cw = (winW * 0.86) / cells;
  for (let i = 0; i < cells; i += 1) {
    const x0 = cx - winW * 0.43 + i * cw;
    g.rect(x0 + cw * 0.12, winY + winH * 0.1, cw * 0.76, winH * 0.8).fill(0x23422f);
    const level = [0.95, 0.8, 0.9, 0.65, 0.85][i]!;
    g.rect(x0 + cw * 0.12, winY + winH * 0.1, cw * 0.76, winH * 0.8 * level).fill(level > 0.7 ? 0x4caf6a : 0xe0b23a);
    g.rect(x0 + cw * 0.12, winY + winH * 0.1 + winH * 0.8 * level - winH * 0.04, cw * 0.76, winH * 0.04).fill(0xcfeedd);
  }
  // Two terminals on the top face with a cable between them.
  for (const [dx, color] of [[-0.45, 0xc04030], [0.45, 0x2a2e35]] as const) {
    pipe(g, cx + dx * r, top, top + h * 0.1, r * 0.07, 0xaeb4be);
    ring(g, cx + dx * r, top + h * 0.1, r * 0.1, color);
  }
  g.poly([cx - 0.45 * r, top + h * 0.02, cx, top + ry * 0.2, cx + 0.45 * r, top + h * 0.02, cx, top - ry * 0.35]).fill(0x1f2227);
  studs(g, cx, bottom + (top - bottom) * 0.12, r, 7, r * 0.03, 0xaeb4be);
}

/** A battery cell (small): a cylinder with a pale label band, ribs and a terminal cap. */
export function drawBatteryCell(g: Pen, cx: number, y: number, w: number, h: number): void {
  const r = w * 0.3;
  const ry = r * SIN_T;
  drum(g, cx, y + ry, y + h * 0.78, r, 0x2f6f4a, 0x3d8a5e);
  band(g, cx, y + h * 0.4, r, h * 0.22, 0xd8e4dc);
  band(g, cx, y + h * 0.16, r, h * 0.06, 0x1f2227);
  g.rect(cx - r * 0.35, y + h * 0.78, r * 0.7, h * 0.18).fill(0xaeb4be);
  ring(g, cx, y + h * 0.96, r * 0.35, 0xd9dde4);
}

/**
 * A parabolic dish: a bowl seen from above and in front, so its rim is an ellipse (`R` across, `R·sin(tilt)·k` tall), with the inside
 * dark and ribbed, the underside in light metal, a feed horn on a tripod of struts and a pedestal. `open` 0..1 folds it closed: the rim
 * narrows and the arm drops (used by the deployable dish).
 */
export function drawDish(g: Pen, cx: number, baseY: number, diameter: number, open = 1, outward = 1): void {
  const f = Math.min(1, Math.max(0, open));
  const R = (diameter / 2) * (0.3 + 0.7 * f);
  const lift = diameter * (0.12 + 0.34 * f);
  const rimY = baseY + lift + R * 0.5;
  const dx = outward * diameter * 0.08 * f;
  const rx = cx + dx;
  const tilt = 0.55;
  // The mast and pedestal.
  g.rect(cx - diameter * 0.05, baseY, diameter * 0.1, lift + R * 0.15).fill(0x6a717d);
  g.ellipse(cx, baseY + diameter * 0.03, diameter * 0.16, diameter * 0.16 * SIN_T).fill(0x59606b);
  // The underside of the bowl: from the rim's lower edge in to the hub.
  g.poly([rx - R, rimY, rx, rimY - R * tilt, rx + R, rimY, rx + R * 0.25, rimY - R * 0.62, rx - R * 0.25, rimY - R * 0.62]).fill(0xaeb4be);
  // The rim and the inside of the bowl.
  g.ellipse(rx, rimY, R, R * tilt).fill(0xe8eaee);
  g.ellipse(rx, rimY - R * tilt * 0.08, R * 0.9, R * tilt * 0.88).fill(0xcfd4da);
  g.ellipse(rx, rimY - R * tilt * 0.14, R * 0.55, R * tilt * 0.5).fill(0xaeb4be);
  // Ribs radiating from the hub across the inside.
  for (let k = 0; k < 8; k += 1) {
    const a = (k * Math.PI) / 4;
    const x1 = rx + Math.cos(a) * R * 0.88;
    const y1 = rimY - R * tilt * 0.08 + Math.sin(a) * R * tilt * 0.8;
    const nx = -Math.sin(a) * R * 0.012;
    const ny = Math.cos(a) * R * tilt * 0.012;
    g.poly([rx + nx, rimY + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, rx - nx, rimY - ny]).fill(0x8b909a);
  }
  // The feed horn on three struts from the rim.
  if (f > 0.4) {
    const hornY = rimY + R * 0.55 * f;
    const hornX = rx;
    for (const a of [Math.PI * 0.15, Math.PI * 0.85, Math.PI * 1.5]) {
      const sx = rx + Math.cos(a) * R * 0.95;
      const sy = rimY + Math.sin(a) * R * tilt * 0.9;
      g.poly([sx - R * 0.012, sy, sx + R * 0.012, sy, hornX + R * 0.012, hornY, hornX - R * 0.012, hornY]).fill(0x59606b);
    }
    g.circle(hornX, hornY, R * 0.09).fill(0xd9a441);
  }
}

/** A whip antenna: a foot, a coiled mast and a tip ball (small, so with simple but true ellipses). */
export function drawWhip(g: Pen, cx: number, y: number, w: number, h: number): void {
  const r = w * 0.5;
  drum(g, cx, y + r * SIN_T, y + h * 0.1, r, 0x6a717d, 0x8b909a);
  g.rect(cx - w * 0.08, y + h * 0.1, w * 0.16, h * 0.84).fill(0xcfd4da);
  for (let k = 1; k < 5; k += 1) band(g, cx, y + h * (0.1 + 0.17 * k), w * 0.12, h * 0.025, 0x8b909a);
  g.circle(cx, y + h * 0.96, w * 0.2).fill(0xe0b23a);
}

/** A long antenna: a telescoping mast of four narrowing sections, with a crossbar (a dipole) and a tip. */
export function drawLongAntenna(g: Pen, cx: number, y: number, w: number, h: number): void {
  const r = w * 0.5;
  drum(g, cx, y + r * SIN_T, y + h * 0.08, r, 0x6a717d, 0x8b909a);
  const sections = 4;
  for (let k = 0; k < sections; k += 1) {
    const sw = w * (0.2 - 0.04 * k);
    const y0 = y + h * (0.08 + (0.84 * k) / sections);
    g.rect(cx - sw / 2, y0, sw, (h * 0.84) / sections + 0.001).fill(k % 2 === 0 ? 0xcfd4da : 0xaeb4be);
    g.rect(cx - sw * 0.9, y0, sw * 1.8, h * 0.02).fill(0x59606b);
  }
  g.rect(cx - w * 1.4, y + h * 0.7, w * 2.8, h * 0.02).fill(0xcfd4da);
  g.circle(cx - w * 1.4, y + h * 0.71, w * 0.08).fill(0xe0b23a);
  g.circle(cx + w * 1.4, y + h * 0.71, w * 0.08).fill(0xe0b23a);
  g.circle(cx, y + h * 0.97, w * 0.16).fill(0xe0b23a);
}
