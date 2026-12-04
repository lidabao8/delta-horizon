import { acrossSpanM, alongSpanM, massParts, type Assembly, type PropellantState, type StackPart } from './assemble';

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
  const parts = massParts(assembly);
  for (const part of parts) {
    const held = part.propellantCapacityKg > 0 ? (propellant[part.instanceId] ?? 0) : 0;
    const partMass = part.dryMassKg + held;
    partMasses.set(part.instanceId, partMass);
    massKg += partMass;
    propellantKg += held;
    moment += partMass * part.centreM;
  }
  const comM = massKg > 0 ? moment / massKg : assembly.heightM / 2;
  const comAcrossM = massKg > 0 && parts.length > assembly.core.length ? acrossMoment(parts, partMasses) / massKg : 0;

  let inertiaKgM2 = 0;
  for (const part of parts) {
    const partMass = partMasses.get(part.instanceId)!;
    const radiusM = part.diameterM / 2;
    const offsetM = part.centreM - comM;
    const acrossOffsetM = part.acrossM - comAcrossM;
    // A sphere tank (Milestone F) is a solid sphere, 2mr²/5; every other part the cylinder it always was.
    const sphere = (part.def.tank?.sphere || part.def.tank?.inflatable) && part.heightM === part.diameterM;
    const ownKgM2 = sphere ? (2 * partMass * radiusM ** 2) / 5 : (partMass * (3 * radiusM ** 2 + part.heightM ** 2)) / 12;
    inertiaKgM2 += ownKgM2 + partMass * (offsetM ** 2 + acrossOffsetM ** 2);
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

/** A deployed leg, in the assembly's frame: from its foot up to its top, and across from its inner face out to its foot. */
export interface DeployedLeg {
  readonly id: string;
  readonly footM: number;
  readonly topM: number;
  readonly acrossMinM: number;
  readonly acrossMaxM: number;
  /** Across position of the foot's outer edge. */
  readonly footAcrossM: number;
}

const legCache = new WeakMap<Assembly, readonly DeployedLeg[]>();

/** Every landing leg as it stands when deployed: reaching down and out from where it is mounted. The renderer draws the feet here. */
export function deployedLegs(assembly: Assembly): readonly DeployedLeg[] {
  let legs = legCache.get(assembly);
  if (!legs) {
    const byId = new Map(assembly.allParts.map((part) => [part.instanceId, part]));
    legs = assembly.sideParts
      .filter((part) => part.def.leg)
      .map((part) => {
        const parent = part.parentId === null ? undefined : byId.get(part.parentId);
        const outward = Math.sign(part.acrossM - (parent?.acrossM ?? 0)) || 1;
        const inner = part.acrossM - (outward * part.diameterM) / 2;
        const footAcrossM = part.acrossM + outward * (part.diameterM / 2 + part.def.leg!.reachOutM);
        // A turned leg (on a docked partner the other way up) reaches toward the nose instead.
        return {
          id: part.instanceId,
          footM: part.reversed ? part.centreM + part.def.leg!.reachBelowM : part.centreM - part.def.leg!.reachBelowM,
          topM: part.reversed ? part.bottomM : part.bottomM + part.heightM,
          acrossMinM: Math.min(inner, footAcrossM),
          acrossMaxM: Math.max(inner, footAcrossM),
          footAcrossM,
        };
      });
    legCache.set(assembly, legs);
  }
  return legs;
}

/** Whether the vessel has landing legs at all. */
export const hasLegs = (assembly: Assembly): boolean => deployedLegs(assembly).length > 0;

/**
 * The tilt a touchdown on deployed legs survives before the vessel would tip
 * over: atan(stance / height of the centre of mass above the feet), where the
 * stance is the across distance from the centre of mass to the nearer foot.
 * Null unless there are feet on both sides of the centre of mass.
 */
export function legTipAngleRad(assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>): number | null {
  // Only legs reaching down stand the vessel up: a turned leg's foot is above it.
  const legs = deployedLegs(assembly).filter((leg) => leg.footM <= leg.topM);
  const offsets = legs.map((leg) => leg.footAcrossM - props.comAcrossM);
  if (!offsets.some((offset) => offset > 0) || !offsets.some((offset) => offset < 0)) return null;
  const stanceM = Math.min(...offsets.map(Math.abs));
  const heightM = props.comM - Math.min(...legs.map((leg) => leg.footM));
  return Math.atan2(stanceM, heightM);
}

/**
 * The vessel's contact shape. With `legsOut`, landing legs reach down and out
 * to their feet; otherwise they sit folded where they are mounted.
 */
export function contactShape(assembly: Assembly, props: Pick<MassProps, 'comM' | 'comAcrossM'>, legsOut = false): ContactShape {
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
    // A turned column (a docked partner the other way up) has its own top lowest.
    const turned = column[0]!.reversed === true;
    const top = turned ? column.at(-1)! : column[0]!;
    const bottom = turned ? column[0]! : column.at(-1)!;
    const columnHalf = column.reduce((widest, part) => Math.max(widest, acrossSpanM(part)), 0) / 2;
    rects.push({
      alongMinM: bottom.bottomM - comM,
      alongMaxM: top.bottomM + alongSpanM(top) - comM,
      acrossMinM: top.acrossM - columnHalf - comAcrossM,
      acrossMaxM: top.acrossM + columnHalf - comAcrossM,
      bottomPartId: bottom.instanceId,
    });
  }
  const deployed = legsOut ? new Map(deployedLegs(assembly).map((leg) => [leg.id, leg])) : null;
  for (const part of assembly.sideParts) {
    const leg = deployed?.get(part.instanceId);
    if (leg) {
      // A turned leg's foot is above its top (it reaches toward the nose); the rectangle spans the two either way.
      rects.push({
        alongMinM: Math.min(leg.footM, leg.topM) - comM,
        alongMaxM: Math.max(leg.footM, leg.topM) - comM,
        acrossMinM: leg.acrossMinM - comAcrossM,
        acrossMaxM: leg.acrossMaxM - comAcrossM,
        bottomPartId: part.instanceId,
      });
      continue;
    }
    rects.push({
      alongMinM: part.bottomM - comM,
      alongMaxM: part.bottomM + alongSpanM(part) - comM,
      acrossMinM: part.acrossM - acrossSpanM(part) / 2 - comAcrossM,
      acrossMaxM: part.acrossM + acrossSpanM(part) / 2 - comAcrossM,
      bottomPartId: part.instanceId,
    });
  }
  return rects;
}

/**
 * How high the centre of mass stands above the ground when the vessel stands
 * upright on its lowest point (its feet, with `legsOut`). For a single stack
 * it is `comM`.
 */
export function standingHeightM(assembly: Assembly, props: Pick<MassProps, 'comM'>, legsOut = false): number {
  if (!legsOut || !hasLegs(assembly)) return props.comM - assembly.lowestM;
  const feetM = Math.min(...deployedLegs(assembly).map((leg) => leg.footM));
  return props.comM - Math.min(assembly.lowestM, feetM);
}
