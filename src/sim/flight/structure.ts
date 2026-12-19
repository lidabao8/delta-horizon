import { thrustAt } from '../vessel/engine';
import type { Assembly, PropellantState, StackPart } from '../vessel/assemble';
import type { Tuning } from '../data/tuningSchema';
import { acrossSpanM, alongSpanM, partDirection } from '../vessel/assemble';
import { spanJoins, spanStrengthN } from '../vessel/surfaceMount';

type StructureTuning = NonNullable<Tuning['structure']>;

/** One joint of the core column and what it carries (Milestone 10). */
export interface JointLoad {
  /** The part above the joint and the part below it. */
  readonly upperId: string;
  readonly lowerId: string;
  /** The compression (or tension) the joint carries (N). */
  readonly loadN: number;
  /** The most it can carry (N): the strength per square meter times the smaller of the two faces. */
  readonly limitN: number;
}

const faceAreaM2 = (diameterM: number): number => (Math.PI / 4) * diameterM * diameterM;

/** What a joint between two parts can carry (N). */
export const jointLimitN = (upper: StackPart, lower: StackPart, tuning: StructureTuning): number =>
  tuning.jointNPerM2 * faceAreaM2(Math.min(upper.diameterM, lower.diameterM));

/** A burning engine's thrust along the nose (N), by the part it is in. */
export interface PartThrust {
  readonly partId: string;
  readonly thrustN: number;
}

/**
 * The load on each joint of the core column, top to bottom. The vessel as a whole accelerates by its thrust T and the
 * drag D along its axis (cosAttack is 1 nose-first, −1 tail-first): `a = (T − D·cos)/m`. Everything above a joint
 * (mass mA) is moved by that acceleration, pushed by the engines above the joint (TA) and slowed by drag when the nose
 * meets the air: `F = mA·a + D·cos − TA` there (without the drag term going tail-first, when the drag acts below).
 * Gravity pulls every part alike and loads no joint. Bending from drag at an angle is not counted.
 */
export function jointLoads(
  assembly: Assembly,
  propellant: PropellantState,
  thrusts: readonly PartThrust[],
  dragN: number,
  cosAttack: number,
  tuning: StructureTuning,
): JointLoad[] {
  const core = assembly.core;
  // An overlay (a fairing, an instrument) rides on its host: its mass loads the joints above and below it with the host's.
  const overlayKg = new Map<string, number>();
  for (const overlay of assembly.overlays ?? []) if (overlay.parentId !== null) overlayKg.set(overlay.parentId, (overlayKg.get(overlay.parentId) ?? 0) + overlay.dryMassKg);
  const massOf = (part: StackPart): number => part.dryMassKg + (propellant[part.instanceId] ?? 0) + (overlayKg.get(part.instanceId) ?? 0);
  let totalMassKg = 0;
  for (const part of assembly.allParts) totalMassKg += massOf(part);
  for (const overlay of assembly.overlays ?? []) if (overlay.parentId === null) totalMassKg += overlay.dryMassKg;
  let totalThrustN = 0;
  for (const thrust of thrusts) totalThrustN += thrust.thrustN;
  const axialAcceleration = (totalThrustN - dragN * cosAttack) / totalMassKg;
  const loads: JointLoad[] = [];
  let massAboveKg = 0;
  let thrustAboveN = 0;
  for (let index = 0; index + 1 < core.length; index += 1) {
    const upper = core[index]!;
    massAboveKg += massOf(upper);
    for (const thrust of thrusts) if (thrust.partId === upper.instanceId) thrustAboveN += thrust.thrustN;
    const dragOnUpperN = cosAttack >= 0 ? dragN * cosAttack : 0;
    const loadN = Math.abs(massAboveKg * axialAcceleration + dragOnUpperN - thrustAboveN);
    loads.push({ upperId: upper.instanceId, lowerId: core[index + 1]!.instanceId, loadN, limitN: jointLimitN(upper, core[index + 1]!, tuning) });
  }
  loads.push(...radialJointLoads(assembly, propellant, thrusts, axialAcceleration, tuning));
  return loads;
}

/** The joint carrying the most against its limit (load ÷ limit), or null for a vessel with no joints. */
export function worstJoint(loads: readonly JointLoad[]): { readonly joint: JointLoad; readonly ratio: number } | null {
  let worst: { joint: JointLoad; ratio: number } | null = null;
  for (const joint of loads) {
    const ratio = joint.loadN / joint.limitN;
    if (worst === null || ratio > worst.ratio) worst = { joint, ratio };
  }
  return worst;
}

/** Whether the dynamic pressure on the part leading into the air is over what a part can take (Pa). */
export const overPressure = (part: StackPart, dynamicPressurePa: number, tuning: StructureTuning): boolean =>
  dynamicPressurePa > (part.def.maxQPa ?? tuning.defaultMaxQPa);

/** The part the ambient air pressure crushes first (the one furthest over its limit), or null (Milestone 11d: Vesper's air). */
export function crushedPart(parts: readonly StackPart[], ambientPa: number, tuning: StructureTuning): StackPart | null {
  const limit = tuning.defaultMaxAmbientPressurePa;
  if (limit === undefined && parts.every((part) => part.def.maxAmbientPressurePa === undefined)) return null;
  let worst: { part: StackPart; ratio: number } | null = null;
  for (const part of parts) {
    const max = part.def.maxAmbientPressurePa ?? limit;
    if (max === undefined) continue;
    const ratio = ambientPa / max;
    if (ratio > 1 && (!worst || ratio > worst.ratio)) worst = { part, ratio };
  }
  return worst?.part ?? null;
}

