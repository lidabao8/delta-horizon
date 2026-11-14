import { z } from 'zod';

const positive = z.number().positive();
const nonNegative = z.number().nonnegative();

const CommandSchema = z.strictObject({
  /** Built-in reaction-wheel torque (N·m). */
  torqueNm: positive,
});

const TankSchema = z
  .strictObject({
    minDiameterM: positive,
    maxDiameterM: positive,
    minLengthM: positive,
    maxLengthM: positive,
    propellantDensityKgM3: positive,
    /** Dry mass of the tank as a fraction of the propellant it holds. */
    dryMassFraction: nonNegative,
  })
  .superRefine((tank, ctx) => {
    if (tank.minDiameterM > tank.maxDiameterM) {
      ctx.addIssue({ code: 'custom', path: ['minDiameterM'], message: 'must not exceed maxDiameterM' });
    }
    if (tank.minLengthM > tank.maxLengthM) {
      ctx.addIssue({ code: 'custom', path: ['minLengthM'], message: 'must not exceed maxLengthM' });
    }
  });

const EngineSchema = z
  .strictObject({
    thrustVacN: positive,
    ispVacS: positive,
    ispSlS: positive,
  })
  .superRefine((engine, ctx) => {
    if (engine.ispSlS > engine.ispVacS) {
      ctx.addIssue({ code: 'custom', path: ['ispSlS'], message: 'must not exceed ispVacS' });
    }
  });

/**
 * How blunt each end of the part is: the drag coefficient of its top face
 * when it leads into the airflow, and of its bottom face when that leads.
 * About 0.25 for a cone, 0.6 for a rounded shoulder, 1 for a flat face.
 */
const DragSchema = z.strictObject({
  topCd: positive,
  bottomCd: positive,
});

const DecouplerSchema = z.strictObject({
  /** Impulse shared between the two halves at separation (N·s). */
  ejectImpulseNs: nonNegative,
});

const ParachuteSchema = z.strictObject({
  /** Drag coefficient times area when fully open (m²). */
  deployedDragAreaM2: positive,
  maxSafeDeploySpeedMS: positive,
});

/**
 * A part is a common header plus optional capability blocks. For a tank,
 * `diameterM` and `heightM` are the size it has when first placed; its real
 * size comes from the blueprint, within the tank block's ranges.
 */
export const PartSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  dryMassKg: nonNegative,
  diameterM: positive,
  heightM: positive,
  crashToleranceMS: positive,
  /** What the part costs in a career. A tank's propellant and structure are priced separately (data/career.json). */
  costFunds: nonNegative,
  drag: DragSchema,
  command: CommandSchema.optional(),
  tank: TankSchema.optional(),
  engine: EngineSchema.optional(),
  decoupler: DecouplerSchema.optional(),
  parachute: ParachuteSchema.optional(),
});

export const PartsFileSchema = z
  .strictObject({
    parts: z.array(PartSchema).min(1),
  })
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    file.parts.forEach((part, index) => {
      if (seen.has(part.id)) {
        ctx.addIssue({ code: 'custom', path: ['parts', index, 'id'], message: `duplicate part id "${part.id}"` });
      }
      seen.add(part.id);
      if (part.tank) {
        const { minDiameterM, maxDiameterM, minLengthM, maxLengthM } = part.tank;
        if (part.diameterM < minDiameterM || part.diameterM > maxDiameterM) {
          ctx.addIssue({
            code: 'custom',
            path: ['parts', index, 'diameterM'],
            message: `default diameter must be within the tank's range (${minDiameterM}–${maxDiameterM} m)`,
          });
        }
        if (part.heightM < minLengthM || part.heightM > maxLengthM) {
          ctx.addIssue({
            code: 'custom',
            path: ['parts', index, 'heightM'],
            message: `default length must be within the tank's range (${minLengthM}–${maxLengthM} m)`,
          });
        }
      }
    });
  });

export type PartDef = z.infer<typeof PartSchema>;
export type TankDef = z.infer<typeof TankSchema>;
export type EngineDef = z.infer<typeof EngineSchema>;
