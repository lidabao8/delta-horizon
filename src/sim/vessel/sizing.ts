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
  if (def.tank) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    const volumeM3 = Math.PI * (diameterM / 2) ** 2 * heightM;
    propellantCapacityKg = volumeM3 * def.tank.propellantDensityKgM3;
    dryMassKg += propellantCapacityKg * def.tank.dryMassFraction;
  }

  // A resizable part (the nose cone) keeps the catalog's figures exactly at its catalog size, and scales its mass with its volume away from it.
  if (def.resize) {
    diameterM = params.diameterM ?? def.diameterM;
    heightM = params.lengthM ?? def.heightM;
    if (diameterM !== def.diameterM || heightM !== def.heightM) dryMassKg = def.dryMassKg * ((diameterM * diameterM * heightM) / (def.diameterM * def.diameterM * def.heightM));
  }

  // An inflatable heat shield the stage key has inflated (Milestone 12t): wide, with the same mass.
  if (def.heatShield?.inflatedDiameterM && params.inflated) diameterM = def.heatShield.inflatedDiameterM;

  return {
    instanceId: instance.id,
    def,
    diameterM,
    heightM,
    dryMassKg,
    propellantCapacityKg,
    thrustLimit: def.engine ? (params.thrustLimit ?? 1) : 1,
    parentId: instance.attachedTo?.instanceId ?? null,
    stage: instance.stage ?? null,
    crossfeed: Boolean(def.radialDecoupler && params.crossfeed),
    ...(def.tank && params.skin ? { skin: params.skin } : {}),
    ...(def.decoupler && def.resize && params.topFraction !== undefined && params.topFraction < 1 ? { topFraction: params.topFraction } : {}),
  };
}
