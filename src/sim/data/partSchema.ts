import { z } from 'zod';

const positive = z.number().positive();
const nonNegative = z.number().nonnegative();

const CommandSchema = z.strictObject({
  /** Built-in reaction-wheel torque (N·m). */
  torqueNm: positive,
  /** A probe core (Milestone 9): command without a crew. It draws power and, with none left, cannot steer or run SAS. Absent: a capsule, which needs no power. */
  uncrewed: z.boolean().optional(),
  /** Power a probe core draws all the time (W). */
  drawW: nonNegative.optional(),
  /** Power it draws on top of that while SAS is on or the player is steering (W). */
  sasDrawW: nonNegative.optional(),
});

/** Stored charge (Milestone 9): a part that adds to the vessel's battery. */
const BatterySchema = z.strictObject({ capacityJ: positive });

/**
 * Solar power (Milestone 9): `wattsAtHome` in full sun at the home world's distance from the star; it falls with the square of the
 * distance and is zero in a body's shadow. A deployable array (`deploys`) opens by itself in vacuum and is folded in air.
 */
const SolarSchema = z.strictObject({ wattsAtHome: positive, deploys: z.boolean().optional() });

/** A fuel cell (Milestone 9): burns propellant from the vessel's tanks to cover what the sun and the battery cannot, up to `watts`. */
const FuelCellSchema = z.strictObject({ watts: positive, propellantKgPerS: positive });

/** A radio (Milestone 9): reaches another radio or the ground station within `rangeM` with a clear line of sight; only a relay passes a link on. */
const AntennaSchema = z.strictObject({ rangeM: positive, relay: z.boolean().optional(), /** A dish that is folded until the player extends it (like a solar array), and only reaches while out. */ deploys: z.boolean().optional() });

const TankSchema = z
  .strictObject({
    minDiameterM: positive,
    maxDiameterM: positive,
    minLengthM: positive,
    maxLengthM: positive,
    propellantDensityKgM3: positive,
    /** Dry mass of the tank as a fraction of the propellant it holds. */
    dryMassFraction: nonNegative,
    /**
     * A fusion fuel tank (Milestone F): it holds deuterium or helium-3 (the blueprint's `fuel` param, default deuterium), never
     * chemical propellant, and only fusion engines draw on it. Its dry mass is figured against `propellantDensityKgM3`
     * (deuterium's), what it holds against the fuel's own density (the tuning file's `fusion.fuels`). Absent: chemical propellant.
     */
    fusion: z.literal(true).optional(),
    /** A sphere (Milestone F): one size, its diameter (between the diameter limits); its height is its diameter and it holds πd³/6. */
    sphere: z.literal(true).optional(),
    /** How much faster than a plain fusion tank it boils off (Milestone F; absent: 1). */
    boilOffFactor: positive.optional(),
    /**
     * An inflatable sphere (Milestone F): packed at the part's own `diameterM` × `heightM` until inflated (the blueprint's
     * `inflated`), then a sphere of the blueprint's `inflatedDiameterM` (between these limits; absent: `defaultDiameterM`).
     * It holds fuel only while inflated, and its mass is always the inflated size's.
     */
    inflatable: z
      .strictObject({ minDiameterM: positive, maxDiameterM: positive, defaultDiameterM: positive, maxQPa: positive, crashToleranceMS: positive })
      .optional(),
    /**
     * A Penning trap (Milestone A): it holds antimatter, by mass, never fuel. `propellantDensityKgM3` is how many kg it holds per
     * m³ of its size (a figure of the trap, not of antimatter). While it holds anything it draws `powerW` from the vessel's power;
     * it fails (and its antimatter annihilates) when that power runs out, when the vessel's acceleration passes `maxLoadG`, or when
     * the part is destroyed.
     */
    trap: z.strictObject({ powerW: positive, maxLoadG: positive }).optional(),
  })
  .superRefine((tank, ctx) => {
    if (tank.minDiameterM > tank.maxDiameterM) {
      ctx.addIssue({ code: 'custom', path: ['minDiameterM'], message: 'must not exceed maxDiameterM' });
    }
    if (tank.minLengthM > tank.maxLengthM) {
      ctx.addIssue({ code: 'custom', path: ['minLengthM'], message: 'must not exceed maxLengthM' });
    }
  });

