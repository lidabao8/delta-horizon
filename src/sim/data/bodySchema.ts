import { z } from 'zod';
import { soiRadius } from '../bodies/soi';

const positive = z.number().positive();

/** Which way something turns as seen on screen. Counter-clockwise is the positive angle direction. */
export const DirectionSchema = z.enum(['cw', 'ccw']);
export type Direction = z.infer<typeof DirectionSchema>;

/** +1 for counter-clockwise, −1 for clockwise: the sign the sim's angles use. */
export const directionSign = (direction: Direction): 1 | -1 => (direction === 'ccw' ? 1 : -1);

const AtmosphereSchema = z.strictObject({
  seaLevelDensityKgM3: positive,
  seaLevelPressurePa: positive,
  scaleHeightM: positive,
  /** The atmosphere ends abruptly here: density and pressure are zero at and above it. */
  topAltitudeM: positive,
  /**
   * Thin upper air (2026-12-04): from this height up to the top the air stays as thick as it is here instead of thinning on,
   * so a vessel skimming the top of the atmosphere slowly loses speed. Below it nothing changes. Absent: thins to the top.
   */
  thinAirFromM: positive.optional(),
  /**
   * 2026-12-13 (the user: "tune reentry so that you need a heat shield more for Vesper and higher-atmosphere planets"): how much
   * hotter this air makes re-entry than the common formula, a plain multiplier on the heat flux. Absent: 1.
   */
  heatFactor: positive.optional(),
  /** Air temperature (Milestone 10): sea-level value, how fast it falls with height, and the coldest it gets. It sets the speed of sound. */
  temperature: z
    .strictObject({
      seaLevelK: positive,
      lapseKPerM: z.number().nonnegative(),
      minK: positive,
    })
    .optional(),
});

const OrbitSchema = z.strictObject({
  semiMajorAxisM: positive,
  eccentricity: z.number().min(0).lt(1),
  argPeriapsisRad: z.number(),
  meanAnomalyAtEpochRad: z.number(),
  direction: DirectionSchema,
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a color like "#3fa9f5"');

/** How the body is drawn. The sim never reads this. */
const nonNegativeNumber = z.number().nonnegative();

const AppearanceSchema = z.strictObject({
  /** The surface layer. */
  groundColor: hexColor,
  /** Everything beneath it. */
  soilColor: hexColor,
  /** Air colour near the surface and near the top of the atmosphere. Only used with an atmosphere. */
  skyLowColor: hexColor.optional(),
  skyHighColor: hexColor.optional(),
  /**
   * Milestone LF, drawing only: what the surface looks like (grass and seas, bare rock, sand dunes, grey regolith with
   * craters, a hot scorched crust), whether clouds drift in its air, and their colour.
   */
  surface: z.enum(['grass', 'rock', 'sand', 'regolith', 'scorched']).optional(),
  clouds: hexColor.optional(),
  /** The colour of seas on a grass world. */
  seaColor: hexColor.optional(),
});

const LaunchSiteSchema = z.strictObject({
  name: z.string().min(1),
  /** Body-fixed longitude, counter-clockwise from the body's +x axis at time zero. */
  longitudeRad: z.number(),
});

export const BodySchema = z
  .strictObject({
    id: z.string().min(1),
    name: z.string().min(1),
    /** The id of the body this one orbits, or null for the root body. */
    parent: z.string().min(1).nullable(),
    radiusM: positive,
    gravParamM3S2: positive,
    rotationPeriodS: positive.optional(),
    rotationDirection: DirectionSchema.optional(),
    /** Rotates once per orbit, in the direction of the orbit. */
    tidallyLocked: z.literal(true).optional(),
    atmosphere: AtmosphereSchema.optional(),
    orbit: OrbitSchema.optional(),
    launchSite: LaunchSiteSchema.optional(),
    /** The player's home world (Milestone 11): where new games, the builder and the career start. At most one body has it; with none, the root is home. */
    home: z.literal(true).optional(),
    /** A star (Milestone 11): it has no surface to stand on; a vessel that reaches it is burned up. */
    star: z.literal(true).optional(),
    /**
     * Heat from the ground and sky on the side facing the star (Milestone 11d, Ember): `fluxWm2` on every part of a vessel at the
     * point facing the star, falling with the cosine of the angle from it and to nothing at `reachM` above the surface. Only a body
     * that orbits a star can have it.
     */
    surfaceHeat: z.strictObject({ fluxWm2: positive, reachM: positive }).optional(),
    /**
     * Milestone LF: real terrain. Smooth hills of up to `amplitudeM` metres above the radius, with features about
     * `wavelengthM` long (keep it at least 20 times the amplitude so slopes stay gentle), from a fixed `seed`. Flat within
     * a few kilometres of a launch site. Absent: a smooth sphere.
     */
    terrain: z.strictObject({ amplitudeM: positive, wavelengthM: positive, seed: z.number().int() }).optional(),
    /**
     * A gas giant (Milestone F): no surface at its radius (the 1-bar cloud tops). The air keeps thickening below it, and the
     * only "ground" is a floor `floorDepthM` below the radius that nothing survives. `harvest` is the fusion fuel its air
     * yields: `dipYield` kg per kg of air an atmospheric scoop takes in, and `passiveKgPerDay` per magnetic scoop at the cloud
     * tops (falling with the square of the distance, out to `passiveReachRadii` radii).
     */
    gasGiant: z
      .strictObject({
        floorDepthM: positive,
        harvest: z.strictObject({ fuel: z.enum(['deuterium', 'helium3']), dipYield: positive, passiveKgPerDay: nonNegativeNumber, passiveReachRadii: positive }),
      })
      .optional(),
    appearance: AppearanceSchema,
  })
  .superRefine((body, ctx) => {
    const hasSpin = body.rotationPeriodS !== undefined || body.rotationDirection !== undefined;
    if (body.tidallyLocked && hasSpin) {
      ctx.addIssue({
        code: 'custom',
        message: 'give either rotationPeriodS with rotationDirection, or tidallyLocked, not both',
      });
    } else if (!body.tidallyLocked) {
      if (body.rotationPeriodS === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['rotationPeriodS'],
          message: 'is missing (a body needs rotationPeriodS and rotationDirection, or tidallyLocked: true)',
        });
      }
      if (body.rotationDirection === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['rotationDirection'],
          message: 'is missing (expected "cw" or "ccw")',
        });
      }
    }
    if (body.parent === null && body.orbit) {
      ctx.addIssue({ code: 'custom', path: ['orbit'], message: 'the root body (parent: null) cannot have an orbit' });
    }
    if (body.parent !== null && !body.orbit) {
      ctx.addIssue({ code: 'custom', path: ['orbit'], message: 'is missing (a body with a parent needs an orbit)' });
    }
    if (body.tidallyLocked && !body.orbit) {
      ctx.addIssue({ code: 'custom', path: ['tidallyLocked'], message: 'only a body with an orbit can be tidally locked' });
    }
    if (body.orbit) {
      const periapsisM = body.orbit.semiMajorAxisM * (1 - body.orbit.eccentricity);
      if (periapsisM <= body.radiusM) {
        ctx.addIssue({ code: 'custom', path: ['orbit'], message: 'periapsis must be larger than the body itself' });
      }
    }
  });

