import { z } from 'zod';
import { BlueprintSchema } from '../data/blueprintSchema';
import type { DockedPartner } from '../world/state';
import { MAX_PLAN_STEPS } from '../world/burnPlan';

/**
 * The shape of a saved world. It mirrors `WorldState`, except that the warp
 * level is saved by its kind and factor (format 7) instead of its place in
 * the list of levels, which changes when levels are added. Format 8
 * (Milestone 7) added the target, the RCS input, the list of maneuver nodes
 * and the target and radial SAS modes; format 9 (Milestone 7b) the docked
 * partners and the control part; format 10 each dock's lead and each
 * vessel's switched-off engines. Keys are written in the order given
 * here, which is also the order the sim builds its objects in. A save that does
 * not match is refused rather than loaded half-understood. Numbers must be
 * finite: the world never holds NaN or Infinity.
 */

const finite = z.number();
const Vec2Schema = z.strictObject({ x: finite, y: finite });

const MotionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('physics'), r: Vec2Schema, v: Vec2Schema }),
  z.strictObject({ kind: z.literal('rails'), r0: Vec2Schema, v0: Vec2Schema, t0: finite }),
  z.strictObject({ kind: z.literal('landed'), longitudeRad: finite, tiltRad: finite.optional(), heightM: finite.optional(), r: Vec2Schema.optional(), v: Vec2Schema.optional() }),
]);

const ParachuteSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('stowed') }),
  z.strictObject({ status: z.literal('armed'), drogueAtS: finite.optional() }),
  z.strictObject({ status: z.literal('deployed'), deployedAtS: finite, drogueAtS: finite.optional() }),
  z.strictObject({ status: z.literal('destroyed') }),
]);

const NodeSchema = z.strictObject({
  timeS: finite,
  progradeMS: finite,
  radialMS: finite,
  remaining: Vec2Schema.nullable(),
  bodyId: z.string().min(1),
  spheresAhead: z.number().int().nonnegative(),
});

const axis = z.union([z.literal(-1), z.literal(0), z.literal(1)]);

/** A docked partner (format 9): the partner's own state without motion, propellant, controls, parachute or legs. */
// Typed by hand: the schema refers to itself (a partner may have partners of its own).
const DockedSchema = z.lazy(() =>
  z.strictObject({
    dockId: z.string().regex(/^d[1-9][0-9]*$/),
    hostPortId: z.string().min(1),
    portId: z.string().min(1),
    lead: z.string().min(1),
    partner: VesselSchema.omit({
      propellant: true,
      bodyId: true,
      motion: true,
      angleRad: true,
      angularRateRadS: true,
      throttle: true,
      steer: true,
      translate: true,
      legs: true,
      parachute: true,
    }),
  }),
) as unknown as z.ZodType<DockedPartner>;


/** The single burn programs (2026-12-05, format 22), each on its own and as a flight plan's step. */
const singleProgramSchemas = [
  z.strictObject({ kind: z.literal('node') }),
  z.strictObject({ kind: z.literal('apoapsis'), altitudeM: finite, escape: z.literal(true).optional() }),
  z.strictObject({ kind: z.literal('periapsis'), altitudeM: finite }),
  z.strictObject({ kind: z.literal('circularize') }),
  z.strictObject({ kind: z.literal('deltaV'), side: z.enum(['prograde', 'retrograde']), leftMS: finite }),
  z.strictObject({ kind: z.literal('flipBurn'), bodyId: z.string().min(1), cruiseMS: finite.positive().optional(), coasting: z.literal(true).optional(), accelMS2: finite.positive().optional(), interstellar: z.literal(true).optional(), staged: z.literal(true).optional() }),
] as const;
const singleProgramSchema = z.discriminatedUnion('kind', [...singleProgramSchemas]);

