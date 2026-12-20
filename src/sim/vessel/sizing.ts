import type { Blueprint, PartInstance, PartParams } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import type { FusionFuel, StackPart } from './assemble';

export type Sized = Omit<StackPart, 'bottomM' | 'centreM' | 'acrossM' | 'column'>;

export function sizePart(instance: PartInstance, blueprint: Blueprint, catalog: Catalog): Sized {
  const def = catalog.parts[instance.partId];
  if (!def) throw new Error(`Blueprint "${blueprint.name}" uses unknown part "${instance.partId}".`);
  const params = instance.params ?? {};

  let diameterM = def.diameterM;
  let heightM = def.heightM;
  let dryMassKg = def.dryMassKg;
  let propellantCapacityKg = 0;
  // The definition this instance uses: the catalog's own, except for a solid motor resized away from its catalog size.
  let sizedDef = def;
  let fuel: FusionFuel | undefined;
  let inflatedDiameterM: number | undefined;
  if (def.tank?.fusion) {
    const tank = def.tank;
    fuel = params.fuel ?? 'deuterium';
    const fuelDensityKgM3 = catalog.tuning.fusion?.fuels[fuel].densityKgM3 ?? tank.propellantDensityKgM3;
    let volumeM3: number;
    let holds = true;
    if (tank.inflatable) {
      // Packed at the catalog size until inflated; its mass is always the inflated sphere's.
      const inflatedM = Math.min(tank.inflatable.maxDiameterM, Math.max(tank.inflatable.minDiameterM, params.inflatedDiameterM ?? tank.inflatable.defaultDiameterM));
      inflatedDiameterM = inflatedM;
      volumeM3 = (Math.PI * inflatedM ** 3) / 6;
      if (params.inflated) {
        diameterM = inflatedM;
        heightM = inflatedM;
        sizedDef = { ...def, maxQPa: tank.inflatable.maxQPa, crashToleranceMS: tank.inflatable.crashToleranceMS };
      } else holds = false;
    } else if (tank.sphere) {
      diameterM = params.diameterM ?? def.diameterM;
      heightM = diameterM;
      volumeM3 = (Math.PI * diameterM ** 3) / 6;
    } else {
      diameterM = params.diameterM ?? def.diameterM;
      heightM = params.lengthM ?? def.heightM;
      volumeM3 = Math.PI * (diameterM / 2) ** 2 * heightM;
    }
    dryMassKg += volumeM3 * tank.propellantDensityKgM3 * tank.dryMassFraction;
    propellantCapacityKg = holds ? volumeM3 * fuelDensityKgM3 : 0;
  } else if (def.tank) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    const volumeM3 = Math.PI * (diameterM / 2) ** 2 * heightM;
    propellantCapacityKg = volumeM3 * def.tank.propellantDensityKgM3;
    // A solid motor resized like a tank (2026-11-30): its thrust and its own dry mass scale with its volume, so it burns for the same
    // time at any size. At the catalog size nothing changes (the catalog's definition object itself is kept).
    if (def.engine && (diameterM !== def.diameterM || heightM !== def.heightM)) {
      const scale = (diameterM * diameterM * heightM) / (def.diameterM * def.diameterM * def.heightM);
      sizedDef = { ...def, engine: { ...def.engine, thrustVacN: def.engine.thrustVacN * scale } };
      dryMassKg = def.dryMassKg * scale;
    }
    dryMassKg += propellantCapacityKg * def.tank.dryMassFraction;
  }

  // A fusion engine (Milestone F) burns the fuel its params name: on helium-3 its thrust and Isp are the helium-3 figures.
  if (def.engine?.fusion) {
    const helium3 = def.engine.fusion.helium3;
    // An engine with no helium-3 figures (Milestone A: the beam-core drive) burns deuterium whatever its params say.
    fuel = helium3 ? (params.fuel ?? 'deuterium') : 'deuterium';
    if (fuel === 'helium3' && helium3) sizedDef = { ...def, engine: { ...def.engine, ...helium3 } };
  }
  // Milestone A: a fusion power plant burns deuterium or helium-3 from the vessel's fusion tanks, as its params name.
  if (def.powerPlant) fuel = params.fuel ?? 'deuterium';

  // A resizable part (the nose cone) keeps the catalog's figures exactly at its catalog size, and scales its mass with its volume away from it.
  if (def.resize) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    if (diameterM !== def.diameterM || heightM !== def.heightM) dryMassKg = def.dryMassKg * ((diameterM * diameterM * heightM) / (def.diameterM * def.diameterM * def.heightM));
  }

  // A strut placed end to end (2026-11-30): as long as its span; its mass and strength stay the catalog's.
  const strutSpan = (def.strut || def.beam) && params.strutDx !== undefined ? { x: params.strutDx, y: params.strutDy ?? 0 } : undefined;
  if (strutSpan && def.strut) heightM = Math.max(def.diameterM, Math.hypot(strutSpan.x, strutSpan.y));
  // A beam or panel (2026-12-19): as long as its span (its catalog length when it has none) and as wide as its params say; its mass
  // scales from the catalog's figure by length and by width.
  if (def.beam) {
    diameterM = Math.min(def.beam.maxWidthM, Math.max(def.beam.minWidthM, params.diameterM ?? def.diameterM));
    heightM = strutSpan ? Math.max(0.0625, Math.hypot(strutSpan.x, strutSpan.y)) : def.heightM;
    if (diameterM !== def.diameterM || heightM !== def.heightM) dryMassKg = def.dryMassKg * (heightM / def.heightM) * (diameterM / def.diameterM);
  }

  // An inflatable heat shield the stage key has inflated (Milestone 12t): wide, with the same mass.
  if (def.heatShield?.inflatedDiameterM && params.inflated) diameterM = def.heatShield.inflatedDiameterM;

  return {
    instanceId: instance.id,
    def: sizedDef,
    diameterM,
    heightM,
    dryMassKg,
    propellantCapacityKg,
    thrustLimit: def.engine ? (params.thrustLimit ?? 1) : 1,
    parentId: instance.attachedTo?.instanceId ?? null,
    stage: instance.stage ?? null,
    crossfeed: crossfeedOf(def, params),
    ...(fuel ? { fuel } : {}),
    ...(def.tank && params.skin ? { skin: params.skin } : {}),
    ...(strutSpan ? { strutSpan } : {}),
    ...(def.beam && beamLayer(def, params) === 'front' ? { inFront: true as const } : {}),
    ...(def.decoupler && def.resize && params.topFraction !== undefined && params.topFraction < 1 ? { topFraction: params.topFraction } : {}),
    ...(inflatedDiameterM !== undefined ? { inflatedDiameterM } : {}),
  };
}

/** Whether a radial decoupler or mount lets fuel through: its `crossfeed` param, which a radial mount (2026-12-04) defaults on. */
export const crossfeedOf = (def: PartDef, params: { readonly crossfeed?: boolean } | undefined): boolean =>
  def.radialDecoupler ? (params?.crossfeed ?? def.radialDecoupler.fixed === true) : false;

/** Where a beam or panel is drawn (2026-12-20): the player's choice, else the catalog's, else behind the other parts. */
export const beamLayer = (def: PartDef, params: PartParams | undefined): 'front' | 'behind' => params?.layer ?? def.beam?.layer ?? 'behind';
