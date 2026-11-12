import type { Assembly, PropellantState } from './assemble';

export interface MassProps {
  readonly massKg: number;
  readonly propellantKg: number;
  /** Height of the centre of mass above the bottom of the stack. */
  readonly comM: number;
  /** Moment of inertia about the centre of mass, for rotation in the screen plane. */
  readonly inertiaKgM2: number;
}

/**
 * Total mass, centre of mass and moment of inertia of a stack. Each part is
 * a uniform solid cylinder, a tank's propellant included, so its own inertia
 * about a transverse axis is m(3r² + h²)/12, moved to the vessel's centre of
 * mass with the parallel-axis term m·d².
 */
export function massProps(assembly: Assembly, propellant: PropellantState): MassProps {
  let massKg = 0;
  let propellantKg = 0;
  let moment = 0;
  const partMasses: number[] = [];
  for (const part of assembly.parts) {
    const held = part.propellantCapacityKg > 0 ? (propellant[part.instanceId] ?? 0) : 0;
    const partMass = part.dryMassKg + held;
    partMasses.push(partMass);
    massKg += partMass;
    propellantKg += held;
    moment += partMass * part.centreM;
  }
  const comM = massKg > 0 ? moment / massKg : assembly.heightM / 2;

  let inertiaKgM2 = 0;
  assembly.parts.forEach((part, index) => {
    const partMass = partMasses[index]!;
    const radiusM = part.diameterM / 2;
    const offsetM = part.centreM - comM;
    inertiaKgM2 += (partMass * (3 * radiusM ** 2 + part.heightM ** 2)) / 12 + partMass * offsetM ** 2;
  });

  return { massKg, propellantKg, comM, inertiaKgM2 };
}

/**
 * The vessel's bounding rectangle measured from its centre of mass, in
 * vessel axes: `along` the axis (nose positive) and `across` it.
 */
export interface Bounds {
  /** Distance from the centre of mass down to the bottom of the stack (positive). */
  readonly belowM: number;
  /** Distance from the centre of mass up to the top of the stack (positive). */
  readonly aboveM: number;
  readonly halfWidthM: number;
}

export const boundsAbout = (assembly: Assembly, comM: number): Bounds => ({
  belowM: comM,
  aboveM: assembly.heightM - comM,
  halfWidthM: assembly.maxDiameterM / 2,
});