/** A flight plan's step (2026-12-17, format 33). */
const planUntilSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('time'), s: finite.positive() }),
  z.strictObject({ kind: z.literal('at'), s: finite }),
  z.strictObject({ kind: z.literal('deltaV'), ms: finite.nonnegative() }),
  z.strictObject({ kind: z.literal('halfway') }),
  z.strictObject({ kind: z.literal('share'), share: finite.positive().lt(1) }),
  z.strictObject({ kind: z.literal('within'), m: finite.positive() }),
  z.strictObject({ kind: z.literal('speedAbove'), ms: finite.nonnegative() }),
  z.strictObject({ kind: z.literal('speedBelow'), ms: finite.nonnegative() }),
  z.strictObject({ kind: z.literal('brakePoint') }),
]);
const planStepSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('burn'),
    aim: z.enum(['prograde', 'retrograde', 'radialOut', 'radialIn', 'toTarget', 'fromTarget', 'targetPrograde', 'targetRetrograde']),
    throttle: finite.positive().max(1),
    until: planUntilSchema,
  }),
  z.strictObject({ kind: z.literal('coast'), until: planUntilSchema }),
  z.strictObject({ kind: z.literal('brake'), throttle: finite.positive().max(1), stopM: finite.positive().optional() }),
  z.strictObject({ kind: z.literal('program'), program: singleProgramSchema }),
  // Format 34 (2026-12-17): a burn placed on the map like a maneuver node.
  z.strictObject({ kind: z.literal('node'), progradeMS: finite, radialMS: finite, throttle: finite.positive().max(1) }),
]);

export const VesselSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  blueprint: BlueprintSchema,
  propellant: z.record(z.string(), finite.nonnegative()),
  bodyId: z.string().min(1),
  motion: MotionSchema,
  angleRad: finite,
  angularRateRadS: finite,
  throttle: finite.min(0).max(1),
  steer: finite.min(-1).max(1),
  translate: z.strictObject({ along: axis, across: axis }),
  nextStage: z.number().int().nonnegative(),
  legs: z.strictObject({ deployed: z.boolean(), changedAtS: finite.nullable() }),
  launchedAtS: finite.nullable(),
  isDebris: z.boolean(),
  sasMode: z.enum(['off', 'hold', 'prograde', 'retrograde', 'maneuver', 'target', 'antiTarget', 'radialIn', 'radialOut']),
  sasHoldAngleRad: finite,
  velocityReference: z.enum(['orbit', 'surface']),
  parachute: ParachuteSchema,
  nodes: z.array(NodeSchema),
  records: z.array(z.string()),
  science: z.array(z.strictObject({ partId: z.string().min(1), key: z.string().min(1) })),
  fundedShare: finite.min(0).max(1),
  docked: z.array(DockedSchema),
  controlPartId: z.string().min(1).nullable(),
  disabledEngines: z.array(z.string().min(1)),
  /** Stored charge (J) (Milestone 9), as of the world's time; absent while the batteries are full. */
  chargeJ: finite.nonnegative().optional(),
  /** Lights on (Milestone UX, format 16); absent: off. */
  lightsOn: z.literal(true).optional(),
  rcsOff: z.literal(true).optional(),
  panels: z.record(z.string(), z.strictObject({ out: z.boolean(), atS: finite })).optional(),
  /** The burn program the flown vessel runs (2026-12-05, format 22); absent: none. A flight plan (2026-12-17, format 33). */
  burnProgram: z
    .discriminatedUnion('kind', [
      ...singleProgramSchemas,
      z.strictObject({
        kind: z.literal('plan'),
        targetId: z.string().min(1).optional(),
        steps: z.array(planStepSchema).min(1).max(MAX_PLAN_STEPS),
        index: z.number().int().nonnegative(),
        stepStartS: finite.optional(),
        stepBurnedMS: finite.nonnegative().optional(),
        stepStartDistanceM: finite.nonnegative().optional(),
        inner: singleProgramSchema.optional(),
        resting: z.literal(true).optional(),
      }),
    ])
    .optional(),
  /** Fusion engines lit or refused (Milestone F, format 21), by engine id; absent: all cold. */
  fusion: z
    .record(
      z.string(),
      z.discriminatedUnion('status', [
        z.strictObject({ status: z.literal('hot'), litAtS: finite, share: finite.min(0).max(1) }),
        z.strictObject({ status: z.literal('refused'), reason: z.enum(['fuel', 'charge']) }),
      ]),
    )
    .optional(),
  /** How hot its parts are and how much ablator is left (Milestone 10); absent while everything is cold. */
  heat: z
    .strictObject({ timeS: finite, tempsK: z.record(z.string(), finite.positive()), ablatorKg: z.record(z.string(), finite.nonnegative()) })
    .optional(),
  /** How far its own clock is behind home time, s (Milestone R, format 28); absent: 0. */
  clockLagS: finite.nonnegative().optional(),
  /** Rings, power plants and antimatter reactors switched on, by part id (Milestone A, format 29); absent: all off. */
  machines: z.record(z.string(), z.literal(true)).optional(),
  /** Laser light on its light sail (Milestone I, format 30); absent: none. */
  laserLit: z.literal(true).optional(),
  /** What dust between the stars has done to it (Milestone I, format 30); absent: nothing. */
  dust: z
    .strictObject({ usedKg: z.record(z.string(), finite.nonnegative()), doseJM2: z.record(z.string(), finite.nonnegative()), pathM: finite.nonnegative() })
    .optional(),
});

