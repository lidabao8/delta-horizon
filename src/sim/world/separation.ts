import { STOWED } from '../flight/parachute';
import type { Vec2 } from '../math/vec2';
import { assemble, type Assembly, type PropellantState } from '../vessel/assemble';
import { massProps } from '../vessel/massProps';
import { splitAtDecoupler } from '../vessel/staging';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { vesselKinematics } from './kinematics';
import type { VesselState, WorldState } from './state';

export interface Separation {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

const propellantFor = (assembly: Assembly, propellant: PropellantState): Record<string, number> => {
  const own: Record<string, number> = {};
  for (const part of assembly.parts) {
    if (part.propellantCapacityKg > 0) own[part.instanceId] = propellant[part.instanceId] ?? 0;
  }
  return own;
};

/**
 * Fires a decoupler. The vessel keeps everything above it; the decoupler and
 * everything below become a new piece of debris. Each half starts where it
 * was within the whole vessel, moving as that part of the vessel was moving,
 * and the eject impulse then pushes the two apart along the axis. Momentum
 * is conserved exactly. If an engine is left at the bottom of the upper
 * half, it lights in the same instant.
 */
export function separateStage(
  world: WorldState,
  vessel: VesselState,
  decouplerId: string,
  igniteEngineId: string | null,
  sim: SimContext,
): Separation {
  const catalog = sim.catalog;
  const whole = assemble(vessel.blueprint, catalog);
  const wholeProps = massProps(whole, vessel.propellant);
  const { upper, lower } = splitAtDecoupler(vessel.blueprint, decouplerId);
  const upperAssembly = assemble(upper, catalog);
  const lowerAssembly = assemble(lower, catalog);
  const upperPropellant = propellantFor(upperAssembly, vessel.propellant);
  const lowerPropellant = propellantFor(lowerAssembly, vessel.propellant);
  const upperProps = massProps(upperAssembly, upperPropellant);
  const lowerProps = massProps(lowerAssembly, lowerPropellant);

  // A landed vessel separates from where it stands.
  const { r, v, angleRad, angularRateRadS } = vesselKinematics(vessel, world.timeS, sim);
  const axis: Vec2 = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
  const impulseNs = whole.parts.find((part) => part.instanceId === decouplerId)?.def.decoupler?.ejectImpulseNs ?? 0;

  /** State of the point `alongM` up the axis from the whole vessel's centre of mass, after a push of `kickMS`. */
  const piece = (alongM: number, kickMS: number): { r: Vec2; v: Vec2 } => ({
    r: { x: r.x + axis.x * alongM, y: r.y + axis.y * alongM },
    v: {
      // Velocity of that point of the turning vessel (v + ω × offset), plus the push along the axis.
      x: v.x - angularRateRadS * axis.y * alongM + axis.x * kickMS,
      y: v.y + angularRateRadS * axis.x * alongM + axis.y * kickMS,
    },
  });
  const upperState = piece(lowerAssembly.heightM + upperProps.comM - wholeProps.comM, impulseNs / upperProps.massKg);
  const lowerState = piece(lowerProps.comM - wholeProps.comM, -impulseNs / lowerProps.massKg);

  const kept: VesselState = {
    ...vessel,
    blueprint: upper,
    propellant: upperPropellant,
    motion: { kind: 'physics', ...upperState },
    angleRad,
    angularRateRadS,
    engineIgnited: igniteEngineId !== null,
  };
  const debris: VesselState = {
    id: `vessel-${world.nextVesselNumber}`,
    name: lower.name,
    blueprint: lower,
    propellant: lowerPropellant,
    bodyId: vessel.bodyId,
    motion: { kind: 'physics', ...lowerState },
    angleRad,
    angularRateRadS,
    throttle: 0,
    steer: 0,
    engineIgnited: false,
    launchedAtS: vessel.launchedAtS,
    isDebris: true,
    sasMode: 'off',
    sasHoldAngleRad: angleRad,
    velocityReference: vessel.velocityReference,
    parachute: STOWED,
    node: null,
    records: [],
    fundedShare: vessel.fundedShare,
  };

  const events: SimEvent[] = [
    { type: 'stageSeparated', timeS: world.timeS, vesselId: vessel.id, debrisId: debris.id, decouplerId },
  ];
  if (igniteEngineId !== null) {
    events.push({ type: 'engineIgnited', timeS: world.timeS, vesselId: vessel.id, engineId: igniteEngineId });
  }

  return {
    world: {
      ...world,
      vessels: [...world.vessels.map((other) => (other.id === vessel.id ? kept : other)), debris],
      nextVesselNumber: world.nextVesselNumber + 1,
    },
    events,
  };
}
