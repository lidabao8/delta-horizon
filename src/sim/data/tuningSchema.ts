import { z } from 'zod';

const nonNegative = z.number().nonnegative();
const positive = z.number().positive();

const ascending = (levels: readonly number[]): boolean =>
  levels.every((level, index) => index === 0 || level > levels[index - 1]!);

/** Gameplay constants. Starting values and their meaning are in docs/archive/milestone-1.md. */
export const TuningSchema = z
  .strictObject({
    /** Drag coefficient for air meeting a vessel side-on, applied to its side area. */
    sideDragCoefficient: positive,
    /** The old all-at-once touchdown's limits: since 2026-12-12 used only where `legs.ground` is absent, or on a star. */
    touchdown: z.strictObject({
      maxHorizontalSpeedMS: positive,
      maxTiltRad: positive,
    }),
    /** Vessels within this distance of the active vessel run in physics mode. */
    physicsRangeM: positive,
    /** Milestone LF: how far from the flown vessel a dropped stage falling through air stays simulated (absent: physicsRangeM). */
    debrisRangeM: positive.optional(),
    sasNaturalFrequencyRadS: positive,
    /** Climbing through this altitude switches prograde and retrograde to orbital velocity; descending through it, to surface velocity. */
    velocityReferenceSwitchAltitudeM: positive,
    /** Whole numbers of fixed steps per frame. The first must be 1 (normal speed). */
    physicsWarpLevels: z.array(z.number().int().positive()).min(1),
    railsWarpLevels: z.array(positive).min(1),
    /**
     * Milestone N: the deep warp levels (10⁷×, 10⁸×), rails levels offered only between the stars. They come after the rails
     * levels in the list, so every saved level keeps its meaning.
     */
    deepSpaceWarpLevels: z.array(positive),
    /** The rails level "warp to" and the scripted pilot use (Milestone 11c: the faster interplanetary level above it is chosen by hand). */
    warpToFactor: positive,
    /**
     * Physics warp above `enginesUpToFactor` (Milestone 4): engines may not
     * burn there, and above it warp drops to `dropToFactor` when the ground is
     * close (an impact within `dropWithinImpactS`, or the lowest point below
     * `dropBelowM` while descending) or the parachute is open.
     */
    fastWarp: z.strictObject({
      enginesUpToFactor: z.number().int().positive(),
      dropToFactor: z.number().int().positive(),
      dropWithinImpactS: positive,
      dropBelowM: positive,
    }),
    /**
     * Docking (Milestone 7b), starting values not yet tuned by hand: two open ports join when their faces are
     * within `captureDistanceM`, facing each other within `captureMaxAngleRad`, moving relative to each other at no
     * more than `captureMaxSpeedMS` and closing at least `captureMinClosingMS` (just above rounding: a pair stopped
     * against each other docks once pushed). Undocking pushes them apart at `undockSpeedMS` each way.
     */
    docking: z.strictObject({
      captureDistanceM: positive,
      captureMaxAngleRad: positive,
      captureMaxSpeedMS: positive,
      captureMinClosingMS: positive,
      /** A soft pull between two facing open ports closer than `attractDistanceM` (pulling the flown vessel at up to `attractAccelMS2`); both optional, none when absent. */
      attractDistanceM: positive.optional(),
      attractAccelMS2: positive.optional(),
      undockSpeedMS: positive,
    }),
    maxPredictedPatches: z.number().int().positive(),
    /** The Lumen transfer helper only offers a window from an orbit at most this eccentric (Milestone 4 step B6). */
    transferHelperMaxEccentricity: positive,
    /** The encounter search looks this many vessel orbits ahead. */
    encounterSearchOrbits: positive,
    warpStopBeforeBurnS: z.number().nonnegative(),
    /** Rails warp drops to normal speed this long before the active vessel would hit the ground. */
    warpStopBeforeImpactS: z.number().nonnegative(),
    /** How long before another vessel's event a "warp to" it stops, in the tracking station (Milestone 7). */
    warpStopBeforeEventS: z.number().nonnegative(),
    /** Drag multiplier by Mach number (Milestone 10): matching lists, Mach rising; linear between points, flat beyond the ends. Absent: no transonic rise. */
    transonicDrag: z
      .strictObject({ mach: z.array(z.number().nonnegative()).min(2), multiplier: z.array(positive).min(2) })
      .refine((curve) => curve.mach.length === curve.multiplier.length && curve.mach.every((m, i) => i === 0 || m > curve.mach[i - 1]!), 'Mach must rise and match the multipliers')
      .optional(),
    /** Heating from the air (Milestone 10): flux (W/m²) = fluxCoefficient × √ρ × v³ on the part leading into the air. */
    heat: z
      .strictObject({
        fluxCoefficient: positive,
        /** Heating also rises as (v / referenceSpeedMS)^extraSpeedExponent, on top of v³. */
        referenceSpeedMS: positive,
        extraSpeedExponent: z.number().nonnegative(),
        specificHeatJKgK: positive,
        /** What a part cools toward (K), and the time constant of the cooling, in closed form so a rails warp step can be any length. */
        equilibriumK: positive,
        coolingTimeS: positive,
        /**
         * 2026-12-17 (the user: heat left over from the climb must "cool much faster"): the time constant (s) of a part that nothing is
         * heating, so leftover heat goes in about a minute in space. A part being heated keeps `coolingTimeS`; between them the rate
         * blends smoothly by how fast the part is being heated (`partCoolingTimeS`). Absent: `coolingTimeS` for every part.
         */
        idleCoolingTimeS: positive.optional(),
        /** The most a part with no `maxTempK` of its own can take (K). */
        defaultMaxTempK: positive,
        /**
         * The air can heat a part no faster than this (2026-12-04): a bare part takes at least this long (s) to go from equilibrium to
         * its limit, and a shield at least this long to lose all its ablator, however fast the entry. Absent: no limit.
         */
        fastestBurnS: positive.optional(),
        /** Heat flux (W/m²) above which the air around the vessel glows as plasma and blacks out radio (Milestone 10). Absent: never. */
        blackoutFluxWm2: positive.optional(),
        /** Heat a burning engine puts into its own part, as a fraction of its jet power (thrust × exhaust speed / 2) (Milestone 10). Absent: none. */
        engineHeatFraction: positive.optional(),
        /** Heat a burning engine's exhaust puts into the parts it plays on, as a fraction of its jet power (2026-12-16); since 2026-12-17 shared by how much of the drawn flame each part stops and how hot it is there (`plumeHeatShares`). Absent: none. */
        plumeHeatFraction: positive.optional(),
        /**
         * 2026-12-17 (the user: a light part grazed by a flame must not get hot in seconds): the least time (s) exhaust takes to heat a part
         * from equilibrium to its limit, divided by the part's share of the plume (`plumeHeatShares`). The whole plume burns any part off in no
         * less than this; a graze taking 3% of it, no less than 33 times as long, whatever the part weighs. Absent: no limit.
         */
        plumeFastestBurnS: positive.optional(),
      })
      .optional(),
    /** Structure (Milestone 10): what a joint carries per square meter of its smaller face (N/m²), and the most dynamic pressure a part takes unless it says otherwise (Pa). */
    structure: z.strictObject({ jointNPerM2: positive, defaultMaxQPa: positive, defaultMaxAmbientPressurePa: positive.optional(), radialJointN: positive.optional(), previewSpeedMS: z.number().nonnegative().optional(), previewAltitudeM: z.number().nonnegative().optional() }).optional(),
    /** Power and radio (Milestone 9). Absent: no vessel has charge limits and every vessel is linked. */
    power: z
      .strictObject({
        /** The distance from the star at which `solar.wattsAtHome` applies (m): the home world's orbit. */
        solarReferenceDistanceM: positive,
        /** Charge it costs to send one experiment's result home (J). */
        transmitJ: nonNegative,
        /** How many points of its orbit a rails warp tick samples for sun and shadow. */
        sunSamples: z.number().int().min(1),
        /** The ground station's range (m): large, so the vessel's own antenna decides. */
        stationRangeM: positive,
      })
      .optional(),
    /** Milestone F: fusion fuels, burn warp, harvesting and boil-off. Absent: none of it (old tuning files). */
    fusion: z
      .strictObject({
        /** Each fusion fuel: its density (kg/m³) and the share that boils off a day at the home world's distance from the star. */
        fuels: z.strictObject({
          deuterium: z.strictObject({ densityKgM3: positive, boilOffPerDay: nonNegative }),
          helium3: z.strictObject({ densityKgM3: positive, boilOffPerDay: nonNegative }),
        }),
        /** Boil-off never falls below this share of its home-distance rate, however far from the star (internal heat). */
        boilOffSunFloor: z.number().min(0).max(1),
        /**
         * Milestone R (the user, 2026-12-14): the floor in the space between the stars (no star's light at all), used only while the
         * vessel's body is the Neighborhood. Absent: `boilOffSunFloor` there too, as before.
         */
        boilOffInterstellarFloor: z.number().min(0).max(1).optional(),
        burnWarp: z.strictObject({
          /** Steps per local orbital time scale √(r³/μ): the step is `stepOrbitFraction` × √(r³/μ) at most. */
          stepOrbitFraction: positive,
          /** The longest step anywhere (s). */
          maxStepS: positive,
          /**
           * The most speed the engines may add in one step (2026-12-04, for the fusion engines' high thrust): `maxStepDvMS` (m/s), or
           * `stepDvSpeedFraction` of the vessel's speed if that is more (a fast ship can take larger steps for the same accuracy).
           */
          maxStepDvMS: positive,
          stepDvSpeedFraction: positive,
          /** The longest step inside an atmosphere (s). */
          airStepS: positive,
          /** A step crosses at most this share of the distance to the nearest child body's sphere of influence. */
          soiApproachFraction: positive,
          /** The most steps one tick may take; beyond it the warp runs slower than asked. */
          maxStepsPerTick: z.number().int().positive(),
          /** The most steps one tick may take while a hard burn sets the step (`maxStepDvMS`): fewer, to keep a frame cheap. */
          maxThrustStepsPerTick: z.number().int().positive(),
          /** The fastest burn warp inside an atmosphere (×), and the dynamic pressure (Pa) above which it is refused there. */
          airMaxFactor: positive,
          airMaxQPa: positive,
          /** The fastest burn warp anywhere (×): the top rails level is held to it while thrusting. */
          maxFactor: positive,
          /** How far ahead the map's thrust path runs (s). */
          pathAheadS: positive,
        }),
      })
      .optional(),
    /**
     * Milestone R: relativity. Absent: none of it (every step Newtonian, as before). See `docs/milestone-r.md`.
     */
    /**
     * Milestone A: antimatter. Absent: none of it. A failed trap's blast reaches `blastRadiusPerCbrtKgM` × (kg held)^(1/3), at most
     * `blastMaxRadiusM`; an antimatter reactor makes `reactorJPerKg` per kg it uses and needs `reactorStartJ` of charge to start.
     */
    antimatter: z
      .strictObject({ blastRadiusPerCbrtKgM: positive, blastMaxRadiusM: positive, reactorJPerKg: positive, reactorStartJ: nonNegative })
      .optional(),
    /**
     * Milestone I: the interstellar medium and what flies through it (`docs/milestone-i.md`). Absent: none of it. Used only while a
     * vessel's parent body is the space between the stars. Densities in kg/m³; a ramjet fuses `ramjetFusionShare` of the gas's rest
     * mass, of which `ramjetPushShare` leaves in its exhaust; a magnetic sail brakes at most `magSailMaxBrakeG` g. Dust wears the
     * front above `dustMinSpeedFraction` of c; large hits come above `largeHitMinSpeedFraction`.
     */
    interstellar: z
      .strictObject({
        mediumDensityKgM3: positive,
        dustToGasRatio: positive,
        ramjetMinSpeedFraction: positive.max(0.5),
        ramjetFusionShare: positive.max(0.1),
        ramjetPushShare: positive.max(1),
        magSailMaxBrakeG: positive,
        dustMinSpeedFraction: positive.max(0.5),
        whippleJPerKg: positive,
        frontPartLimitJPerM2: positive,
        activeShieldPassShare: z.number().min(0).max(1),
        largeHitMinSpeedFraction: positive.max(0.9),
        largeHitSlotM: positive,
        largeHitPerM2PerLy: positive,
        largeHitAblatorKg: positive,
      })
      .optional(),
    relativity: z
      .strictObject({
        /** A step whose starting speed (relative to the parent body) is at least this share of c is relativistic. */
        thresholdFractionOfC: z.number().positive().max(0.5),
        /** Burn warp between the stars (no gravity): the fastest it may run (×), its longest step (s), the most of the vessel's mass
         *  a step may burn, and the most rapidity a step may add. Inside a star's sphere burn warp keeps `fusion.burnWarp`. */
        freeSpaceBurnMaxFactor: positive,
        freeSpaceMaxStepS: positive,
        freeSpaceMaxMassShare: z.number().positive().max(0.5),
        freeSpaceMaxRapidityStep: positive,
      })
      .optional(),
    parachuteOpeningTimeS: positive,
    /** An armed parachute opens by itself once the vessel is descending below this height above the ground (and slow enough). */
    parachuteOpenBelowM: positive,
    /**
     * The angular acceleration a vessel's control system gives, whatever its
     * size: torque / inertia, raised to the minimum for heavy stacks and capped
     * at the maximum for light ones. A vessel with no torque gets none.
     */
    turnAcceleration: z.strictObject({ minRadS2: positive, maxRadS2: positive }),
    /**
     * An open parachute's turning (2026-12-01): it pulls at the point it is attached, along the airflow, so the vessel swings
     * until the chute trails behind it, damped by the air. The stiffness is the real one (lever × drag ÷ inertia), capped at
     * `maxNaturalFrequencyRadS`² so the fixed step stays stable; `dampingRatio` sets how quickly the swing dies. Absent: none.
     */
    parachuteTorque: z.strictObject({ maxNaturalFrequencyRadS: positive.max(20), dampingRatio: positive.max(3) }).optional(),
    /**
     * Crashes break a vessel up part by part (2026-12-01, as in KSP): a touchdown too hard for the part that touches destroys that
     * part, which takes `absorbFraction` × its crash tolerance off the speed against the ground, and the rest is brought down onto
     * the ground to meet it with its next part. A touchdown faster than `wholeVesselSpeedMS` destroys everything at once; debris always
     * breaks whole. With `legs.ground` (2026-12-12) every part's corners meet the ground physically, and a part breaks only when its
     * corner hits faster than its own crash tolerance (a fresh hit by its whole speed against the ground, a sliding one by its speed
     * into the ground); tilt alone breaks nothing. Absent: any unsafe touchdown destroys the whole vessel, as before.
     */
    crashBreakup: z.strictObject({ wholeVesselSpeedMS: positive, absorbFraction: positive }).optional(),
    /** Landing legs: how long they take to swing out or in, the most tilt a touchdown on them survives, and the height below which a descent with them stowed is warned about. */
    legs: z.strictObject({
      deployTimeS: positive,
      maxTiltRad: positive,
      warnBelowM: positive,
      /**
       * Feet on the ground (2026-12-12, KSP-like landings), for legs with a shock strut: the friction between a foot and the ground,
       * when a vessel on its feet counts as at rest and stands (slower than `settleSpeedMS`, turning slower than `settleRateRadS`
       * against the ground, and its speed changing by less than `settleAccelFraction` of gravity in a step), and the fastest a leg's
       * spring may make the vessel bounce (rad/s; very light vessels are given a softer spring so the fixed step stays stable).
       * Since 2026-12-12 it applies to every part's corners too, not only feet (friction raised 0.3 → 0.4 then, the user: "when sliding
       * sideways on the ground have more friction"), raised again 0.4 → 0.8 on 2026-12-13 ("Still not enough friction between landing feet
       * and ground"), and a vessel counts as at rest only while points pushing on it from the ground
       * reach both sides of its center of mass. Absent: a touchdown on legs settles at once, as before.
       */
      ground: z
        .strictObject({
          frictionCoefficient: nonNegative,
          settleSpeedMS: positive,
          settleRateRadS: positive,
          settleAccelFraction: positive,
          maxNaturalFrequencyRadS: positive,
          /**
           * Landed is only a label (2026-12-13): it comes off once the vessel moves faster than this against the ground (m/s), or
           * turns faster than `leaveRateRadS`, or nothing touches the ground. Absent: 4 × the settle speed and rate.
           */
          leaveSpeedMS: positive.optional(),
          leaveRateRadS: positive.optional(),
        })
        .optional(),
    }),
    /** The engineer's panel warns when a stage's thrust turns the vessel with more than this fraction of the control torque. */
    thrustOffsetWarnFraction: positive,
    autosaveIntervalS: positive,
    camera: z.strictObject({
      /** Below this altitude the camera is fully aligned to local vertical. */
      alignToVerticalBelowM: z.number().nonnegative(),
      /** By this altitude the alignment has blended out completely. */
      alignBlendOutByM: positive,
    }),
  })
  .superRefine((tuning, ctx) => {
    if (tuning.physicsWarpLevels[0] !== 1) {
      ctx.addIssue({ code: 'custom', path: ['physicsWarpLevels'], message: 'must start at 1 (normal speed)' });
    }
    if (!ascending(tuning.physicsWarpLevels)) {
      ctx.addIssue({ code: 'custom', path: ['physicsWarpLevels'], message: 'must be in ascending order' });
    }
    if (!ascending(tuning.railsWarpLevels)) {
      ctx.addIssue({ code: 'custom', path: ['railsWarpLevels'], message: 'must be in ascending order' });
    }
    // Every rails level is faster than the top physics level, so the warp-up key never slows time
    // (restored in Milestone 7 step A1, when the 10x rails level went: user decision, 2026-11-15).
    const topPhysics = Math.max(...tuning.physicsWarpLevels);
    if (tuning.railsWarpLevels.some((level) => level <= topPhysics)) {
      ctx.addIssue({ code: 'custom', path: ['railsWarpLevels'], message: `must all be faster than the top physics level (${topPhysics})` });
    }
    if (!ascending(tuning.deepSpaceWarpLevels) || tuning.deepSpaceWarpLevels.some((level) => level <= Math.max(...tuning.railsWarpLevels))) {
      ctx.addIssue({ code: 'custom', path: ['deepSpaceWarpLevels'], message: 'must be in ascending order and faster than every rails level' });
    }
    if (!tuning.railsWarpLevels.includes(tuning.warpToFactor)) {
      ctx.addIssue({ code: 'custom', path: ['warpToFactor'], message: 'must be one of the rails warp levels' });
    }
    if (tuning.turnAcceleration.maxRadS2 < tuning.turnAcceleration.minRadS2) {
      ctx.addIssue({ code: 'custom', path: ['turnAcceleration', 'maxRadS2'], message: 'must not be below minRadS2' });
    }
    if (tuning.camera.alignBlendOutByM <= tuning.camera.alignToVerticalBelowM) {
      ctx.addIssue({
        code: 'custom',
        path: ['camera', 'alignBlendOutByM'],
        message: 'must be higher than alignToVerticalBelowM',
      });
    }
  });

export type Tuning = z.infer<typeof TuningSchema>;
