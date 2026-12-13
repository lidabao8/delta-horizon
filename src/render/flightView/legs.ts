import type { LegsState } from '../../sim/world/state';
import type { Assembly, StackPart } from '../../sim/vessel/assemble';
import { deployedLegs } from '../../sim/vessel/massProps';

/**
 * How far out the landing legs are drawn, 0 (folded) to 1 (fully out). They
 * swing evenly over the deploy time from the moment the key was pressed. The
 * sim counts them as out only at 1; this is for drawing.
 */
export function legsOutFraction(legs: LegsState, timeS: number, deployTimeS: number): number {
  if (legs.changedAtS === null) return legs.deployed ? 1 : 0;
  const progress = deployTimeS > 0 ? Math.min(1, Math.max(0, (timeS - legs.changedAtS) / deployTimeS)) : 1;
  return legs.deployed ? progress : 1 - progress;
}

/** A point in drawing metres: x across (the sim's left is −x), y up the axis from the core's base. */
export interface DrawPoint {
  readonly x: number;
  readonly y: number;
}

/** One leg as drawn: the hinge it swings about and the middle of the underside of its foot pad. */
export interface LegPose {
  readonly hinge: DrawPoint;
  readonly foot: DrawPoint;
  /** Which way is outward in the drawing: +1 or −1. */
  readonly outward: number;
  /** The foot pad's width (the leg's own width, m). */
  readonly padWidthM: number;
  /** Thickness of the strut (m). */
  readonly strutM: number;
  /**
   * Length of the strut's outer sleeve (m, 2026-12-13): the whole leg, hinge to the top of the foot pad, as it lies folded. It keeps
   * that length in every pose, and the rod slides out of it as the leg reaches out (the user: "Remodel landing legs so that the
   * sleeve dosent get longer when extended, and is the whole length of the legs when retracted").
   */
  readonly sleeveM: number;
}

/** Height of the hinge housing at the top of the mount (m). */
export const LEG_HOUSING_M = 0.3;
/** Thickness of the foot pad (m). */
export const LEG_PAD_M = 0.12;

/**
 * Where a leg is drawn at `outFraction`. Folded (0) it lies within its
 * mounted rectangle, the shape the builder and the sim's stowed contact use.
 * Fully out (1) the outer edge of its foot pad's underside is exactly where
 * the sim puts the foot (`deployedLegs`), so what is drawn touching the
 * ground is what the sim says touches it. In between, the strut turns about
 * the hinge and its length changes evenly: its rod slides out of a sleeve of
 * fixed length (`sleeveM`), so only the rod grows.
 */
export function legPose(
  assembly: Assembly,
  leg: StackPart,
  outFraction: number,
  /** For a leg turned end for end, drawn upside down: its pose in its own frame (the foot below it). */
  ownFrame = false,
  /** How far its shock strut is pushed in (m, 2026-12-12): fully out, the foot is drawn that much up the axis, where the sim has it. */
  compressionM = 0,
): LegPose {
  const deployed = deployedLegs(assembly).find((candidate) => candidate.id === leg.instanceId);
  const parent = leg.parentId === null ? undefined : assembly.allParts.find((part) => part.instanceId === leg.parentId);
  // Outward in the sim's across axis, and in the drawing (where across is negated).
  const outwardAcross = Math.sign(leg.acrossM - (parent?.acrossM ?? 0)) || 1;
  const outward = -outwardAcross;
  const half = leg.diameterM / 2;
  const topM = leg.bottomM + leg.heightM;
  const hinge = { x: -leg.acrossM, y: topM - LEG_HOUSING_M / 2 };
  // Folded: the foot pad sits at the bottom of the mount.
  const folded = { x: -leg.acrossM, y: leg.bottomM };
  // Out: the pad's outer edge at the sim's foot.
  const footM = deployed && ownFrame ? leg.centreM - leg.def.leg!.reachBelowM : deployed?.footM;
  const out = deployed ? { x: -(deployed.footAcrossM - outwardAcross * half), y: footM! + compressionM } : folded;
  const f = Math.min(1, Math.max(0, outFraction));
  const angle0 = Math.atan2(folded.y - hinge.y, folded.x - hinge.x);
  const angle1 = Math.atan2(out.y - hinge.y, out.x - hinge.x);
  const length0 = Math.hypot(folded.x - hinge.x, folded.y - hinge.y);
  const length1 = Math.hypot(out.x - hinge.x, out.y - hinge.y);
  const angle = angle0 + f * (angle1 - angle0);
  const length = length0 + f * (length1 - length0);
  const foot = f === 1 ? out : f === 0 ? folded : { x: hinge.x + length * Math.cos(angle), y: hinge.y + length * Math.sin(angle) };
  const sleeveM = Math.hypot(folded.x - hinge.x, folded.y + LEG_PAD_M - hinge.y);
  return { hinge, foot, outward, padWidthM: leg.diameterM, strutM: Math.min(0.14, leg.diameterM * 0.35), sleeveM };
}
