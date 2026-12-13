import { shade } from './palette';
import { cloudDeckShapes } from './gasGiant';
import { ROCKY_SPIN_SHARE } from './planetSpin';
import { boxPolygon, clipToConvex, fillClipped, hash01, seedFromId, type ClipBox, type FillTarget } from './patternClip';
import { mixColor, pushLoop, pushSurface, type PlanetFrame, type PlanetLook } from './planetShape';

/**
 * The face of a rocky world (2026-12-12, the user: "planets have texture and shapes when zoomed out like gas giants … they
 * don't suddenly disappear when zooming in … avoid circles and ovals unless for craters"; later the same day: "use less
 * sharp straight lines or thin triangles"). Each world gets its own set of soft, irregular shapes fixed to the body (they
 * turn with it, like the terrain): large pebble-like plates with their corners worn off, gently bent veins that taper at
 * both ends, and by surface curved dune ridges (sand), glowing cracks (scorched), aquifers (grass) and craters (regolith;
 * the only round shapes). The shapes sit inside the crust, below the ground and dirt strips, and are drawn the same way at
 * every zoom: the whole set from far off, the part in view close up, so nothing is swapped or dropped as the view zooms in.
 * Drawing only.
 */

type Patch =
  | { readonly kind: 'poly'; readonly pts: readonly number[]; readonly color: number; readonly alpha: number }
  /** A bent, tapered streak: its whole outline (not convex) and the convex pieces it splits into where it must be cut. */
  | { readonly kind: 'ribbon'; readonly outline: readonly number[]; readonly parts: readonly (readonly number[])[]; readonly color: number; readonly alpha: number }
  | { readonly kind: 'crater'; readonly x: number; readonly y: number; readonly r: number; readonly rim: number; readonly floor: number };

const TWO_PI = 2 * Math.PI;
const cache = new Map<string, readonly Patch[]>();

/** Wears off every corner of a convex polygon: each corner becomes a short edge `cut` of the way along its two sides. */
export function chamfer(pts: readonly number[], cut: number): number[] {
  const n = pts.length / 2;
  const out: number[] = [];
  for (let j = 0; j < n; j += 1) {
    const px = pts[2 * ((j + n - 1) % n)]!;
    const py = pts[2 * ((j + n - 1) % n) + 1]!;
    const vx = pts[2 * j]!;
    const vy = pts[2 * j + 1]!;
    const nx = pts[2 * ((j + 1) % n)]!;
    const ny = pts[2 * ((j + 1) % n) + 1]!;
    out.push(vx + (px - vx) * cut, vy + (py - vy) * cut, vx + (nx - vx) * cut, vy + (ny - vy) * cut);
  }
  return out;
}

/**
 * A soft, irregular pebble around (cx, cy): `m` corners whose distance from the centre wanders smoothly between `lo` and 1
 * times `size` (two low waves and a little jitter, so it is lumpy, never an oval), kept convex, with every corner worn off.
 */
function softBlob(rand: () => number, cx: number, cy: number, size: number, m: number, lo: number): number[] {
  const turn = rand() * TWO_PI;
  const p2 = rand() * TWO_PI;
  const p3 = rand() * TWO_PI;
  const corners: [number, number][] = [];
  for (let j = 0; j < m; j += 1) {
    const a = turn + ((j + (rand() - 0.5) * 0.35) * TWO_PI) / m;
    const wave = 0.5 + 0.5 * (0.35 * Math.sin(2 * a + p2) + 0.45 * Math.sin(3 * a + p3) + 0.4 * (rand() - 0.5));
    const r = size * (1 - (1 - lo) * Math.min(1, Math.max(0, wave)));
    corners.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  // Corners in angle order with radii varying can dent inward: keep the hull so the shape stays convex.
  return chamfer(hullOf(corners), 0.3);
}

function hullOf(p: [number, number][]): number[] {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, q) <= 0) out.pop();
      out.push(q);
    }
    return out;
  };
  const lower = half(p);
  const upper = half([...p].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].flat();
}

/**
 * A gently bent streak from its centre, direction, length and width: it bows sideways by `bend` of its length, is widest in
 * the middle and narrows toward both ends, which are blunt and rounded off rather than pointed.
 */
