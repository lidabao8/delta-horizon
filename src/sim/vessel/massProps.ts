import type { Assembly, PropellantState, StackPart } from './assemble';

export interface MassProps {
  readonly massKg: number;
  readonly propellantKg: number;
  /** Height of the centre of mass above the base of the core column. */
  readonly comM: number;
  /** Offset of the centre of mass across the axis (positive to the vessel's left). 0 for a mirrored or single-stack vessel. */
  readonly comAcrossM: number;
  /** Moment of inertia about the centre of mass, for rotation in the screen plane. */
  readonly inertiaKgM2: number;
}

/**
 * The across-axis moment Σ m·x, summed separately on each side in order of
 * distance and height. Twins of a mirrored design sum in the same order on
 * both sides, so the two sides cancel exactly and the centre of mass stays
 * exactly on the axis.
 */
function acrossMoment(parts: readonly StackPart[], masses: ReadonlyMap<string, number>): number {
  const byPlace = (a: StackPart, b: StackPart) => Math.abs(a.acrossM) - Math.abs(b.acrossM) || a.centreM - b.centreM;
  const left = parts.filter((part) => part.acrossM > 0).sort(byPlace);
  const right = parts.filter((part) => part.acrossM < 0).sort(byPlace);
  const sum = (side: StackPart[]) => side.reduce((total, part) => total + masses.get(part.instanceId)! * Math.abs(part.acrossM), 0);
  return sum(left) - sum(right);
}

/**
 * Total mass, centre of mass and moment of inertia of an assembly. Each part
 * is a uniform solid cylinder, a tank's propellant included, so its own
 * inertia about a transverse axis is m(3r² + h²)/12, moved to the vessel's
 * centre of mass with the parallel-axis term m·(Δalong² + Δacross²). For a
 * single stack every across term is exactly zero, so the figures are those of
 * the stack alone.
 */
export function massProps(assembly: Assembly, propellant: PropellantState): MassProps {
  let massKg = 0;
  let propellantKg = 0;
  let moment = 0;
  const partMasses = new Map<string, number>();
  for (const part of assembly.allParts) {
    const held = part.propellantCapacityKg > 0 ? (propellant[part.instanceId] ?? 0) : 0;
    const partMass = part.dryMassKg + held;
    partMasses.set(part.instanceId, partMass);
    massKg += partMass;
    propellantKg += held;
    moment += partMass * part.centreM;
  }
  const comM = massKg > 0 ? moment / massKg : assembly.heightM / 2;
  const comAcrossM = massKg > 0 && assembly.allParts.length > assembly.core.length ? acrossMoment(assembly.allParts, partMasses) / massKg : 0;

  let inertiaKgM2 = 0;
  for (const part of assembly.allParts) {
    const partMass = partMasses.get(part.instanceId)!;
    const radiusM = part.diameterM / 2;
    const offsetM = part.centreM - comM;
    const acrossOffsetM = part.acrossM - comAcrossM;
    inertiaKgM2 += (partMass * (3 * radiusM ** 2 + part.heightM ** 2)) / 12 + partMass * (offsetM ** 2 + acrossOffsetM ** 2);
  }

  return { massKg, propellantKg, comM, comAcrossM, inertiaKgM2 };
}

/** A rectangle of the vessel in vessel axes, relative to its centre of mass. */
export interface ContactRect {
  /** Lowest and highest points along the axis (nose positive). */
  readonly alongMinM: number;
  readonly alongMaxM: number;
  /** Extent across the axis (left positive). */
  readonly acrossMinM: number;
  readonly acrossMaxM: number;
  /** The part whose face is lowest in this rectangle: the one that takes the blow if it touches first. */
  readonly bottomPartId: string;
}

/**
 * The vessel's shape for ground contact, relative to its centre of mass: the
 * core column's bounding rectangle (exactly as a single stack always had),
 * then one rectangle per side column and one per side part.
 */
export type ContactShape = readonly ContactRect[];

export function contactShape(assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>): ContactShape {
  const { comM, comAcrossM } = props;
  const half = assembly.maxDiameterM / 2;
  const rects: ContactRect[] = [
    {
      alongMinM: -comM,
      alongMaxM: assembly.heightM - comM,
      acrossMinM: -half - comAcrossM,
      acrossMaxM: half - comAcrossM,
      bottomPartId: assembly.core.at(-1)?.instanceId ?? '',
    },
  ];
  for (const column of assembly.columns.slice(1)) {
    const top = column[0]!;
    const bottom = column.at(-1)!;
    const columnHalf = column.reduce((widest, part) => Math.max(widest, part.diameterM), 0) / 2;
    rects.push({
      alongMinM: bottom.bottomM - comM,
      alongMaxM: top.bottomM + top.heightM - comM,
      acrossMinM: top.acrossM - columnHalf - comAcrossM,
      acrossMaxM: top.acrossM + columnHalf - comAcrossM,
      bottomPartId: bottom.instanceId,
    });
  }
  for (const part of assembly.sideParts) {
    rects.push({
      alongMinM: part.bottomM - comM,
      alongMaxM: part.bottomM + part.heightM - comM,
      acrossMinM: part.acrossM - part.diameterM / 2 - comAcrossM,
      acrossMaxM: part.acrossM + part.diameterM / 2 - comAcrossM,
      bottomPartId: part.instanceId,
    });
  }
  return rects;
}

/**
 * How high the centre of mass stands above the ground when the vessel stands
 * upright on its lowest point. For a single stack it is `comM`.
 */
export const standingHeightM = (assembly: Assembly, props: Pick<MassProps, 'comM'>): number => props.comM - assembly.lowestM;
