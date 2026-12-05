import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { isSideways, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { profile } from '../partLighting';

/**
 * Parts that lean on a slanted wall (2026-12-01), drawing only. A part hung on the side of a part whose outline is not straight
 * (the capsule's cone, a nose cone, an adapter, a heat shield's dish) is placed by the sim against that part's bounding box; it is
 * drawn moved in until its inner face meets the wall where it hangs, and turned to the wall's slope, as in KSP and SFS. Legs (posed
 * on their own), parts lying on their side or turned end for end, and parts carrying others (a booster on a radial decoupler) do
 * not lean. The sim keeps its own place: the move is a few tenths of a metre at most.
 */
export interface Lean {
  /** The point the part turns about (its contact with the wall, in drawing metres) before the move. */
  readonly pivot: Vec2;
  /** The move across that brings it to the wall (m). */
  readonly shiftX: number;
  /** Counter-clockwise turn (rad). */
  readonly angleRad: number;
}

const cache = new WeakMap<Assembly, Map<string, Lean | null>>();
const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

/** The half width and slope (d half-width / d height) of a part's outline at height `yM` (drawing metres). */
function wallAt(host: StackPart, yM: number): { halfM: number; slope: number } {
  const t = Math.min(1, Math.max(0, (yM - host.bottomM) / host.heightM));
  const pieces = profile(host);
  const piece = pieces.find((candidate) => t >= candidate.t0 && t <= candidate.t1) ?? pieces[pieces.length - 1]!;
  const span = Math.max(1e-6, piece.t1 - piece.t0);
  const k = (t - piece.t0) / span;
  return { halfM: piece.r0 + (piece.r1 - piece.r0) * k, slope: (piece.r1 - piece.r0) / (span * host.heightM) };
}

/** How a part leans, or null when it is drawn where the sim has it. */
export function leanOf(assembly: Assembly, part: StackPart): Lean | null {
  let perAssembly = cache.get(assembly);
  if (!perAssembly) {
    perAssembly = new Map();
    cache.set(assembly, perAssembly);
  }
  if (perAssembly.has(part.instanceId)) return perAssembly.get(part.instanceId)!;
  const lean = work(assembly, part);
  perAssembly.set(part.instanceId, lean);
  return lean;
}

function work(assembly: Assembly, part: StackPart): Lean | null {
  if (part.def.leg || part.def.overlay || isSideways(part) || part.reversed || part.parentId === null) return null;
  // A sphere touches a wall at one point: leaning would only tilt its collar off the face it joins (2026-12-05).
  if (part.def.tank?.sphere || part.def.tank?.inflatable) return null;
  const host = assembly.allParts.find((candidate) => candidate.instanceId === part.parentId);
  if (!host || isSideways(host) || host.reversed) return null;
  // Nothing hangs from it (a radial decoupler carrying a booster stays put).
  if (assembly.allParts.some((candidate) => candidate.parentId === part.instanceId)) return null;
  const dx = drawnX(part) - drawnX(host);
  const side = Math.sign(dx);
  const halfWidth = part.diameterM / 2;
  // Beside the host: its inner face on the host's box.
  if (side === 0 || Math.abs(Math.abs(dx) - (host.diameterM / 2 + halfWidth)) > 0.05) return null;
  const centreY = Math.min(host.bottomM + host.heightM, Math.max(host.bottomM, part.centreM));
  const wall = wallAt(host, centreY);
  const gap = host.diameterM / 2 - wall.halfM;
  if (gap < 0.01 && Math.abs(wall.slope) < 0.01) return null;
  // Turned so its up runs along the wall: up (0, 1) turned by θ is (−sin θ, cos θ), which should be (side · slope, 1) normalised.
  const angleRad = -Math.atan(side * wall.slope);
  return { pivot: { x: drawnX(part) - side * halfWidth, y: part.centreM }, shiftX: -side * gap, angleRad };
}

/** A point of the part moved where it is drawn. */
export function leaned(lean: Lean, point: Vec2): Vec2 {
  const c = Math.cos(lean.angleRad);
  const s = Math.sin(lean.angleRad);
  const x = point.x - lean.pivot.x;
  const y = point.y - lean.pivot.y;
  return { x: lean.pivot.x + lean.shiftX + c * x - s * y, y: lean.pivot.y + s * x + c * y };
}

/**
 * A stand-in for a Graphics that draws every point leaned. It takes only what `smoothPen` passes on (polygons, rectangles, paths,
 * fills and strokes), so wrap it in `smoothPen` before drawing a part through it.
 */
export function leanGraphics(g: Graphics, lean: Lean): Graphics {
  const flat = (points: number[]): number[] => {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const p = leaned(lean, { x: points[i]!, y: points[i + 1]! });
      out.push(p.x, p.y);
    }
    return out;
  };
  const pen = {
    rect: (x: number, y: number, w: number, h: number) => (g.poly(flat([x, y, x + w, y, x + w, y + h, x, y + h])), pen),
    poly: (points: number[]) => (g.poly(flat(points)), pen),
    moveTo: (x: number, y: number) => (g.moveTo(...(Object.values(leaned(lean, { x, y })) as [number, number])), pen),
    lineTo: (x: number, y: number) => (g.lineTo(...(Object.values(leaned(lean, { x, y })) as [number, number])), pen),
    fill: (style: Parameters<Graphics['fill']>[0]) => (g.fill(style), pen),
    stroke: (style: Parameters<Graphics['stroke']>[0]) => (g.stroke(style), pen),
    circle: (x: number, y: number, r: number) => {
      const pts: number[] = [];
      for (let i = 0; i < 20; i += 1) pts.push(x + Math.cos((i / 20) * Math.PI * 2) * r, y + Math.sin((i / 20) * Math.PI * 2) * r);
      return (g.poly(flat(pts)), pen);
    },
  };
  return pen as unknown as Graphics;
}
