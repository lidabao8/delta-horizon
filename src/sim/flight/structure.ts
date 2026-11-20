import { thrustAt } from '../vessel/engine';
import type { Assembly, PropellantState, StackPart } from '../vessel/assemble';
import type { Tuning } from '../data/tuningSchema';
import { partDirection } from '../vessel/assemble';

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
  const massOf = (part: StackPart): number => part.dryMassKg + (propellant[part.instanceId] ?? 0);
  let totalMassKg = 0;
  for (const part of assembly.allParts) totalMassKg += massOf(part);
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

/** The thrust of the burning engines along the nose, by the part each is in. */
export function partThrusts(
  burning: readonly { readonly engine: { readonly part: StackPart }; readonly output: number }[],
  pressurePa: number,
): PartThrust[] {
  return burning.map(({ engine, output }) => ({ partId: engine.part.instanceId, thrustN: partDirection(engine.part) * thrustAt(engine.part.def.engine!, pressurePa, output) }));
}
