import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Vector2,
  type BufferGeometry,
} from 'three';
import { isSideways, type Assembly, type StackPart } from '../sim/vessel/assemble';
import { profile } from '../render/partLighting';
import { leaned, leanOf } from '../render/flightView/lean';
import { shroudsOf } from '../render/flightView/shrouds';
import { tankSkin } from '../render/tankSkins';
import { engineKind, type EngineKind } from '../sim/vessel/engineForm';

/**
 * 3D part models (3D look plan, milestone L0, 2026-12-20): every part as a lit Three.js model, built from the same shapes the 2D
 * part lighting uses (`profile` in `partLighting.ts`: each part a solid of revolution in frusta), so a 3D part has exactly the
 * outline of today's 2D part, only round. Drawing only: nothing in the sim reads this, and the sim's numbers are untouched.
 *
 * Frame: the vessel's drawing frame in metres, as in `vesselGraphic.ts` and `partLighting.ts`: x across (the sim's left is −x),
 * y up the core axis from the base of the core column, z toward the viewer. The game is flat, so every part's axis lies in the
 * x-y plane.
 *
 * Parts with no round body (legs, solar panels, antennas, struts, beams, radiators, RCS blocks) are simple blocks for now.
 */

export interface ModelOptions {
  /** Segments around each round part (default 48). */
  readonly segments?: number;
}

/** What the gallery's plume needs to know about an engine part (`userData.engine` on its group). */
export interface EngineInfo {
  readonly kind: EngineKind;
  readonly exitRadiusM: number;
  readonly diameterM: number;
}

/** The surface look of one part. */
export interface PartLook {
  readonly color: number;
  readonly metalness: number;
  readonly roughness: number;
}

const LOOK = {
  crewed: { color: 0xdfe3e8, metalness: 0.2, roughness: 0.5 },
  probe: { color: 0xc9ced5, metalness: 0.3, roughness: 0.45 },
  engine: { color: 0x3b4048, metalness: 0.8, roughness: 0.35 },
  decoupler: { color: 0x585d64, metalness: 0.5, roughness: 0.5 },
  shield: { color: 0x5a3b2a, metalness: 0.05, roughness: 0.9 },
  shell: { color: 0xe9e9ea, metalness: 0.15, roughness: 0.5 },
  solar: { color: 0x1f3a6b, metalness: 0.4, roughness: 0.25 },
  radiator: { color: 0xd9dadc, metalness: 0.3, roughness: 0.6 },
  frame: { color: 0x8a8f96, metalness: 0.6, roughness: 0.45 },
  other: { color: 0x9aa1ab, metalness: 0.4, roughness: 0.5 },
} as const satisfies Record<string, PartLook>;

/** Parts that are drawn flat in 2D: here they are blocks, not lathes (the same list as `partLighting.ts`). */
export const isFlatPart = (part: StackPart): boolean =>
  Boolean(part.def.leg || part.def.solar || part.def.antenna || part.def.strut || part.def.beam || part.def.radiator || part.def.rcs);

const isTank = (part: StackPart): boolean => Boolean(part.def.tank) || part.propellantCapacityKg > 0;

/** How a part's surface looks. A tank takes its body colour from its skin. */
export function partLook(part: StackPart): PartLook {
  const def = part.def;
  if (def.command) return def.command.uncrewed ? LOOK.probe : LOOK.crewed;
  if (def.engine) return LOOK.engine;
  if (def.heatShield) return LOOK.shield;
  if (def.decoupler) return LOOK.decoupler;
  if (def.solar) return LOOK.solar;
  if (def.radiator) return LOOK.radiator;
  if (def.strut || def.beam) return LOOK.frame;
  if (isTank(part)) return { color: tankSkin(part.skin).body, metalness: 0.15, roughness: 0.45 };
  if (def.fairing || def.shape === 'cone') return LOOK.shell;
  return LOOK.other;
}

const materials = new Map<string, MeshStandardMaterial>();
function material(look: PartLook): MeshStandardMaterial {
  const key = `${look.color}:${look.metalness}:${look.roughness}`;
  let m = materials.get(key);
  if (!m) {
    // Double-sided: an engine bell is an open shell, seen from inside as well.
    m = new MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, side: DoubleSide });
    materials.set(key, m);
  }
  return m;
}

/** The outline of a part as lathe points (radius, height from its base), closed at both ends on the axis. */
export function lathePoints(part: StackPart): Vector2[] {
  const h = part.heightM;
  const pieces = profile(part);
  const points: Vector2[] = [new Vector2(0, pieces[0]!.t0 * h)];
  for (const piece of pieces) {
    const a = new Vector2(Math.max(piece.r0, 0), piece.t0 * h);
    const b = new Vector2(Math.max(piece.r1, 0), piece.t1 * h);
    const last = points[points.length - 1]!;
    if (Math.abs(last.x - a.x) > 1e-6 || Math.abs(last.y - a.y) > 1e-6) points.push(a);
    points.push(b);
  }
  points.push(new Vector2(0, pieces[pieces.length - 1]!.t1 * h));
  return points;
}