/**
 * A part that can be sized like a tank (the nose cone, Milestone 5b), within
 * these ranges. Its mass and price scale with its volume against the size it
 * has in the catalog; at that size they are exactly the catalog's.
 */
const ResizeSchema = z
  .strictObject({
    minDiameterM: positive,
    maxDiameterM: positive,
    minLengthM: positive,
    maxLengthM: positive,
  })
  .superRefine((resize, ctx) => {
    if (resize.minDiameterM > resize.maxDiameterM) ctx.addIssue({ code: 'custom', path: ['minDiameterM'], message: 'must not exceed maxDiameterM' });
    if (resize.minLengthM > resize.maxLengthM) ctx.addIssue({ code: 'custom', path: ['minLengthM'], message: 'must not exceed maxLengthM' });
  });

const EngineSchema = z
  .strictObject({
    thrustVacN: positive,
    ispVacS: positive,
    ispSlS: positive,
    /** How far the nozzle swings either way (degrees, Milestone 5). Absent: fixed. A burning gimbal engine adds turning torque. */
    gimbalDeg: z.number().positive().max(20).optional(),
    /** A solid rocket motor (Milestone 10): no throttle and no shutdown, it burns its own propellant (the part is also a fixed-size tank) from the moment it is lit until it is spent. */
    solid: z.boolean().optional(),
    /** An electric engine (Milestone 12t): it draws `drawW` × its output from the batteries while it burns, and does not burn with no charge. */
    drawW: positive.optional(),
    /** Its own share of jet power that heats its part (Milestone 12t: the nuclear engine), instead of the tuning file's `engineHeatFraction`. */
    heatFraction: z.number().gt(0).lt(1).optional(),
    /**
     * A fusion engine (Milestone F): it burns deuterium or helium-3 (the blueprint's `fuel` param, default deuterium) from fusion
     * tanks only. `thrustVacN`/`ispVacS`/`ispSlS` above are its figures on deuterium; `helium3` gives them on helium-3. It must be
     * lit (`ignitionKg` of its fuel and `ignitionJ` of charge, then `spoolS` to full thrust); while lit it makes `powerW` and gives
     * off `wasteW` of heat its radiators must reject. At zero throttle it goes cold, as if switched off (no idling, 2026-12-04).
     */
    fusion: z
      .strictObject({
        /** Its figures on helium-3. Absent (Milestone A: the beam-core drive): it burns deuterium only. */
        helium3: z.strictObject({ thrustVacN: positive, ispVacS: positive, ispSlS: positive }).optional(),
        ignitionKg: nonNegative,
        ignitionJ: nonNegative,
        spoolS: positive,
        powerW: nonNegative,
        wasteW: positive,
      })
      .optional(),
    /** It may keep burning in burn warp (Milestone F): warp above the engines' limit while only such engines burn. */
    burnWarp: z.literal(true).optional(),
    /**
     * An antimatter engine (Milestone A): `share` of its whole mass flow is antimatter, drawn from the Penning traps it reaches;
     * the rest is its matter fuel (its `fusion` fuel), from the fusion tanks it reaches. It burns only while both hold some.
     */
    antimatter: z.strictObject({ share: z.number().gt(0).max(0.5) }).optional(),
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

/** A decoupler mounted on the side of a part, holding a side column (a booster) on its outer face. */
const RadialDecouplerSchema = z.strictObject({
  /** Impulse shared between the side column and the rest at separation, pushing outward (N·s). */
  ejectImpulseNs: nonNegative,
  /**
   * A radial mount (2026-12-04): it holds a part out from a side, upright or lying, like a radial decoupler, but never
   * separates. It has no stage and is not a booster's.
   */
  fixed: z.boolean().optional(),
});

/** A landing leg, mounted on the side of a part. */
const LegSchema = z.strictObject({
  /** How far below its attach point (its centre) a deployed leg's foot reaches (m). */
  reachBelowM: positive,
  /** How far beyond its outer face a deployed leg's foot reaches (m). */
  reachOutM: nonNegative,
  /**
   * Its shock strut (2026-12-12, KSP-like landings): how far the foot can be pushed up toward the leg before it bottoms out (m), the
   * spring's stiffness (N/m) and the damper's strength (N·s/m). Absent: a rigid leg, landing exactly as before.
   */
  suspension: z.strictObject({ strokeM: positive, springNPerM: positive, damperNsPerM: nonNegative }).optional(),
});

/**
 * RCS thrusters (Milestone 7): a side part that moves the vessel along and
 * across its axis, through the center of mass, and helps it turn when
 * steered by hand (never for SAS). It burns the one propellant.
 */
const RcsSchema = z
  .strictObject({
    /** Thrust in each direction (N). */
    thrustN: positive,
    ispVacS: positive,
    ispSlS: positive,
    /** Torque it adds to turning by hand (N·m). */
    torqueNm: positive,
  })
  .superRefine((rcs, ctx) => {
    if (rcs.ispSlS > rcs.ispVacS) ctx.addIssue({ code: 'custom', path: ['ispSlS'], message: 'must not exceed ispVacS' });
  });

/**
 * A docking port (Milestone 7). A stack port's open face points along the
 * vessel's axis, away from the part it is attached to; a side port is a side
 * part whose open face points outward. Both stop propellant like a stack
 * decoupler (pumping across a dock comes with step B7).
 */
const DockingPortSchema = z.strictObject({
  kind: z.enum(['stack', 'side']),
});

/**
 * An experiment (Milestone 8d; KSP-style since 2026-12-01, Milestone KS). It runs in `bands` and pays per subject: experiment ×
 * body × band, × biome (region) in `biomeBands`. A subject's cap is `cap` times the body's multiplier for that band; a result
 * brought home pays `(cap − collected) × base / cap`, sent by radio that times `transmit`. An instrument part (an overlay) carries
 * one; a crewed capsule carries its crew report.
 */
export const InstrumentSchema = z
  .strictObject({
    /** The experiment's id, the first part of its subject keys (`thermometer@cradle:lowAir#dunes`). */
    id: z.string().min(1),
    /** The experiment's name for the player ("Crew report"). */
    name: z.string().min(1),
    base: positive,
    cap: positive,
    /** The share of a result's value paid when it is sent instead of brought home. */
    transmit: z.number().min(0).max(1),
    bands: z.array(z.enum(['landed', 'lowAir', 'highAir', 'lowSpace', 'highSpace'])).min(1),
    /** The bands where it pays per biome; elsewhere once per body and band. */
    biomeBands: z.array(z.enum(['landed', 'lowAir', 'highAir', 'lowSpace', 'highSpace'])),
    /** Works only at worlds with air (the barometer, landed included). */
    needsAir: z.boolean().optional(),
    /** 2026-12-19 (the plan's science between the stars): works only at these bodies (the space between the stars). Absent: anywhere. */
    bodies: z.array(z.string().min(1)).min(1).optional(),
    /** Works only while a Bussard ramjet or magnetic sail of the vessel is switched on (the interstellar medium sample). */
    needsFieldOn: z.literal(true).optional(),
    /** Works only at least this far (m) from every star (the far-out observation). */
    minStarDistanceM: positive.optional(),
  })
  .refine((instrument) => instrument.base <= instrument.cap, 'base must not exceed cap');

const ParachuteSchema = z.strictObject({
  /** Drag coefficient times area when fully open (m²). */
  deployedDragAreaM2: positive,
  maxSafeDeploySpeedMS: positive,
  /** A drogue (Milestone 10): it opens by itself while the vessel is armed, descending, below `openBelowM` and slower than its safe speed, and stays out, slowing the vessel for the main chutes. */
  drogue: z.boolean().optional(),
  /** The height a drogue opens below (m). Mains use the tuning file's `parachuteOpenBelowM`. */
  openBelowM: positive.optional(),
});

/**
 * A part is a common header plus optional capability blocks. For a tank,
 * `diameterM` and `heightM` are the size it has when first placed; its real
 * size comes from the blueprint, within the tank block's ranges.
 */
export const PartSchema = z
  .strictObject({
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
    resize: ResizeSchema.optional(),
    engine: EngineSchema.optional(),
    decoupler: DecouplerSchema.optional(),
    parachute: ParachuteSchema.optional(),
    /**
     * Mounted on the side of a tank or capsule, never stacked. Radial
     * decouplers and legs are side parts.
     */
    sideMount: z.boolean().optional(),
    radialDecoupler: RadialDecouplerSchema.optional(),
    leg: LegSchema.optional(),
    rcs: RcsSchema.optional(),
    dockingPort: DockingPortSchema.optional(),
    /**
     * A small part that sits inside a host part (Milestone 8b): it is drawn in front of the host, moves, turns and separates with it, adds
     * mass and cost, and adds no drag, contact or collision.
     */
    overlay: z.boolean().optional(),
    /** A fairing (Milestone 10): an overlay shell of a size of its own; what it wholly covers is hidden from the air and the fairing takes its drag and heat. Jettisoned by staging. */
    fairing: z.boolean().optional(),
    /** A strut (Milestone 10): touching the core and a side column, it adds `strengthN` to the radial joint that holds that column. */
    strut: z.strictObject({ strengthN: positive }).optional(),
    /**
     * A beam or panel (2026-12-19): structural or cosmetic, placed by its two ends like a strut (any length, any angle) and as wide as
     * its `params.diameterM` (absent: `diameterM`). It is surface-mounted: it adds mass (scaled from `dryMassKg` at the catalog's
     * `diameterM` × `heightM` by length and width) and no drag. `look` picks its drawing. With `strengthN` it is structural: it joins
     * the parts it touches and braces a side column like a strut; without it, it is cosmetic and joins nothing.
     */
    beam: z
      .strictObject({
        look: z.enum(['truss', 'girder', 'frame', 'pipe', 'panel', 'foil']),
        minWidthM: positive,
        maxWidthM: positive,
        maxLengthM: positive,
        strengthN: positive.optional(),
        /** Where it is drawn when the player has not chosen (2026-12-20): in front of the other parts or behind them. Absent: behind. */
        layer: z.enum(['front', 'behind']).optional(),
      })
      .optional(),
    instrument: InstrumentSchema.optional(),
    battery: BatterySchema.optional(),
    solar: SolarSchema.optional(),
    fuelCell: FuelCellSchema.optional(),
    antenna: AntennaSchema.optional(),
    /** The hottest the part can get before it is lost (K) (Milestone 10). Absent: the tuning file's default. */
    maxTempK: positive.optional(),
    /** The most dynamic pressure the part can take (Pa) (Milestone 10). Absent: the tuning file's default. */
    maxQPa: positive.optional(),
    /** The most ambient air pressure the part can take (Pa) (Milestone 11d: Vesper's air crushes hollow parts). Absent: the tuning file's default. */
    maxAmbientPressurePa: positive.optional(),
    /**
     * A heat shield (Milestone 10): while it has ablator left, the heat it takes burns the ablator away and its own temperature
     * stays put. `ablatorFraction` of its mass is ablator (so a resized shield scales); `ablationJPerKg` is the heat a kilogram absorbs.
     */
    heatShield: z.strictObject({
      ablatorFraction: z.number().gt(0).lt(1),
      ablationJPerKg: positive,
      /** An inflatable shield (Milestone 12t): the stage key inflates it to this diameter (m); its mass stays the same. */
      inflatedDiameterM: positive.optional(),
    }).optional(),
    /** A power source that needs no sun (Milestone 12t: the RTG): a constant output (W). */
    generator: z.strictObject({ watts: positive }).optional(),
    /** A fission reactor (Milestone 12t): `watts` of output, scaled down to the share of its `wasteW` the vessel's radiators can reject. */
    reactor: z.strictObject({ watts: positive, wasteW: positive }).optional(),
    /** A radiator (Milestone 12t): rejects `rejectW` of waste heat, for a reactor's output and off a nuclear engine's heating. */
    radiator: z.strictObject({ rejectW: positive }).optional(),
    /** A reaction wheel (Milestone 12t): turning torque (N·m) that draws `drawW` while SAS or steering is on. */
    reactionWheel: z.strictObject({ torqueNm: positive, drawW: nonNegative }).optional(),
    /** A launch clamp (Milestone UX): while one is on a vessel standing on the ground, it cannot lift off; the stage key releases it. */
    launchClamp: z.literal(true).optional(),
    /** A light (Milestone UX): switched on and off for the whole vessel; it shines `rangeM` and draws no charge. */
    light: z.strictObject({ rangeM: positive }).optional(),
    /**
     * Fusion fuel upkeep (Milestone F). An atmospheric scoop takes in `intakeAreaM2` of a gas giant's air at the vessel's air
     * speed and keeps the giant's fuel from it, at most `maxKgS`; a magnetic scoop collects the giant's passive yield with no
     * drag; a cryo-cooler stops boil-off in up to `volumeM3` of fusion tanks.
     */
    scoop: z.strictObject({ intakeAreaM2: positive, maxKgS: positive }).optional(),
    magneticScoop: z.literal(true).optional(),
    cryoCooler: z.strictObject({ volumeM3: positive }).optional(),
    /**
     * Milestone A. A particle-accelerator ring makes `kgPerDay` of antimatter (per day of ship time) while it has `drawW` of plant
     * power (fission reactors and fusion power plants only), and puts it in the vessel's traps.
     */
    accelerator: z.strictObject({ kgPerDay: positive, drawW: positive }).optional(),
    /**
     * Milestone A. A fusion power plant: while switched on and fueled it makes `watts`, burning `kgPerJ` of its fuel per joule from
     * the vessel's fusion tanks of that fuel, and gives off `wasteW` its radiators must reject (its output scales down as a reactor's).
     */
    powerPlant: z
      .strictObject({ watts: positive, wasteW: positive, kgPerJ: z.strictObject({ deuterium: positive, helium3: positive }) })
      .optional(),
    /**
     * Milestone A. An antimatter reactor: while switched on it makes `watts` from antimatter out of the vessel's traps (the tuning
     * file's `antimatter.reactorJPerKg`), giving off `wasteW`; it needs `antimatter.reactorStartJ` of charge to start.
     */
    antimatterReactor: z.strictObject({ watts: positive, wasteW: positive }).optional(),
    /**
     * Milestone I (`docs/milestone-i.md`). Machines switched on and off from the part menu, run on reactor and plant power (fission
     * reactors, RTGs, fusion power plants and antimatter reactors) as accelerator rings are, after the rings:
     * - a Bussard ramjet's scoop field (`scoopRadiusM`): between the stars, above `interstellar.ramjetMinSpeedFraction` of c, it gathers
     *   the medium and fuses it, pushing along the nose with no fuel;
     * - a magnetic sail's field (`fieldRadiusM`): between the stars it brakes against the medium;
     * - a laser array: it beams `powerW` at every light sail, spreading beyond `rangeM`;
     * - an active dust shield: it turns away all but `interstellar.activeShieldPassShare` of the dust.
     * Each draws `drawW` while on.
     */
    ramjet: z.strictObject({ scoopRadiusM: positive, drawW: positive }).optional(),
    magSail: z.strictObject({ fieldRadiusM: positive, drawW: positive }).optional(),
    laserArray: z.strictObject({ powerW: positive, rangeM: positive, drawW: positive }).optional(),
    activeDustShield: z.strictObject({ drawW: positive }).optional(),
    /** Milestone I: a light sail, pushed by laser arrays (2P/c, reflected). Its area does not matter: arrays are focused on it. */
    lightSail: z.literal(true).optional(),
    /** Milestone I: a Whipple shield. At the front between the stars it takes the dust: `ablatorKg` wears away before the part is hurt. */
    whipple: z.strictObject({ ablatorKg: positive }).optional(),
    /** A part no longer offered (Milestone 12t: the Gimbal Engine): hidden from the builder's parts list, unlocked by no node, but old designs still fly it. */
    retired: z.boolean().optional(),
    /**
     * A picture for the part (Milestone S), drawn instead of the generated shapes. Looks only: nothing in the sim reads it.
     * `image` is a PNG under `public/` (the whole part, or for a tank the repeating middle), `pixelsPerM` is the scale it was
     * drawn at, and a resizable tank adds `top` and `bottom` caps. A part without one is drawn by code, as before.
     */
    sprite: z
      .strictObject({
        image: z.string().regex(/^sprites\/[a-z0-9-]+\.png$/),
        pixelsPerM: positive,
        top: z.string().regex(/^sprites\/[a-z0-9-]+\.png$/).optional(),
        bottom: z.string().regex(/^sprites\/[a-z0-9-]+\.png$/).optional(),
      })
      .optional(),
    /** How a part with no capability block is drawn: `cone` tapers to a point, `taper` to `topFraction` of its width (an adapter). Looks only; drag comes from `drag`. */
    shape: z.enum(['cone', 'taper']).optional(),
    topFraction: z.number().gt(0).lt(1).optional(),
  })
  .superRefine((part, ctx) => {
    if ((part.radialDecoupler || part.leg || part.rcs) && !part.sideMount) {
      ctx.addIssue({ code: 'custom', path: ['sideMount'], message: 'radial decouplers, legs and RCS blocks must be side parts (sideMount: true)' });
    }
    if (part.dockingPort && (part.dockingPort.kind === 'side') !== Boolean(part.sideMount)) {
      ctx.addIssue({ code: 'custom', path: ['dockingPort', 'kind'], message: 'a side docking port must be a side part, and a stack port must not be' });
    }
    if (part.fairing && !part.overlay) ctx.addIssue({ code: 'custom', path: ['fairing'], message: 'a fairing is an overlay part' });
    if (part.instrument && !part.overlay && !(part.command && !part.command.uncrewed)) ctx.addIssue({ code: 'custom', path: ['instrument'], message: 'an instrument is an overlay part, or a crewed capsule\'s crew report' });
    if (part.overlay && (part.sideMount || part.command || part.tank || part.engine || part.decoupler || part.parachute || part.radialDecoupler || part.leg || part.rcs || part.dockingPort)) {
      ctx.addIssue({ code: 'custom', path: ['overlay'], message: 'an overlay part is a small instrument: not a side part, capsule, tank, engine, decoupler, parachute, leg, RCS block or port' });
    }
    if (part.sideMount && (part.command || part.tank || part.engine || part.decoupler || part.parachute)) {
      ctx.addIssue({
        code: 'custom',
        path: ['sideMount'],
        message: 'a side part cannot be a capsule, tank, engine, stack decoupler or parachute',
      });
    }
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
export type RcsDef = z.infer<typeof RcsSchema>;

/** Parts the stage key fires: engines light, decouplers separate, parachutes arm, fairings drop, inflatable shields inflate. */
export const isStageable = (part: PartDef): boolean =>
  Boolean(part.engine || part.decoupler || (part.radialDecoupler && !part.radialDecoupler.fixed) || part.parachute || part.fairing || part.heatShield?.inflatedDiameterM || part.tank?.inflatable || part.launchClamp);

/** Main parts that offer left and right side nodes for side parts. */
/** Any main part has sides that other parts can attach to (Milestone 5: parts attach to whatever they touch). Side parts (legs, RCS blocks, side ports) do not. */
export const hasSideNodes = (part: PartDef): boolean => !part.sideMount;

/**
 * Side parts that must stay upright (2026-12-04): legs and launch clamps meet the ground sideways, and a side docking
 * port docks only across the axis. Every other part, side parts included, may be turned a quarter either way.
 */
export const staysUpright = (part: PartDef): boolean => Boolean(part.sideMount && (part.leg || part.launchClamp || part.dockingPort));
