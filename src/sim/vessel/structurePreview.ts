import { airAt, machMultiplier, speedOfSoundAt } from '../bodies/atmosphere';
import type { Body } from '../bodies/system';
import type { Tuning } from '../data/tuningSchema';
import { dragAreaAt, uniformDrag } from '../flight/forces';
import { jointLoads, partThrusts, worstJoint } from '../flight/structure';
import type { Assembly } from './assemble';
import { dragProfile } from './drag';
import { fireableEngines } from './feed';

/**
 * The builder's structural preview (Milestone 10), at a stated reference condition and not at "the expected max Q": every
 * engine at its set thrust limit at sea level, full tanks, and the drag of nose-first flight at the tuning file's reference
 * speed and height. Loads are the flight's own (`jointLoads`), so the preview and the flight agree.
 */
export interface StructurePreview {
  /** The hardest-loaded joint against its limit (1 is the point it breaks), and the parts either side of it. */
  readonly worstRatio: number;
  readonly worstJoint: string | null;
  /** The dynamic pressure at the reference condition (Pa). */
  readonly dynamicPressurePa: number;
}

const nameOf = (assembly: Assembly, id: string): string => assembly.allParts.find((part) => part.instanceId === id)?.def.name ?? id;

export function structurePreview(assembly: Assembly, body: Body, tuning: Tuning): StructurePreview | null {
  const structure = tuning.structure;
  if (!structure) return null;
  const propellant = Object.fromEntries(assembly.allParts.filter((part) => part.propellantCapacityKg > 0).map((part) => [part.instanceId, part.propellantCapacityKg]));
  // The first stage at lift-off: engines that can fire with nothing beyond them are the ones lit first (the lowest stage number).
  const firing = fireableEngines(assembly).map(({ part }) => part);
  const firstStage = firing.reduce((lowest, part) => Math.min(lowest, part.stage ?? Infinity), Infinity);
  const burning = firing.filter((part) => (part.stage ?? Infinity) === firstStage || firstStage === Infinity).map((part) => ({ engine: { part }, output: part.thrustLimit }));
  const seaLevelPa = body.atmosphere?.seaLevelPressurePa ?? 0;
  const speedMS = structure.previewSpeedMS ?? 0;
  const density = speedMS > 0 ? airAt(body, structure.previewAltitudeM ?? 0).densityKgM3 : 0;
  const q = 0.5 * density * speedMS * speedMS;
  const profile = dragProfile(assembly);
  let areaM2 = dragAreaAt({ ...uniformDrag(profile.noseFirstM2), sideM2: profile.sideAreaM2 }, 1);
  // The flight's transonic rise at that speed.
  const sound = tuning.transonicDrag && density > 0 ? speedOfSoundAt(body, structure.previewAltitudeM ?? 0) : null;
  if (tuning.transonicDrag && sound !== null) areaM2 *= machMultiplier(tuning.transonicDrag, speedMS / sound);
  const dragN = q * areaM2;
  const worst = worstJoint(jointLoads(assembly, propellant, partThrusts(burning, seaLevelPa), dragN, 1, structure));
  return { worstRatio: worst?.ratio ?? 0, worstJoint: worst ? `${nameOf(assembly, worst.joint.upperId)} / ${nameOf(assembly, worst.joint.lowerId)}` : null, dynamicPressurePa: q };
}

/** The preview as a line for the engineer's panel. */
export function structureNote(preview: StructurePreview | null, tuning: Tuning): string {
  if (!preview) return '';
  const speed = tuning.structure?.previewSpeedMS ?? 0;
  const height = (tuning.structure?.previewAltitudeM ?? 0) / 1000;
  const where = speed > 0 ? `full thrust at sea level, plus drag at ${speed} m/s at ${height} km` : 'full thrust at sea level';
  if (preview.worstJoint === null) return `Structure (${where}): no joints to load.`;
  const percent = Math.round(preview.worstRatio * 100);
  return `Structure (${where}): the joint ${preview.worstJoint} carries ${percent}% of its limit${preview.worstRatio > 1 ? ': it would break.' : '.'}`;
}
