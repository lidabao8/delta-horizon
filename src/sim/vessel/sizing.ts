import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import type { StackPart } from './assemble';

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
  if (def.tank) {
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

  // A resizable part (the nose cone) keeps the catalog's figures exactly at its catalog size, and scales its mass with its volume away from it.
  if (def.resize) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    if (diameterM !== def.diameterM || heightM !== def.heightM) dryMassKg = def.dryMassKg * ((diameterM * diameterM * heightM) / (def.diameterM * def.diameterM * def.heightM));
  }

  // A strut placed end to end (2026-11-30): as long as its span; its mass and strength stay the catalog's.
  const strutSpan = def.strut && params.strutDx !== undefined ? { x: params.strutDx, y: params.strutDy ?? 0 } : undefined;
  if (strutSpan) heightM = Math.max(def.diameterM, Math.hypot(strutSpan.x, strutSpan.y));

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
    crossfeed: Boolean(def.radialDecoupler && params.crossfeed),
    ...(def.tank && params.skin ? { skin: params.skin } : {}),
    ...(strutSpan ? { strutSpan } : {}),
    ...(def.decoupler && def.resize && params.topFraction !== undefined && params.topFraction < 1 ? { topFraction: params.topFraction } : {}),
  };
}