function ribbon(cx: number, cy: number, dirRad: number, length: number, width: number, bend: number): { outline: number[]; parts: number[][] } {
  const steps = 6;
  const dx = Math.cos(dirRad);
  const dy = Math.sin(dirRad);
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const centre: [number, number, number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps - 0.5;
    const along = t * length;
    const off = bend * length * (t * t - 0.25);
    // The tangent of the bowed centre line, and the normal across it.
    let tx = dx - dy * bend * 2 * t;
    let ty = dy + dx * bend * 2 * t;
    const len = Math.hypot(tx, ty);
    tx /= len;
    ty /= len;
    const px = cx + dx * along - dy * off;
    const py = cy + dy * along + dx * off;
    const hw = (width / 2) * (0.32 + 0.68 * Math.pow(Math.sin(Math.PI * (t + 0.5)), 0.7));
    left.push([px - ty * hw, py + tx * hw]);
    right.push([px + ty * hw, py - tx * hw]);
    centre.push([px, py, tx, ty]);
  }
  // Rounded-off ends: one point just past each end, on the centre line.
  const [ex, ey, etx, ety] = centre[steps]!;
  const [sx, sy, stx, sty] = centre[0]!;
  const endHw = (width / 2) * 0.32;
  const endCap: [number, number] = [ex + etx * endHw * 0.9, ey + ety * endHw * 0.9];
  const startCap: [number, number] = [sx - stx * endHw * 0.9, sy - sty * endHw * 0.9];
  const outline: number[] = [...startCap, ...left.flat(), ...endCap, ...[...right].reverse().flat()];
  const parts: number[][] = [];
  for (let i = 0; i < steps; i += 1) parts.push([...left[i]!, ...left[i + 1]!, ...right[i + 1]!, ...right[i]!]);
  parts.push([...left[steps]!, ...endCap, ...right[steps]!]);
  parts.push([...right[0]!, ...startCap, ...left[0]!]);
  return { outline, parts };
}

/** A point in the disc at a random place, `min` to `max` from the centre. */
function placeIn(rand: () => number, min: number, max: number): [number, number] {
  const a = rand() * TWO_PI;
  const r = Math.sqrt(min * min + (max * max - min * min) * rand());
  return [r * Math.cos(a), r * Math.sin(a)];
}

