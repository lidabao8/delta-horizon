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
  // Milestone 11d: the inner system.
  'halcyonOrbit',
  'pipVisit',
  'emberLanding',
  'vesperLanding',
  'rustLanding',
  'rustMoonLanding',
  // Milestone 9: uncrewed spacecraft.
  'firstSatellite',
  'firstRelay',
] as const;
export type MilestoneId = (typeof MILESTONE_IDS)[number];

const RewardSchema = z.strictObject({ funds: nonNegative, science: nonNegative });

/** A named arc of a body's surface, by body-fixed longitude in degrees (Milestone 8c): the 2D form of a biome. */
const RegionSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  fromDeg: z.number(),
  toDeg: z.number(),
  /**
   * How the biome is drawn (2026-12-13, drawing only; the sim never reads it): land recolours the ground, sea fills a basin of
   * water and ice a cap, each fading into its neighbours at the arc's ends, so what the player sees is the biome science reports.
   */
  look: z
    .strictObject({
      kind: z.enum(['land', 'sea', 'ice']),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a color like "#3fa9f5"'),
    })
    .optional(),
});

/** A multiplier for each situation where science can be done at a body (KSP's per-body values); a band left out has none. */
const SituationValuesSchema = z.strictObject({
  landed: positive.optional(),
  lowAir: positive.optional(),
  highAir: positive.optional(),
  lowSpace: positive.optional(),
  highSpace: positive.optional(),
});

const ScienceBodySchema = z.strictObject({
  /** The biomes. A body without them has one for the whole world. */
  regions: z.array(RegionSchema).optional(),
  /** Science multiplier per situation (Milestone KS): a subject's cap and value are the experiment's times this. */
  situations: SituationValuesSchema,
  /** Sponsorship (funds for a recovered capsule) is the band's value times this. */
  sponsorshipMultiplier: positive,
  /** Below this height the air is "low"; above it, up to the top of the atmosphere, "high". Bodies without air ignore it. */
  lowAirBelowM: positive.optional(),
  /** Below this height space is "low"; above it, "high". */
  lowSpaceBelowM: positive,
  /** 2026-12-19: only these experiments pay here (the space between the stars: its own two). Absent: every experiment. */
  experiments: z.array(z.string().min(1)).min(1).optional(),
});

/** The game's rules (Milestone 8a): chosen when a game is created and fixed after. Standard is today's game exactly. */
export const RULE_PRESET_IDS = ['relaxed', 'standard', 'hardcore'] as const;
export const RulesValuesSchema = z.strictObject({
  /** Multiplies milestone and sponsorship funds. Never refunds of parts. */
  fundsRewardMult: positive,
  /** Multiplies every science reward. */
  scienceRewardMult: positive,
  /** Multiplies the price of parts, for launching and for recovery alike. */
  partCostMult: positive,
  /** Multiplies the starting funds, once, when the career is created. */
  startFundsMult: positive,
  revertAllowed: z.boolean(),
  quickloadAllowed: z.boolean(),
  /** Scales the heat the air puts into a vessel (Milestone 10): 0 is no heating, 1 the standard game, up to 2. */
  heatMultiplier: z.number().min(0).max(2),
  /** Whether a part loaded past its limit breaks (joints and pressure). Heat damage is switched off by a heat multiplier of 0. */
  structureFailure: z.boolean(),
  /** Whether a burning engine heats its own part (Milestone 10). */
  engineHeat: z.boolean(),
});
export type RulesValues = z.infer<typeof RulesValuesSchema>;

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
   * A bonus on the parts' share for landing near the launch site (2026-12-01): `bonusFraction` of the parts' cost more
   * at the pad, falling to nothing at `withinM` along the ground. Part fraction plus bonus stays at most 1, so a
   * recovery never pays back more than was paid. Absent: no bonus.
   */
  recoveryNearPad: z.strictObject({ withinM: z.number().positive(), bonusFraction: fraction }).optional(),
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
  /** Science (Milestone KS, KSP-style): per-body situation multipliers and biomes. The experiments' own values are in parts.json. */
  science: z.strictObject({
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
  /** Science mode (Milestone 8f): the launchpad has no price, so each level opens with a milestone. */
  scienceModePad: z.array(z.strictObject({ milestone: z.enum(MILESTONE_IDS), level: z.number().int().positive() })),
  /** What each preset fills in (Milestone 8a). */
  rulePresets: z.strictObject(Object.fromEntries(RULE_PRESET_IDS.map((id) => [id, RulesValuesSchema])) as Record<(typeof RULE_PRESET_IDS)[number], typeof RulesValuesSchema>),
  /** Launchpad levels in order; the first is the one a career starts with (its cost is ignored). */
  launchpad: z
    .array(z.strictObject({ massLimitKg: positive, costFunds: nonNegative }))
    .min(1),
});

export type CareerData = z.infer<typeof CareerFileSchema>;

/** Milestone X: the era branches of the tech tree (the tree screen colors and labels them). */
export const TECH_BRANCHES = ['fusion-era', 'deep-space', 'antimatter', 'interstellar'] as const;
export type TechBranch = (typeof TECH_BRANCHES)[number];

const UnlocksSchema = z.strictObject({
  parts: z.array(z.string().min(1)).optional(),
  tankMaxDiameterM: positive.optional(),
  tankMaxLengthM: positive.optional(),
  /** The lowest thrust limit an engine may be set to. */
  minThrustLimit: fraction.optional(),
  sasModes: z.array(z.enum(['prograde', 'retrograde', 'maneuver', 'radialIn', 'radialOut', 'target', 'antiTarget'])).optional(),
  maneuverNodes: z.boolean().optional(),
  /** The heaviest vessel the launchpad takes once this is researched (2026-12-01: the launchpad is a research branch). */
  launchMassLimitKg: positive.optional(),
  /** The launchpad takes any weight. */
  unlimitedLaunchMass: z.literal(true).optional(),
  /** Milestone X (Stellar cartography): another star, or a world round one, may be the map target. Without it only the home system can. */
  starTargets: z.literal(true).optional(),
  /** Relativistic navigation (2026-12-19): the trip planner to other stars and the HUD's ship clock. Without it neither is offered. */
  relativisticNavigation: z.literal(true).optional(),
});

export const TechNodeSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  costScience: nonNegative,
  requires: z.array(z.string().min(1)),
  /** Milestones that must be reached before the node can be researched. */
  requiresMilestones: z.array(z.enum(MILESTONE_IDS)).optional(),
  /** At least one of these milestones must be reached too (Milestone 12t: a landing on any planet). */
  requiresAnyMilestone: z.array(z.enum(MILESTONE_IDS)).min(1).optional(),
  /** Milestone X: the era branch the node belongs to, for the tree screen's colors and labels. Absent: drawn as before. */
  branch: z.enum(TECH_BRANCHES).optional(),
  unlocks: UnlocksSchema,
});

export type TechNode = z.infer<typeof TechNodeSchema>;
export type Unlocks = z.infer<typeof UnlocksSchema>;

/** The tech tree: `data/tech.json`. The node with no requirements and zero cost is what a career starts with. */
/**
 * A node no longer offered (Milestone 12t merged three away): a career that researched it keeps what it unlocked, but it cannot be
 * researched any more and is not shown.
 */
export const RetiredNodeSchema = z.strictObject({ id: z.string().min(1), unlocks: UnlocksSchema });
export type RetiredNode = z.infer<typeof RetiredNodeSchema>;

export const TechFileSchema = z.strictObject({ nodes: z.array(TechNodeSchema).min(1), retired: z.array(RetiredNodeSchema).optional() });
