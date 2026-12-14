import type { Body } from '../bodies/system';
import type { Tuning } from '../data/tuningSchema';
import { bodyRotationAt } from '../bodies/rotation';
import { landedPose, type LandedPose } from '../flight/contact';
import { footCompressionsM, shapeWithFeet, shapeWithoutFeet, vesselFeet, type Foot } from '../flight/suspension';
import type { Vec2 } from '../math/vec2';
import type { Assembly } from '../vessel/assemble';
import { contactShape, standingHeightM, type ContactShape, type MassProps } from '../vessel/massProps';

/**
 * The feet a vessel stands and lands on (2026-12-12): its deployed legs with shock struts, when the tuning has feet on the ground.
 * Empty otherwise (no legs, legs stowed or moving, rigid legs), and then it touches down and stands exactly as before.
 */
export const activeFeet = (assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>, legsAreOut: boolean, tuning: Tuning): Foot[] =>
  legsAreOut && tuning.legs.ground ? vesselFeet(assembly, props) : [];

/** The contact shape that meets the ground hard: the whole shape, less the legs whose feet are on struts. */
export const hardContactShape = (assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>, legsAreOut: boolean, feet: readonly Foot[]): ContactShape =>
  shapeWithoutFeet(contactShape(assembly, props, legsAreOut), feet);

/**
 * Where a vessel stands at body-fixed `longitudeRad`, tilted by `tiltRad` from local vertical: `landedPose`, and on legs with shock
 * struts sunk on them until they carry its weight (so a heavier vessel, or one on a stronger world, sits lower, and a tilted one
 * presses its lower legs in further). Every place a standing vessel is placed uses this, so they all agree.
 */
export function standingPose(body: Body, assembly: Assembly, props: MassProps, legsAreOut: boolean, longitudeRad: number, timeS: number, tuning: Tuning, tiltRad?: number): LandedPose {
  const shape = contactShape(assembly, props, legsAreOut);
  const heightM = standingHeightM(assembly, props, legsAreOut);
  const feet = activeFeet(assembly, props, legsAreOut, tuning);
  if (feet.length === 0 || !tuning.legs.ground) return landedPose(body, longitudeRad, heightM, timeS, shape, tiltRad);
  const hardShape = shapeWithoutFeet(shape, feet);
  return landedPose(body, longitudeRad, heightM, timeS, shapeWithFeet(hardShape, feet), tiltRad, {
    feet,
    hardShape,
    massKg: props.massKg,
    inertiaKgM2: props.inertiaKgM2,
    maxNaturalFrequencyRadS: tuning.legs.ground.maxNaturalFrequencyRadS,
  });
}

/**
 * Where a landed vessel is (2026-12-12): exactly where it came to rest when its landed motion holds the height it rested at
 * (`heightM`, its centre of mass above the ground under it), with its tilt; otherwise (old saves, vessels spawned on the ground) as
 * `standingPose` places it. Landing is then only a status: it neither moves nor turns the vessel.
 */
export function restingPose(body: Body, assembly: Assembly, props: MassProps, legsAreOut: boolean, longitudeRad: number, timeS: number, tuning: Tuning, tiltRad?: number, heightM?: number): LandedPose {
  if (heightM === undefined) return standingPose(body, assembly, props, legsAreOut, longitudeRad, timeS, tuning, tiltRad);
  return landedPose(body, longitudeRad, heightM, timeS, undefined, tiltRad);
}

/**
 * How far each leg's shock strut is pushed in by the ground (m), by part id, for a vessel at `r` and `angleRad` (2026-12-12): for
 * drawing its legs squashed. Undefined when none is pushed in.
 */
export function legCompressionsM(body: Body, assembly: Assembly, props: MassProps, legsAreOut: boolean, r: Vec2, angleRad: number, timeS: number, tuning: Tuning): Record<string, number> | undefined {
  const feet = activeFeet(assembly, props, legsAreOut, tuning);
  if (feet.length === 0) return undefined;
  const pushed = footCompressionsM(body, r, angleRad, feet, body.terrain !== null ? bodyRotationAt(body, timeS) : undefined);
  if (![...pushed.values()].some((m) => m > 0)) return undefined;
  return Object.fromEntries(pushed);
}
