import type { Vec2 } from '../math/vec2';
import { acrossSpanM, alongSpanM, type Assembly } from '../vessel/assemble';
import type { MassProps } from '../vessel/massProps';

/**
 * Contact between vessels (Milestone 7b step B3). Every part of a vessel is a
 * box in the vessel's axes (as tall as the part, as wide as its diameter;
 * legs as they are mounted), and two vessels touch where a box of one
 * overlaps a box of the other.
 */

/** A part's box in the vessel's axes, relative to the base of its core column. */
export interface PartBox {
  readonly partId: string;
  readonly alongMinM: number;
  readonly alongMaxM: number;
  readonly acrossMinM: number;
  readonly acrossMaxM: number;
}

const boxCache = new WeakMap<Assembly, readonly PartBox[]>();

/** Every part's box. Cached per assembly. */
export function partBoxes(assembly: Assembly): readonly PartBox[] {
  let boxes = boxCache.get(assembly);
  if (!boxes) {
    boxes = assembly.allParts.map((part) => ({
      partId: part.instanceId,
      alongMinM: part.bottomM,
      alongMaxM: part.bottomM + alongSpanM(part),
      acrossMinM: part.acrossM - acrossSpanM(part) / 2,
      acrossMaxM: part.acrossM + acrossSpanM(part) / 2,
    }));
    boxCache.set(assembly, boxes);
  }
  return boxes;
}

/** How far from its center of mass the farthest corner of any part reaches (m): nothing outside this circle can touch. */
export function reachM(assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>): number {
  let reach = 0;
  for (const box of partBoxes(assembly)) {
    for (const along of [box.alongMinM, box.alongMaxM]) {
      for (const across of [box.acrossMinM, box.acrossMaxM]) {
        reach = Math.max(reach, Math.hypot(along - props.comM, across - props.comAcrossM));
      }
    }
  }
  return reach;
}

/** A vessel placed in the world for contact: its center of mass, attitude and parts. */
export interface Placed {
  readonly r: Vec2;
  readonly angleRad: number;
  readonly assembly: Assembly;
  readonly comM: number;
  readonly comAcrossM: number;
}

/** A box's four corners in the world. */
function corners(placed: Placed, box: PartBox): Vec2[] {
  const c = Math.cos(placed.angleRad);
  const s = Math.sin(placed.angleRad);
  const at = (along: number, across: number): Vec2 => {
    const a = along - placed.comM;
    const b = across - placed.comAcrossM;
    // Along the nose (c, s); across to the left (−s, c).
    return { x: placed.r.x + a * c - b * s, y: placed.r.y + a * s + b * c };
  };
  return [at(box.alongMinM, box.acrossMinM), at(box.alongMaxM, box.acrossMinM), at(box.alongMaxM, box.acrossMaxM), at(box.alongMinM, box.acrossMaxM)];
}

/** One contact: the parts that touch, the normal from A to B, how deep they overlap, and where. */
export interface Contact {
  readonly partA: string;
  readonly partB: string;
  /** Unit normal pointing from A into B. */
  readonly normal: Vec2;
  readonly depthM: number;
  readonly point: Vec2;
}

const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;

