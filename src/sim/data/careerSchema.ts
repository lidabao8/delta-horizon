import { z } from 'zod';

const positive = z.number().positive();
const nonNegative = z.number().nonnegative();
const fraction = z.number().min(0).max(1);

/** The places a vessel can be, for science. Air bands only exist on bodies with an atmosphere. */
export const SITUATION_BANDS = ['landed', 'lowAir', 'highAir', 'lowSpace', 'highSpace'] as const;
export type SituationBand = (typeof SITUATION_BANDS)[number];

/** The world firsts that pay a reward. Their conditions are code (`src/sim/career/milestones.ts`). */
export const MILESTONE_IDS = [
  'reach10km',
  'reachSpace',
  'orbit',
  'returnFromSpace',
  'lumenFlyby',
  'lumenOrbit',
  'lumenLanding',
  'returnFromLumen',
  'firstDocking',
] as const;
export type MilestoneId = (typeof MILESTONE_IDS)[number];

const RewardSchema = z.strictObject({ funds: nonNegative, science: nonNegative });

const ScienceBodySchema = z.strictObject({
  /** Every situation at this body is worth its band's value times this. */
  multiplier: positive,
  /** Below this height the air is "low"; above it, up to the top of the atmosphere, "high". Bodies without air ignore it. */
  lowAirBelowM: positive.optional(),
  /** Below this height space is "low"; above it, "high". */
  lowSpaceBelowM: positive,
});

/** Career rules and numbers: `data/career.json`. */
export const CareerFileSchema = z.strictObject({
  startFunds: nonNegative,
  /** Funds per cubic metre of tank, for its structure. */
  tankCostPerM3: nonNegative,
  propellantCostPerKg: nonNegative,
  /** The share of a recovered vessel's part cost that comes back. */
  recoveryPartFraction: fraction,
  /** The share of the propellant left in a recovered vessel that comes back. */
  recoveryPropellantFraction: fraction,
  /**
   * Funds paid for every capsule brought home, by the best place it reached
   * (that band's value times the body's science multiplier). Unlike milestones
   * this is paid on every recovery, so a career can always earn its way back.
   */
  sponsorship: z.strictObject({
    landed: nonNegative,
    lowAir: nonNegative,
    highAir: nonNegative,
    lowSpace: nonNegative,
    highSpace: nonNegative,
  }),
  science: z.strictObject({
    /** The share of a situation's value credited when it is first recorded; the rest comes on recovery. */
    transmitFraction: fraction,
    bands: z.strictObject({
      landed: nonNegative,
      lowAir: nonNegative,
      highAir: nonNegative,
      lowSpace: nonNegative,
      highSpace: nonNegative,
    }),
    bodies: z.record(z.string(), ScienceBodySchema),
  }),
  /** The height that counts for the "reach 10 km" milestone. */
  milestoneAltitudeM: positive,
  /** An orbit milestone needs the low point at least this high (or above the atmosphere, if that is higher). */
  orbitMinPeriapsisM: positive,
  milestones: z.strictObject(Object.fromEntries(MILESTONE_IDS.map((id) => [id, RewardSchema])) as Record<MilestoneId, typeof RewardSchema>),
  /**
   * The least a career can launch with. When the funds are below it, a launch
   * is topped up to it, so a career can never be stuck with nothing to fly. It
   * starts at `base` and rises to the value of each milestone reached.
   */
  fundsFloor: z.strictObject({
    base: nonNegative,
    afterMilestones: z.strictObject(
      Object.fromEntries(MILESTONE_IDS.map((id) => [id, nonNegative.optional()])) as Record<MilestoneId, z.ZodOptional<z.ZodNumber>>,
    ),
  }),
  /** Launchpad levels in order; the first is the one a career starts with (its cost is ignored). */
  launchpad: z
    .array(z.strictObject({ massLimitKg: positive, costFunds: nonNegative }))
    .min(1),
});

export type CareerData = z.infer<typeof CareerFileSchema>;

const UnlocksSchema = z.strictObject({
  parts: z.array(z.string().min(1)).optional(),
  tankMaxDiameterM: positive.optional(),
  tankMaxLengthM: positive.optional(),
  /** The lowest thrust limit an engine may be set to. */
  minThrustLimit: fraction.optional(),
  sasModes: z.array(z.enum(['prograde', 'retrograde', 'maneuver', 'radialIn', 'radialOut', 'target', 'antiTarget'])).optional(),
  maneuverNodes: z.boolean().optional(),
});

export const TechNodeSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  costScience: nonNegative,
  requires: z.array(z.string().min(1)),
  /** Milestones that must be reached before the node can be researched. */
  requiresMilestones: z.array(z.enum(MILESTONE_IDS)).optional(),
  unlocks: UnlocksSchema,
});

export type TechNode = z.infer<typeof TechNodeSchema>;
export type Unlocks = z.infer<typeof UnlocksSchema>;

/** The tech tree: `data/tech.json`. The node with no requirements and zero cost is what a career starts with. */
export const TechFileSchema = z.strictObject({ nodes: z.array(TechNodeSchema).min(1) });