const RulesSchema = z.strictObject({
  preset: z.enum(['relaxed', 'standard', 'hardcore', 'custom']),
  fundsRewardMult: finite.positive(),
  scienceRewardMult: finite.positive(),
  partCostMult: finite.positive(),
  startFundsMult: finite.positive(),
  revertAllowed: z.boolean(),
  quickloadAllowed: z.boolean(),
  heatMultiplier: finite.min(0).max(2),
  structureFailure: z.boolean(),
  engineHeat: z.boolean(),
  scienceMode: z.boolean(),
  /** Sandbox cheats (Milestone UX, format 16): present only when on. */
  infinitePropellant: z.literal(true).optional(),
  noCrashDamage: z.literal(true).optional(),
  /** Reliability and RCS choices (2026-11-30, widens format 17): present only when on. */
  ignitionFailureChance: finite.min(0).max(0.5).optional(),
  engineShutdownPerHour: finite.min(0).max(20).optional(),
  rcsDisabled: z.literal(true).optional(),
  /** Fusion tanks full or empty at launch (Milestone F, format 21); absent: the mode's default. */
  fusionTanksFull: z.boolean().optional(),
});

const CareerSchema = z.strictObject({
  funds: finite.nonnegative(),
  science: finite.nonnegative(),
  researched: z.array(z.string()),
  milestones: z.array(z.string()),
  /** Science collected per subject (save format 18, Milestone KS). */
  scienceCollected: z.record(z.string(), finite.nonnegative()),
  launchpadLevel: z.number().int().nonnegative(),
});

export const WorldSchema = z
  .strictObject({
    timeS: finite.nonnegative(),
    vessels: z.array(VesselSchema),
    activeVesselId: z.string().nullable(),
    nextVesselNumber: z.number().int().positive(),
    warp: z.strictObject({ kind: z.enum(['physics', 'rails']), factor: finite.positive() }),
    warpTarget: z
      .strictObject({
        vesselId: z.string().min(1),
        kind: z.enum(['node', 'point', 'apoapsis', 'periapsis', 'soi', 'event']),
        timeS: finite,
      })
      .nullable(),
    // A target whose vessel has since gone is allowed: the sim drops it on the next tick.
    target: z.strictObject({ vesselId: z.string().min(1), kind: z.enum(['vessel', 'body']), id: z.string().min(1) }).nullable(),
    landedOn: z.array(z.string()),
    career: CareerSchema.nullable(),
    rules: RulesSchema,
    /** Flags planted on other worlds (Milestone UX, format 16); absent: none. */
    flags: z.array(z.strictObject({ bodyId: z.string().min(1), longitudeRad: finite, name: z.string(), timeS: finite })).optional(),
  })
  .superRefine((world, ctx) => {
    const ids = new Set<string>();
    world.vessels.forEach((vessel, index) => {
      if (ids.has(vessel.id)) {
        ctx.addIssue({ code: 'custom', path: ['vessels', index, 'id'], message: `duplicate vessel id "${vessel.id}"` });
      }
      ids.add(vessel.id);
    });
    if (world.activeVesselId !== null && !ids.has(world.activeVesselId)) {
      ctx.addIssue({ code: 'custom', path: ['activeVesselId'], message: `no vessel has the id "${world.activeVesselId}"` });
    }
  });
