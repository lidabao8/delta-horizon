import type { Blueprint } from '../data/blueprintSchema';
import { massProps } from '../vessel/massProps';
import { fullPropellant } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import { faceCentre, openPorts, type PortFacing } from '../vessel/ports';
import type { SimContext } from '../world/context';
import { spawnInFlight } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';

/** Test support for capture (Milestone 7b step B4): two vessels with chosen ports facing each other. */

export interface Approach {
  readonly host: Blueprint;
  readonly partner: Blueprint;
  readonly hostPort: string;
  readonly partnerPort: string;
  /** Gap between the two faces (m). */
  readonly gapM?: number;
  /** Closing speed along the host port's facing (m/s). */
  readonly closingMS?: number;
  /** Sideways speed across it (m/s). */
  readonly slipMS?: number;
  /** Partner turned this much away from facing straight (rad). */
  readonly askewRad?: number;
  /** Turn rates of the two (rad/s). */
  readonly hostRateRadS?: number;
  readonly partnerRateRadS?: number;
}

const BASE = { x: 0, y: 7.4e6 };

/**
 * The host (flown, nose along +x, at rest) and the partner placed so that
 * their chosen ports' faces are `gapM` apart and facing each other, the
 * partner closing at `closingMS`. SAS off on both.
 */
export function approach(sim: SimContext, setup: Approach): WorldState {
  const { gapM = 0.2, closingMS = 0.3, slipMS = 0, askewRad = 0, hostRateRadS = 0, partnerRateRadS = 0 } = setup;
  const dir: Record<PortFacing, { x: number; y: number }> = { up: { x: 1, y: 0 }, down: { x: -1, y: 0 }, left: { x: 0, y: 1 }, right: { x: 0, y: -1 } };
  const portOf = (blueprint: Blueprint, id: string) => {
    const assembly = vesselAssembly({ blueprint, docked: [] }, sim.catalog);
    // Placed as spawned: with full tanks.
    const props = massProps(assembly, fullPropellant(assembly));
    const port = openPorts(assembly).find(({ part }) => part.instanceId === id)!;
    const face = faceCentre(port.part, port.facing);
    return { offset: { x: face.alongM - props.comM, y: face.acrossM - props.comAcrossM }, facing: dir[port.facing] };
  };
  const rotate = (v: { x: number; y: number }, angle: number) => ({ x: v.x * Math.cos(angle) - v.y * Math.sin(angle), y: v.x * Math.sin(angle) + v.y * Math.cos(angle) });
  const hostPort = portOf(setup.host, setup.hostPort);
  const partnerPort = portOf(setup.partner, setup.partnerPort);
  // The partner turned so its port faces the host's: same way up, or turned end for end.
  const facingHost = { x: -hostPort.facing.x, y: -hostPort.facing.y };
  const sameWay = partnerPort.facing.x * facingHost.x + partnerPort.facing.y * facingHost.y > 0;
  const partnerAngle = (sameWay ? 0 : Math.PI) + askewRad;
  const hostFace = { x: BASE.x + hostPort.offset.x, y: BASE.y + hostPort.offset.y };
  const partnerFace = { x: hostFace.x + hostPort.facing.x * gapM, y: hostFace.y + hostPort.facing.y * gapM };
  const partnerOffset = rotate(partnerPort.offset, partnerAngle);
  const partnerR = { x: partnerFace.x - partnerOffset.x, y: partnerFace.y - partnerOffset.y };
  const across = { x: -hostPort.facing.y, y: hostPort.facing.x };
  const partnerV = { x: -hostPort.facing.x * closingMS + across.x * slipMS, y: -hostPort.facing.y * closingMS + across.y * slipMS };
  const first = spawnInFlight(emptyWorld(), setup.partner, 'cradle', { r: partnerR, v: partnerV }, partnerAngle, sim).world;
  const both = spawnInFlight(first, setup.host, 'cradle', { r: BASE, v: { x: 0, y: 0 } }, 0, sim).world;
  return {
    ...both,
    vessels: both.vessels.map((vessel, index) => ({ ...vessel, sasMode: 'off' as const, angularRateRadS: index === 0 ? partnerRateRadS : hostRateRadS })),
  };
}