/** Whether a point lies inside a convex quadrilateral (corners in order). */
function inside(point: Vec2, quad: readonly Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

/**
 * Where two boxes overlap, by the separating-axis test: the axis of least
 * overlap gives the normal and the depth; the point is the middle of the
 * corners of each box inside the other (the middle of the two centers if
 * none is, as when edges cross), so a square face-on hit acts at the face's
 * middle. Null when they do not overlap.
 */
function boxContact(a: readonly Vec2[], b: readonly Vec2[]): { normal: Vec2; depthM: number; point: Vec2 } | null {
  let best: { normal: Vec2; depthM: number } | null = null;
  for (const quad of [a, b]) {
    for (let i = 0; i < 2; i += 1) {
      const edge = { x: quad[i + 1]!.x - quad[i]!.x, y: quad[i + 1]!.y - quad[i]!.y };
      const length = Math.hypot(edge.x, edge.y);
      if (length === 0) continue;
      const axis = { x: -edge.y / length, y: edge.x / length };
      const project = (q: readonly Vec2[]) => q.map((p) => dot(p, axis));
      const pa = project(a);
      const pb = project(b);
      const overlap = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
      if (overlap <= 0) return null;
      if (!best || overlap < best.depthM) best = { normal: axis, depthM: overlap };
    }
  }
  if (!best) return null;
  const centre = (q: readonly Vec2[]) => ({ x: (q[0]!.x + q[2]!.x) / 2, y: (q[0]!.y + q[2]!.y) / 2 });
  const ca = centre(a);
  const cb = centre(b);
  // The normal points from A into B.
  const normal = dot({ x: cb.x - ca.x, y: cb.y - ca.y }, best.normal) < 0 ? { x: -best.normal.x, y: -best.normal.y } : best.normal;
  const within = [...a.filter((p) => inside(p, b)), ...b.filter((p) => inside(p, a))];
  const point =
    within.length > 0
      ? { x: within.reduce((sum, p) => sum + p.x, 0) / within.length, y: within.reduce((sum, p) => sum + p.y, 0) / within.length }
      : { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  return { normal, depthM: best.depthM, point };
}

/**
 * The deepest contact between two placed vessels, or null when no part of
 * one overlaps a part of the other. Vessels farther apart than their reaches
 * are skipped at once.
 */
export function vesselContact(a: Placed, b: Placed, reachA: number, reachB: number): Contact | null {
  if (Math.hypot(a.r.x - b.r.x, a.r.y - b.r.y) > reachA + reachB) return null;
  const boxesA = partBoxes(a.assembly).map((box) => ({ box, quad: corners(a, box) }));
  const boxesB = partBoxes(b.assembly).map((box) => ({ box, quad: corners(b, box) }));
  let deepest: Contact | null = null;
  for (const one of boxesA) {
    for (const other of boxesB) {
      const contact = boxContact(one.quad, other.quad);
      if (contact && (!deepest || contact.depthM > deepest.depthM)) {
        deepest = { partA: one.box.partId, partB: other.box.partId, ...contact };
      }
    }
  }
  return deepest;
}

/** What the collision pass needs of a vessel: where it is, how it moves, and its mass properties. */
interface Body2 {
  r: Vec2;
  v: Vec2;
  angleRad: number;
  rateRadS: number;
  massKg: number;
  inertiaKgM2: number;
  placed: Placed;
  reach: number;
}

/** Less overlap than this is left alone after an impulse (m): pieces touching at birth do not creep apart. */
const SLOP_M = 1e-3;

/** One collision found and answered in a step. */
export interface Collision {
  readonly a: number;
  readonly b: number;
  readonly contact: Contact;
  /** How fast the two parts met along the normal (m/s). */
  readonly closingSpeedMS: number;
}

/**
 * Answers every contact between the given bodies, one pair at a time in
 * order: only parts moving toward each other respond, with an impulse along
 * the normal that stops their closing (no bounce, no friction). The impulse
 * changes both velocities and turn rates, so linear and angular momentum are
 * kept. Then, when they still overlap by more than a millimeter, the two are
 * moved apart along the normal in inverse proportion to their masses (their
 * shared center of mass stays put), and the angular momentum that move would
 * add while they slide past each other is taken back from their spins.
 * Mutates `bodies`; returns what happened.
 */
export function resolveContacts(bodies: Body2[]): Collision[] {
  const found: Collision[] = [];
  for (let i = 0; i < bodies.length; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const a = bodies[i]!;
      const b = bodies[j]!;
      const contact = vesselContact(a.placed, b.placed, a.reach, b.reach);
      if (!contact) continue;
      const n = contact.normal;
      const ra = { x: contact.point.x - a.r.x, y: contact.point.y - a.r.y };
      const rb = { x: contact.point.x - b.r.x, y: contact.point.y - b.r.y };
      // Velocity of each body at the contact point: v + ω × r.
      const va = { x: a.v.x - a.rateRadS * ra.y, y: a.v.y + a.rateRadS * ra.x };
      const vb = { x: b.v.x - b.rateRadS * rb.y, y: b.v.y + b.rateRadS * rb.x };
      const vn = (vb.x - va.x) * n.x + (vb.y - va.y) * n.y;
      // Moving apart already (as pieces do at separation): nothing to answer.
      if (vn >= 0) continue;
      const crossA = ra.x * n.y - ra.y * n.x;
      const crossB = rb.x * n.y - rb.y * n.x;
      const impulse = -vn / (1 / a.massKg + 1 / b.massKg + (crossA * crossA) / a.inertiaKgM2 + (crossB * crossB) / b.inertiaKgM2);
      a.v = { x: a.v.x - (impulse * n.x) / a.massKg, y: a.v.y - (impulse * n.y) / a.massKg };
      b.v = { x: b.v.x + (impulse * n.x) / b.massKg, y: b.v.y + (impulse * n.y) / b.massKg };
      a.rateRadS -= (crossA * impulse) / a.inertiaKgM2;
      b.rateRadS += (crossB * impulse) / b.inertiaKgM2;
      if (contact.depthM > SLOP_M) {
        const total = a.massKg + b.massKg;
        const moveA = (contact.depthM * b.massKg) / total;
        const moveB = (contact.depthM * a.massKg) / total;
        a.r = { x: a.r.x - n.x * moveA, y: a.r.y - n.y * moveA };
        b.r = { x: b.r.x + n.x * moveB, y: b.r.y + n.y * moveB };
        // Moving them changes their angular momentum about any point by m·Δr × v when they slide past each other;
        // that much is taken back from their spins (shared by inertia), so angular momentum is kept here too.
        const shifted = a.massKg * (-n.x * moveA * a.v.y + n.y * moveA * a.v.x) + b.massKg * (n.x * moveB * b.v.y - n.y * moveB * b.v.x);
        const spin = shifted / (a.inertiaKgM2 + b.inertiaKgM2);
        a.rateRadS -= spin;
        b.rateRadS -= spin;
        a.placed = { ...a.placed, r: a.r };
        b.placed = { ...b.placed, r: b.r };
      }
      found.push({ a: i, b: j, contact, closingSpeedMS: -vn });
    }
  }
  return found;
}

export type { Body2 as ContactBody };