export const BodiesFileSchema = z
  .strictObject({
    bodies: z.array(BodySchema).min(1),
  })
  .superRefine((file, ctx) => {
    const byId = new Map<string, z.infer<typeof BodySchema>>();
    file.bodies.forEach((body, index) => {
      if (byId.has(body.id)) {
        ctx.addIssue({ code: 'custom', path: ['bodies', index, 'id'], message: `duplicate body id "${body.id}"` });
      }
      byId.set(body.id, body);
    });

    const homes = file.bodies.filter((body) => body.home);
    if (homes.length > 1) {
      ctx.addIssue({ code: 'custom', path: ['bodies'], message: `at most one body can be home, found ${homes.length}` });
    }
    const home = homes[0];
    if (home && !home.launchSite) {
      ctx.addIssue({ code: 'custom', path: ['bodies'], message: `the home body "${home.id}" needs a launch site` });
    }

    const roots = file.bodies.filter((body) => body.parent === null);
    if (roots.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['bodies'],
        message: `exactly one body must be the root (parent: null), found ${roots.length}`,
      });
    }

    // Every sphere of influence must be worth having and must fit inside its parent's (Milestone 11).
    const sphereOf = (body: z.infer<typeof BodySchema>): number => {
      const parent = body.parent === null ? undefined : byId.get(body.parent);
      return parent && body.orbit ? soiRadius(body.orbit.semiMajorAxisM, body.gravParamM3S2, parent.gravParamM3S2) : Infinity;
    };
    file.bodies.forEach((body, index) => {
      if (body.parent === null || !body.orbit || !byId.has(body.parent)) return;
      const sphere = sphereOf(body);
      if (sphere < 1.5 * body.radiusM) {
        ctx.addIssue({ code: 'custom', path: ['bodies', index, 'orbit'], message: `the sphere of influence (${Math.round(sphere)} m) must be at least 1.5 times the body's radius` });
      }
      const parent = byId.get(body.parent)!;
      const parentSphere = sphereOf(parent);
      const farthestM = body.orbit.semiMajorAxisM * (1 + body.orbit.eccentricity) + sphere;
      if (Number.isFinite(parentSphere) && farthestM >= parentSphere) {
        ctx.addIssue({ code: 'custom', path: ['bodies', index, 'orbit'], message: `the orbit and sphere of influence reach ${Math.round(farthestM)} m, outside the parent's sphere of influence (${Math.round(parentSphere)} m)` });
      }
    });

    file.bodies.forEach((body, index) => {
      if (body.parent === null) return;
      if (!byId.has(body.parent)) {
        ctx.addIssue({
          code: 'custom',
          path: ['bodies', index, 'parent'],
          message: `unknown parent body "${body.parent}"`,
        });
        return;
      }
      // Walk up to the root; revisiting a body means the parents form a loop.
      const visited = new Set<string>([body.id]);
      let current = byId.get(body.parent);
      while (current && current.parent !== null) {
        if (visited.has(current.id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['bodies', index, 'parent'],
            message: `the parent chain of "${body.id}" loops back on itself`,
          });
          return;
        }
        visited.add(current.id);
        current = byId.get(current.parent);
      }
    });
  });

export type BodyDef = z.infer<typeof BodySchema>;
export type AtmosphereDef = z.infer<typeof AtmosphereSchema>;
export type OrbitDef = z.infer<typeof OrbitSchema>;
export type BodyAppearance = z.infer<typeof AppearanceSchema>;
