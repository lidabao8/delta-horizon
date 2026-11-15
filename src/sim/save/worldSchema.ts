import { z } from 'zod';
import { BlueprintSchema } from '../data/blueprintSchema';

/**
 * The shape of a saved world. It mirrors `WorldState`, except that the warp
 * level is saved by its kind and factor (format 7) instead of its place in
 * the list of levels, which changes when levels are added. A save that does
 * not match is refused rather than loaded half-understood. Numbers must be
 * finite: the world never holds NaN or Infinity.
 */

const finite = z.number();
const Vec2Schema = z.strictObject({ x: finite, y: finite });

const MotionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('physics'), r: Vec2Schema, v: Vec2Schema }),
  z.strictObject({ kind: z.literal('rails'), r0: Vec2Schema, v0: Vec2Schema, t0: finite }),
  z.strictObject({ kind: z.literal('landed'), longitudeRad: finite }),
]);

const ParachuteSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('stowed') }),
  z.strictObject({ status: z.literal('armed') }),
  z.strictObject({ status: z.literal('deployed'), deployedAtS: finite }),
  z.strictObject({ status: z.literal('destroyed') }),
]);

const NodeSchema = z.strictObject({
  timeS: finite,
  progradeMS: finite,
  radialMS: finite,
  remaining: Vec2Schema.nullable(),
});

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
  nextStage: z.number().int().nonnegative(),
  legs: z.strictObject({ deployed: z.boolean(), changedAtS: finite.nullable() }),
  launchedAtS: finite.nullable(),
  isDebris: z.boolean(),
  sasMode: z.enum(['off', 'hold', 'prograde', 'retrograde', 'maneuver']),
  sasHoldAngleRad: finite,
  velocityReference: z.enum(['orbit', 'surface']),
  parachute: ParachuteSchema,
  node: NodeSchema.nullable(),
  records: z.array(z.string()),
  fundedShare: finite.min(0).max(1),
});

const CareerSchema = z.strictObject({
  funds: finite.nonnegative(),
  science: finite.nonnegative(),
  researched: z.array(z.string()),
  milestones: z.array(z.string()),
  recorded: z.array(z.string()),
  returned: z.array(z.string()),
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
        kind: z.enum(['node', 'point', 'apoapsis', 'periapsis', 'soi']),
        timeS: finite,
      })
      .nullable(),
    landedOn: z.array(z.string()),
    career: CareerSchema.nullable(),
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