/** The thrust of the burning engines along the nose, by the part each is in. */
export function partThrusts(
  burning: readonly { readonly engine: { readonly part: StackPart }; readonly output: number }[],
  pressurePa: number,
): PartThrust[] {
  return burning.map(({ engine, output }) => ({ partId: engine.part.instanceId, thrustN: partDirection(engine.part) * thrustAt(engine.part.def.engine!, pressurePa, output) }));
}

const TOUCH_M = 1e-3;

/** How far outside a part a strut's end may be and still hold it (m): an end set on a part's edge counts. */
const STRUT_REACH_M = 0.15;

interface StrutEnd {
  readonly across: number;
  readonly along: number;
}

/** A surface-mounted strut's two ends in vessel axes (its span is in table metres: x right, which is −across; y up, along). */
export function strutEnds(strut: StackPart): [StrutEnd, StrutEnd] {
  const span = strut.strutSpan ?? { x: 0, y: strut.heightM };
  return [
    { across: strut.acrossM + span.x / 2, along: strut.centreM - span.y / 2 },
    { across: strut.acrossM - span.x / 2, along: strut.centreM + span.y / 2 },
  ];
}

const pointTouches = (part: StackPart, end: StrutEnd): boolean =>
  end.along >= part.bottomM - STRUT_REACH_M &&
  end.along <= part.bottomM + alongSpanM(part) + STRUT_REACH_M &&
  Math.abs(end.across - part.acrossM) <= acrossSpanM(part) / 2 + STRUT_REACH_M;

const boxesTouch = (a: StackPart, b: StackPart): boolean => {
  const aLow = a.bottomM;
  const aHigh = a.bottomM + alongSpanM(a);
  const bLow = b.bottomM;
  const bHigh = b.bottomM + alongSpanM(b);
  const aLeft = a.acrossM - acrossSpanM(a) / 2;
  const aRight = a.acrossM + acrossSpanM(a) / 2;
  const bLeft = b.acrossM - acrossSpanM(b) / 2;
  const bRight = b.acrossM + acrossSpanM(b) / 2;
  return aLow <= bHigh + TOUCH_M && bLow <= aHigh + TOUCH_M && aLeft <= bRight + TOUCH_M && bLeft <= aRight + TOUCH_M;
};

/**
 * The load on each radial decoupler that holds a side column (Milestone 10): the column's thrust against its own inertia,
 * `|T − m·a|`, along the vessel's axis. Its limit is the tuning file's radial joint strength plus that of every strut touching
 * both the core and the column. Empty with no radial joint strength in the tuning file.
 */
export function radialJointLoads(
  assembly: Assembly,
  propellant: PropellantState,
  thrusts: readonly PartThrust[],
  axialAcceleration: number,
  tuning: StructureTuning,
): JointLoad[] {
  if (tuning.radialJointN === undefined) return [];
  const radial = assembly.sideParts.filter((part) => part.def.radialDecoupler);
  if (radial.length === 0) return [];
  const children = new Map<string, StackPart[]>();
  for (const part of assembly.allParts) {
    if (part.parentId === null) continue;
    children.set(part.parentId, [...(children.get(part.parentId) ?? []), part]);
  }
  const struts = assembly.allParts.filter((part) => part.def.strut);
  // Struts placed end to end (2026-11-30) are surface-mounted: they hold a column when one end is on the core and the other on it.
  // Structural beams placed the same way (2026-12-19) brace it by their own strength.
  const spans = (assembly.overlays ?? []).filter((part) => spanJoins(part.def) && part.strutSpan);
  const loads: JointLoad[] = [];
  for (const decoupler of radial) {
    const column: StackPart[] = [];
    const walk = [...(children.get(decoupler.instanceId) ?? [])];
    while (walk.length > 0) {
      const part = walk.pop()!;
      column.push(part);
      walk.push(...(children.get(part.instanceId) ?? []));
    }
    if (column.length === 0) continue;
    let massKg = 0;
    let thrustN = 0;
    const ids = new Set(column.map((part) => part.instanceId));
    for (const part of column) massKg += part.dryMassKg + (propellant[part.instanceId] ?? 0);
    for (const thrust of thrusts) if (ids.has(thrust.partId)) thrustN += thrust.thrustN;
    let limitN = tuning.radialJointN;
    for (const strut of struts) {
      if (assembly.core.some((part) => boxesTouch(strut, part)) && column.some((part) => boxesTouch(strut, part))) limitN += strut.def.strut!.strengthN;
    }
    for (const strut of spans) {
      const [a, b] = strutEnds(strut);
      const onCore = (end: StrutEnd) => assembly.core.some((part) => pointTouches(part, end));
      const onColumn = (end: StrutEnd) => column.some((part) => pointTouches(part, end));
      if ((onCore(a) && onColumn(b)) || (onCore(b) && onColumn(a))) limitN += spanStrengthN(strut.def);
    }
    loads.push({ upperId: decoupler.parentId ?? decoupler.instanceId, lowerId: decoupler.instanceId, loadN: Math.abs(thrustN - massKg * axialAcceleration), limitN });
  }
  return loads;
}