/** The shapes on a rocky world's face, in body-fixed units of its radius (y up). The same for the same world every time. */
export function rockyPatches(look: PlanetLook): readonly Patch[] {
  const key = `${look.planetId ?? ''}|${look.groundColor}|${look.soilColor}|${look.surface ?? ''}|${look.seaColor ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let i = 0;
  const seed = seedFromId(look.planetId ?? key);
  const rand = () => hash01(seed + 7919 * (i += 1));
  const ground = look.groundColor;
  const soil = look.soilColor;
  const core = shade(mixColor(ground, soil, 0.45), 0.7);
  const out: Patch[] = [];
  const addRibbon = (shape: { outline: number[]; parts: number[][] }, color: number, alpha: number) => out.push({ kind: 'ribbon', ...shape, color, alpha });

  // Crust blocks: a ring of wedges round the rim, their inner edges bowed and every corner worn off, cut off just under the
  // dirt, so the crust right below the ground keeps its tones and seams however far the view zooms in on the surface.
  const crustTones = [shade(soil, 0.88), shade(soil, 1.1), mixColor(soil, core, 0.4), mixColor(soil, ground, 0.22)];
  const blocks = 14;
  for (let b = 0; b < blocks; b += 1) {
    if (rand() < 0.2) continue;
    const mid = ((b + 0.5) * TWO_PI) / blocks + (rand() - 0.5) * 0.1;
    const half = (Math.PI / blocks) * (0.7 + 0.25 * rand());
    const inner = 0.74 + 0.1 * rand();
    const lean = (rand() - 0.5) * half * 0.8;
    const dip = 0.05 + 0.05 * rand();
    const corners: [number, number][] = [];
    // The inner edge, bowed toward the centre in a few short steps.
    for (let s = 0; s <= 4; s += 1) {
      const f = s / 4;
      const a = mid - half + lean + 2 * half * f;
      const r = inner * (1 - dip * Math.sin(Math.PI * f));
      corners.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    for (const a of [mid + half, mid - half]) corners.push([1.08 * Math.cos(a), 1.08 * Math.sin(a)]);
    out.push({ kind: 'poly', pts: chamfer(hullOf(corners), 0.2), color: crustTones[b % crustTones.length]!, alpha: 0.6 });
  }
  // Small pebbles scattered through that crust.
  for (let s = 0; s < 26; s += 1) {
    const [cx, cy] = placeIn(rand, 0.86, 0.98);
    out.push({ kind: 'poly', pts: softBlob(rand, cx, cy, 0.018 + 0.03 * rand(), 6, 0.6), color: rand() < 0.5 ? shade(soil, 1.18) : shade(core, 0.95), alpha: 0.55 });
  }

  // Plates: large soft provinces of the crust, in tones between the soil, the ground and the deep interior.
  const plateTones = [shade(soil, 0.82), mixColor(soil, ground, 0.35), shade(core, 1.18), shade(mixColor(soil, core, 0.5), 0.9)];
  for (let p = 0; p < 7; p += 1) {
    const [cx, cy] = placeIn(rand, 0.1, 0.72);
    const pts = softBlob(rand, cx, cy, 0.17 + 0.2 * rand(), 8 + Math.floor(rand() * 3), 0.62);
    out.push({ kind: 'poly', pts, color: plateTones[p % plateTones.length]!, alpha: 0.55 + 0.25 * rand() });
  }

  const surface = look.surface;
  if (surface === 'grass') {
    // Greener lowlands, and bent aquifers in the sea's colour.
    for (let p = 0; p < 4; p += 1) {
      const [cx, cy] = placeIn(rand, 0.3, 0.8);
      out.push({ kind: 'poly', pts: softBlob(rand, cx, cy, 0.12 + 0.12 * rand(), 8, 0.6), color: mixColor(ground, soil, 0.3), alpha: 0.5 });
    }
    if (look.seaColor !== undefined) {
      for (let p = 0; p < 4; p += 1) {
        const [cx, cy] = placeIn(rand, 0.2, 0.7);
        addRibbon(ribbon(cx, cy, rand() * Math.PI, 0.16 + 0.18 * rand(), 0.03 + 0.02 * rand(), (rand() - 0.5) * 0.3), shade(look.seaColor, 0.8), 0.5);
      }
    }
  } else if (surface === 'sand') {
    // Dune fields: rows of curved ridges lying the same way, all bowed alike.
    for (let f = 0; f < 4; f += 1) {
      const [fx, fy] = placeIn(rand, 0.15, 0.68);
      const dir = rand() * Math.PI;
      const across = dir + Math.PI / 2;
      const bow = 0.12 + 0.1 * rand();
      const count = 4 + Math.floor(rand() * 3);
      for (let d = 0; d < count; d += 1) {
        const off = (d - (count - 1) / 2) * 0.05;
        addRibbon(ribbon(fx + Math.cos(across) * off, fy + Math.sin(across) * off, dir, 0.14 + 0.1 * rand(), 0.034, bow), shade(ground, 1.12), 0.45);
      }
    }
  } else if (surface === 'scorched') {
    // Glowing cracks over dark plates, each bent its own way.
    for (let c = 0; c < 8; c += 1) {
      const [cx, cy] = placeIn(rand, 0.1, 0.72);
      addRibbon(ribbon(cx, cy, rand() * Math.PI, 0.12 + 0.2 * rand(), 0.02 + 0.014 * rand(), (rand() - 0.5) * 0.4), 0xc8502a, 0.6);
    }
  } else if (surface === 'regolith') {
    // Dark maria, then craters: a lit rim with a darker floor set off toward the lit side.
    for (let p = 0; p < 3; p += 1) {
      const [cx, cy] = placeIn(rand, 0.15, 0.6);
      out.push({ kind: 'poly', pts: softBlob(rand, cx, cy, 0.18 + 0.12 * rand(), 9, 0.7), color: shade(soil, 0.75), alpha: 0.6 });
    }
    const count = 10 + Math.floor(rand() * 5);
    for (let c = 0; c < count; c += 1) {
      const r = 0.035 + 0.11 * rand() * rand();
      const [x, y] = placeIn(rand, 0, 0.86 - r);
      out.push({ kind: 'crater', x, y, r, rim: shade(ground, 1.12), floor: shade(soil, 0.85) });
    }
  }

  // Veins: soft bent streaks across the plates (more of them on bare rock), fainter than the plates.
  const veins = surface === 'rock' ? 15 : 9;
  for (let v = 0; v < veins; v += 1) {
    const [cx, cy] = placeIn(rand, 0.05, 0.7);
    addRibbon(ribbon(cx, cy, rand() * Math.PI, 0.12 + 0.2 * rand(), 0.02 + 0.016 * rand(), (rand() - 0.5) * 0.36), shade(mixColor(ground, soil, 0.4), 1.05), 0.42);
  }

  cache.set(key, out);
  return out;
}

/** Whether a convex polygon holds the world's centre. */
function holdsOrigin(unit: readonly number[]): boolean {
  let sign = 0;
  const n = unit.length / 2;
  for (let j = 0; j < n; j += 1) {
    const ax = unit[2 * j]!;
    const ay = unit[2 * j + 1]!;
    const bx = unit[2 * ((j + 1) % n)]!;
    const by = unit[2 * ((j + 1) % n) + 1]!;
    const c = ax * by - ay * bx;
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

/** A crater as a polygon in body-fixed units: enough corners to look round at its size on screen. */
function craterPoints(x: number, y: number, r: number, radiusPx: number): number[] {
  const steps = Math.max(12, Math.min(256, Math.ceil((TWO_PI * r * radiusPx) / 6)));
  const pts: number[] = [];
  for (let s = 0; s < steps; s += 1) {
    const a = (s * TWO_PI) / steps;
    pts.push(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  return pts;
}

export interface PatternArc {
  readonly fromRad: number;
  readonly toRad: number;
  readonly deepRadiusM: number;
  /** The view's box in the drawing's units, so a close-up keeps only what can be seen. */
  readonly box?: ClipBox | undefined;
}

/**
 * Draws a rocky world's face shapes, cut to the crust below `topDepthM` (the ground and dirt strips stay on top): the whole
 * world when `arc` is null, or only the piece between two world angles (the flight view close up). `pxPerM` sizes craters.
 */
export function drawRockyPattern(g: FillTarget, frame: PlanetFrame, look: PlanetLook, topDepthM: number, pxPerM: number, arc: PatternArc | null): void {
  const patches = rockyPatches(look);
  const scale = frame.radiusM * frame.k;
  const radiusPx = frame.radiusM * pxPerM;
  // The face turns with the world, plus its slight extra turn for the look (`planetSpin.ts`); the cuts below still follow
  // the terrain at the sim's angle, so the shapes stay under the ground and dirt.
  // Rocky worlds turn more slowly than the giants (`ROCKY_SPIN_SHARE`).
  const turn = frame.rotationRad + (frame.faceSpinRad ?? 0) * ROCKY_SPIN_SHARE;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  // Inside this (in radii), no hill or dent of the crust can reach: a shape wholly within it needs no cut against the outline.
  const safe = 1 - topDepthM / frame.radiusM - 0.03;
  const toDrawing = (unit: readonly number[]): number[] => {
    const out: number[] = [];
    for (let j = 0; j + 1 < unit.length; j += 2) {
      const x = unit[j]! * cos - unit[j + 1]! * sin;
      const y = unit[j]! * sin + unit[j + 1]! * cos;
      out.push(frame.cx + x * scale, frame.cy + (frame.flip ? -y : y) * scale);
    }
    return out;
  };
  const paint = (unit: readonly number[], style: number | { color: number; alpha: number }) => {
    let rMax = 0;
    let ax = 0;
    let ay = 0;
    for (let j = 0; j + 1 < unit.length; j += 2) {
      rMax = Math.max(rMax, Math.hypot(unit[j]!, unit[j + 1]!));
      ax += unit[j]!;
      ay += unit[j + 1]!;
    }
    const shape = toDrawing(unit);
    const centre = holdsOrigin(unit);
    // The world angles the shape spans (all round if it holds the centre).
    let a0 = 0;
    let a1 = TWO_PI;
    if (!centre) {
      const mid = Math.atan2(ay, ax);
      let lo = Infinity;
      let hi = -Infinity;
      for (let j = 0; j + 1 < unit.length; j += 2) {
        let d = Math.atan2(unit[j + 1]!, unit[j]!) - mid;
        d -= TWO_PI * Math.round(d / TWO_PI);
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
      a0 = mid + lo + turn;
      a1 = mid + hi + turn;
    }
    if (!arc) {
      if (rMax <= safe) {
        g.poly(shape).fill(style);
        return;
      }
      const subject: number[] = [];
      if (centre) pushLoop(subject, frame, topDepthM);
      else {
        subject.push(frame.cx, frame.cy);
        pushSurface(subject, frame, a0, a1, topDepthM);
      }
      fillClipped(g, subject, shape, style);
      return;
    }
    const lo = Math.min(arc.fromRad, arc.toRad);
    const hi = Math.max(arc.fromRad, arc.toRad);
    const r = arc.deepRadiusM * frame.k;
    for (let turn = -1; turn <= 1; turn += 1) {
      const from = centre ? lo : Math.max(lo, a0 + turn * TWO_PI);
      const to = centre ? hi : Math.min(hi, a1 + turn * TWO_PI);
      if (to <= from) {
        if (centre) break;
        continue;
      }
      if (frame.radiusM - topDepthM <= arc.deepRadiusM) return;
      const subject: number[] = [];
      pushSurface(subject, frame, from, to, topDepthM);
      for (const a of [to, from]) subject.push(frame.cx + r * Math.cos(a), frame.cy + (frame.flip ? -r : r) * Math.sin(a));
      fillClipped(g, subject, shape, style, arc.box);
      if (centre) break;
    }
  };
  // A bent streak wholly inside the crust needs no cut against the outline: drawn whole (only the view's box cuts it close
  // up). One that reaches the rim is cut piece by piece.
  const paintRibbon = (outline: readonly number[], parts: readonly (readonly number[])[], style: { color: number; alpha: number }) => {
    let rMax = 0;
    for (let j = 0; j + 1 < outline.length; j += 2) rMax = Math.max(rMax, Math.hypot(outline[j]!, outline[j + 1]!));
    if (rMax > safe) {
      for (const part of parts) paint(part, style);
      return;
    }
    const shape = toDrawing(outline);
    const cut = arc?.box ? clipToConvex(shape, boxPolygon(arc.box)) : shape;
    if (cut.length >= 6) g.poly(cut).fill(style);
  };
  for (const p of patches) {
    if (p.kind === 'poly') {
      paint(p.pts, { color: p.color, alpha: p.alpha });
    } else if (p.kind === 'ribbon') {
      paintRibbon(p.outline, p.parts, { color: p.color, alpha: p.alpha });
    } else {
      // A crater: its lit rim, then the floor nudged toward the far side so the rim shows as a bright crescent.
      paint(craterPoints(p.x, p.y, p.r, radiusPx), { color: p.rim, alpha: 0.7 });
      paint(craterPoints(p.x - p.r * 0.1, p.y - p.r * 0.1, p.r * 0.82, radiusPx), { color: p.floor, alpha: 0.8 });
    }
  }
  // A thick cloud deck over the face (Vesper): fixed across the face like a giant's bands, its ripples drifting as it turns.
  const deck = cloudDeckShapes(look.planetId, turn);
  if (deck) {
    // The shapes come in the band frame; `paint` turns them by `turn`, so turn them back first and tilt them.
    const c = Math.cos(deck.tiltRad - turn);
    const sn = Math.sin(deck.tiltRad - turn);
    for (const shape of deck.shapes) {
      const unit: number[] = [];
      for (let j = 0; j + 1 < shape.pts.length; j += 2) unit.push(shape.pts[j]! * c - shape.pts[j + 1]! * sn, shape.pts[j]! * sn + shape.pts[j + 1]! * c);
      paint(unit, { color: shape.color, alpha: shape.alpha });
    }
  }
}