/** Where a part sits in the drawing frame: its centre and its own axis (a unit vector in the x-y plane). */
export function partPlace(assembly: Assembly, part: StackPart): { readonly cx: number; readonly cy: number; readonly ax: number; readonly ay: number } {
  let ax = 0;
  let ay = 1;
  if (isSideways(part)) {
    ax = part.turns === 1 ? -1 : 1;
    ay = 0;
  } else if (part.reversed) ay = -1;
  let centre = { x: -part.acrossM, y: part.centreM };
  const lean = leanOf(assembly, part);
  if (lean) {
    centre = leaned(lean, centre);
    ax = -Math.sin(lean.angleRad);
    ay = Math.cos(lean.angleRad);
  }
  return { cx: centre.x, cy: centre.y, ax, ay };
}

/** Turns +y (a lathe's axis) onto the direction (ax, ay) by a turn about z. */
const turnFor = (ax: number, ay: number): number => Math.atan2(-ax, ay);

function addBands(group: Group, part: StackPart, segments: number): void {
  // Two thin bands near the ends of a plain round tank, in its skin's band colour.
  const pieces = profile(part);
  if (pieces.length !== 1 || Math.abs(pieces[0]!.r0 - pieces[0]!.r1) > 1e-6 || part.heightM < 0.3) return;
  const r = pieces[0]!.r0 * 1.008;
  const bandH = Math.min(0.06, part.heightM * 0.05);
  const look = { color: tankSkin(part.skin).band, metalness: 0.3, roughness: 0.5 };
  for (const y of [part.heightM * 0.06, part.heightM * 0.94]) {
    const band = new Mesh(new CylinderGeometry(r, r, bandH, segments, 1, true), material(look));
    band.position.y = y;
    band.castShadow = true;
    group.add(band);
  }
}

/** One part as a group whose origin is the part's base centre and whose +y is the part's axis (before placing). */
function roundPart(part: StackPart, segments: number): Group {
  const group = new Group();
  const mesh = new Mesh(new LatheGeometry(lathePoints(part), segments), material(partLook(part)));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // A round body: the gallery's heat glow wraps these.
  mesh.userData.round = true;
  group.add(mesh);
  if (isTank(part)) addBands(group, part, segments);
  return group;
}

function flatPart(part: StackPart): Group {
  const group = new Group();
  const look = partLook(part);
  let geometry: BufferGeometry;
  if (part.def.strut || part.def.beam) {
    const r = Math.max(part.diameterM / 2, 0.03);
    geometry = new CylinderGeometry(r, r, part.heightM, 12);
  } else {
    const depth = part.def.solar || part.def.radiator ? 0.04 : Math.min(part.diameterM, 0.25);
    geometry = new BoxGeometry(part.diameterM, part.heightM, depth);
  }
  const mesh = new Mesh(geometry, material(look));
  mesh.position.y = part.heightM / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

/** A strut placed end to end: a thin rod along its span, centred on the part's centre. */
function spanStrut(part: StackPart, span: { readonly x: number; readonly y: number }, cx: number, cy: number): Group {
  const group = new Group();
  const length = Math.hypot(span.x, span.y);
  const r = Math.max(part.diameterM / 2, 0.03);
  const mesh = new Mesh(new CylinderGeometry(r, r, Math.max(length, 0.01), 12), material(partLook(part)));
  mesh.castShadow = true;
  group.add(mesh);
  group.position.set(cx, cy, 0);
  // The span is in table metres with x right; the drawing frame's x is the same direction on screen.
  group.rotation.z = turnFor(span.x / (length || 1), span.y / (length || 1));
  return group;
}

/** The whole vessel as one group in its drawing frame. Each part's group carries `userData.instanceId`. */
export function buildAssemblyModel(assembly: Assembly, options: ModelOptions = {}): Group {
  const segments = options.segments ?? 48;
  const root = new Group();
  for (const part of assembly.allParts) {
    const { cx, cy, ax, ay } = partPlace(assembly, part);
    let group: Group;
    if (part.strutSpan) {
      group = spanStrut(part, part.strutSpan, cx, cy);
    } else {
      group = isFlatPart(part) ? flatPart(part) : roundPart(part, segments);
      // Placed about its centre, like the 2D drawing: the base is half a height back along the axis.
      group.position.set(cx - (ax * part.heightM) / 2, cy - (ay * part.heightM) / 2, 0);
      group.rotation.z = turnFor(ax, ay);
    }
    group.userData.instanceId = part.instanceId;
    group.userData.partId = part.def.id;
    if (part.def.engine && !part.strutSpan && !isFlatPart(part)) {
      // The nozzle's exit is the part's base (the group's origin); its exhaust runs down the group's −y.
      const engine: EngineInfo = { kind: engineKind(part.def), exitRadiusM: Math.max(profile(part)[0]!.r0, 0.05), diameterM: part.diameterM };
      group.userData.engine = engine;
    }
    if (part.def.light) group.userData.light = true;
    root.add(group);
  }
  // A decoupler's shroud: a round shell over the engine below it, as in the 2D drawing.
  for (const shroud of shroudsOf(assembly, false)) {
    const geometry = new CylinderGeometry(shroud.topDiameterM / 2, shroud.diameterM / 2, shroud.heightM, segments, 1, true);
    const mesh = new Mesh(geometry, material(LOOK.shell));
    mesh.position.set(shroud.cx, shroud.bottomY + shroud.heightM / 2, 0);
    mesh.castShadow = true;
    root.add(mesh);
  }
  return root;
}
