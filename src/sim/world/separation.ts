import { STOWED } from '../flight/parachute';
import type { Vec2 } from '../math/vec2';
import { assemble, type Assembly, type PropellantState } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { splitAtDecouplers } from '../vessel/staging';
import { coreColumn } from '../vessel/tree';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import { NO_TRANSLATE, scienceOf, type VesselState, type WorldState } from './state';

export interface Separation {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

const propellantFor = (assembly: Assembly, propellant: PropellantState): Record<string, number> => {
  const own: Record<string, number> = {};
  for (const part of assembly.allParts) {
    if (part.propellantCapacityKg > 0) own[part.instanceId] = propellant[part.instanceId] ?? 0;
  }
  return own;
};

/**
 * Fires decouplers, all at the same instant. Each leaves with everything
 * beyond it as a new piece of debris; the vessel keeps the rest. Every piece
 * starts where it was within the whole vessel, moving as that part of the
 * vessel was moving (v + ω × offset), with the turn rate it had. Then each
 * decoupler's eject impulse pushes its piece away from the vessel: a stack
 * decoupler along the axis, a radial one outward across it. Momentum is
 * conserved exactly, and the pushes of a mirrored pair cancel on the vessel.
 * Whether an engine left at the bottom lights is up to the stage being fired
 * (see the stage command); debris never burns.
 *
 * Positions come from each piece's own frame (the base of its core column):
 * the vessel keeps its frame unless the core column itself was cut, when its
 * base moves up by the height of what dropped; a piece cut from the core
 * keeps the whole vessel's base; any other piece's base is where its core
 * column's lowest part was.
 */
export function separateStage(world: WorldState, vessel: VesselState, decouplerIds: readonly string[], sim: SimContext): Separation {
  const catalog = sim.catalog;
  const whole = assemble(vessel.blueprint, catalog);
  const wholeProps = massProps(whole, vessel.propellant);
  const wholePart = (id: string) => whole.allParts.find((part) => part.instanceId === id)!;
  const inCore = (id: string) => whole.core.some((part) => part.instanceId === id);
  const split = splitAtDecouplers(vessel.blueprint, decouplerIds);

  // A landed vessel separates from where it stands.
  const { r, v, angleRad, angularRateRadS } = vesselKinematics(vessel, world.timeS, sim);
  // 2026-12-19 (the user: the craft is "exploding when decoupling"): on the ground a stack decoupler's push along the axis
  // goes into the ground, not into the pieces. A decoupler at the bottom of a rocket on the pad used to fire its own 50 kg
  // down into the pad at about 50 m/s, and it was destroyed at once. In the air nothing changes.
  const onGround = vessel.motion.kind === 'landed';
  const axis: Vec2 = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
  // Across the axis, a quarter turn counter-clockwise: the vessel's left.
  const across: Vec2 = { x: -axis.y, y: axis.x };

  /**
   * State of the point `alongM` up the axis and `acrossM` to the left of the whole vessel's centre of mass,
   * after a push of `kickAlongMS` and `kickAcrossMS`. Across terms are added only when there are some, so a
   * stack's separation is computed exactly as it always was.
   */
  const placed = (alongM: number, acrossM: number, kickAlongMS: number, kickAcrossMS: number): { r: Vec2; v: Vec2 } => {
    let rx = r.x + axis.x * alongM;
    let ry = r.y + axis.y * alongM;
    // Velocity of that point of the turning vessel (v + ω × offset), plus the push.
    let vx = v.x - angularRateRadS * axis.y * alongM + axis.x * kickAlongMS;
    let vy = v.y + angularRateRadS * axis.x * alongM + axis.y * kickAlongMS;
    if (acrossM !== 0) {
      rx += across.x * acrossM;
      ry += across.y * acrossM;
      vx -= angularRateRadS * across.y * acrossM;
      vy += angularRateRadS * across.x * acrossM;
    }
    if (kickAcrossMS !== 0) {
      vx += across.x * kickAcrossMS;
      vy += across.y * kickAcrossMS;
    }
    return { r: { x: rx, y: ry }, v: { x: vx, y: vy } };
  };

  // Each piece: its parts, where its frame sits in the whole vessel's, and the push on it.
  let keptAlongNs = 0;
  let keptAcrossNs = 0;
  let keptBaseAlongM = 0;
  const pieces = split.pieces.map(({ decouplerId, blueprint }) => {
    const assembly = assemble(blueprint, catalog);
    const propellant = propellantFor(assembly, vessel.propellant);
    const props = massProps(assembly, propellant);
    const decoupler = wholePart(decouplerId);
    const impulseNs = decoupler.def.decoupler?.ejectImpulseNs ?? decoupler.def.radialDecoupler?.ejectImpulseNs ?? 0;
    let baseAlongM = 0;
    let baseAcrossM = 0;
    let kickAlongMS = 0;
    let kickAcrossMS = 0;
    if (inCore(decouplerId)) {
      // Cut from the core: this piece keeps the whole vessel's base, and the vessel's base moves up past it.
      keptBaseAlongM = assembly.heightM;
      if (!onGround) {
        kickAlongMS = -impulseNs / props.massKg;
        keptAlongNs += impulseNs;
      }
    } else {
      const lowest = wholePart(coreColumn(blueprint).at(-1)!.id);
      baseAlongM = lowest.bottomM;
      baseAcrossM = lowest.acrossM;
      if (decoupler.def.radialDecoupler) {
        // Outward: the way the decoupler faces from what it was mounted on.
        const outward = blueprint.parts.find((part) => part.id === decouplerId)!;
        const sign = vessel.blueprint.parts.find((part) => part.id === outward.id)!.attachedTo!.node === 'left' ? 1 : -1;
        kickAcrossMS = (sign * impulseNs) / props.massKg;
        keptAcrossNs -= sign * impulseNs;
      } else {
        // The piece leaves away from what it was held by: down for a decoupler below its parent, up for one above it.
        const parent = decoupler.parentId === null ? undefined : whole.allParts.find((part) => part.instanceId === decoupler.parentId);
        const up = parent !== undefined && decoupler.centreM > parent.centreM;
        if (!onGround) {
          kickAlongMS = (up ? impulseNs : -impulseNs) / props.massKg;
          keptAlongNs += up ? -impulseNs : impulseNs;
        }
      }
    }
    return { decouplerId, blueprint, propellant, props, baseAlongM, baseAcrossM, kickAlongMS, kickAcrossMS };
  });

  const keptAssembly = assemble(split.kept, catalog);
  const keptPropellant = propellantFor(keptAssembly, vessel.propellant);
  const keptProps = massProps(keptAssembly, keptPropellant);
  const keptAlongM = keptBaseAlongM === 0 ? keptProps.comM - wholeProps.comM : keptBaseAlongM + keptProps.comM - wholeProps.comM;
  const keptState = placed(
    keptAlongM,
    keptProps.comAcrossM - wholeProps.comAcrossM,
    keptAlongNs / keptProps.massKg,
    keptAcrossNs / keptProps.massKg,
  );
  const kept: VesselState = {
    ...vessel,
    blueprint: split.kept,
    science: scienceOf(vessel.science, new Set(split.kept.parts.map((part) => part.id))),
    propellant: keptPropellant,
    motion: { kind: 'physics', ...keptState },
    angleRad,
    angularRateRadS,
  };

  let nextVesselNumber = world.nextVesselNumber;
  const debris: VesselState[] = pieces.map((piece) => {
    const alongM = piece.baseAlongM === 0 ? piece.props.comM - wholeProps.comM : piece.baseAlongM + piece.props.comM - wholeProps.comM;
    const acrossM = piece.baseAcrossM + piece.props.comAcrossM - wholeProps.comAcrossM;
    const state = placed(alongM, acrossM, piece.kickAlongMS, piece.kickAcrossMS);
    const id = `vessel-${nextVesselNumber}`;
    nextVesselNumber += 1;
    return {
      id,
      name: piece.blueprint.name,
      blueprint: piece.blueprint,
      propellant: piece.propellant,
      bodyId: vessel.bodyId,
      motion: { kind: 'physics', ...state },
      angleRad,
      angularRateRadS,
      throttle: 0,
      steer: 0,
      translate: NO_TRANSLATE,
      nextStage: 0,
      legs: vessel.legs,
      launchedAtS: vessel.launchedAtS,
      isDebris: true,
      sasMode: 'off',
      sasHoldAngleRad: angleRad,
      velocityReference: vessel.velocityReference,
      parachute: STOWED,
      nodes: [],
      records: [],
      science: scienceOf(vessel.science, new Set(piece.blueprint.parts.map((part) => part.id))),
      fundedShare: vessel.fundedShare,
      docked: [],
      controlPartId: null,
      disabledEngines: [],
      // A dropped stage carries the clock of the vessel it came from (Milestone R); absent below the threshold, as on every vessel today.
      ...(vessel.clockLagS !== undefined ? { clockLagS: vessel.clockLagS } : {}),
    };
  });

  const events: SimEvent[] = [
    {
      type: 'stageSeparated',
      timeS: world.timeS,
      vesselId: vessel.id,
      debrisId: debris[0]!.id,
      decouplerId: pieces[0]!.decouplerId,
      debrisIds: debris.map((piece) => piece.id),
      decouplerIds: pieces.map((piece) => piece.decouplerId),
    },
  ];

  return {
    world: {
      ...world,
      vessels: [...world.vessels.map((other) => (other.id === vessel.id ? kept : other)), ...debris],
      nextVesselNumber,
    },
    events,
  };
}
