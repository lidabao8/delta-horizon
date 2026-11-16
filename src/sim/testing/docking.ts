import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';
import type { SimContext } from '../world/context';
import { spawnInFlight } from '../world/spawn';
import { DOCK_SEPARATOR, emptyWorld, type DockedPartner, type PartnerState, type VesselState, type WorldState } from '../world/state';

/** Test support for docking (Milestone 7b): small craft with ports. */

/**
 * A tug: a docking port on top of the capsule, a tank, the lander engine, a
 * mirrored pair of RCS blocks on the tank, and (when `sidePort`) a side port
 * on the tank's left.
 */
export function tug({ name = 'Tug', sidePort = false, tankLengthM = 2 } = {}): Blueprint {
  return parseBlueprint(
    {
      formatVersion: 2,
      name,
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: tankLengthM }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: tankLengthM / 2 } },
        { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: tankLengthM / 2 } },
        ...(sidePort ? [{ id: 'side-port', partId: 'side-docking-port', attachedTo: { instanceId: 'tank', node: 'left' as const, alongM: tankLengthM / 3 } }] : []),
      ],
    },
    name.toLowerCase(),
  );
}

/**
 * A tanker with no engine: a capsule, a big tank, and a docking port at its
 * bottom (facing down), so a tug can dock nose to tail with it.
 */
export function tanker({ name = 'Tanker' } = {}): Blueprint {
  return parseBlueprint(
    {
      formatVersion: 2,
      name,
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'tank', node: 'bottom' } },
      ],
    },
    name.toLowerCase(),
  );
}

/** What a vessel keeps of its own as a docked partner. */
export function asPartner(vessel: VesselState): PartnerState {
  const { propellant: _p, bodyId: _b, motion: _m, angleRad: _a, angularRateRadS: _r, throttle: _t, steer: _s, translate: _tr, legs: _l, parachute: _c, ...rest } = vessel;
  return rest;
}

/** A low circular orbit around Cradle, as a state at the top of it. */
export const LOW_ORBIT = { r: { x: 0, y: 7.4e6 }, v: { x: -2300, y: 0 } } as const;

/**
 * Two vessels docked by hand (as format 9 stores them), flown as one: the
 * first design is the host and is flown; the second is docked to it at the
 * given ports, carrying its propellant into the host's list. Engines lit on
 * both (each at its first stage) when `lit`.
 */
export function dockedByHand(
  sim: SimContext,
  host: Blueprint,
  partner: Blueprint,
  { hostPortId = 'port', portId = 'port', lit = false }: { hostPortId?: string; portId?: string; lit?: boolean } = {},
): WorldState {
  const first = spawnInFlight(emptyWorld(), partner, 'cradle', LOW_ORBIT, Math.PI, sim, lit).world;
  const both = spawnInFlight(first, host, 'cradle', LOW_ORBIT, Math.PI, sim, lit).world;
  const partnerVessel = both.vessels[0]!;
  const hostVessel = both.vessels[1]!;
  const dock: DockedPartner = { dockId: 'd1', hostPortId, portId, partner: asPartner(partnerVessel) };
  const prefixed = Object.fromEntries(Object.entries(partnerVessel.propellant).map(([id, kg]) => [`d1${DOCK_SEPARATOR}${id}`, kg]));
  const merged: VesselState = { ...hostVessel, propellant: { ...hostVessel.propellant, ...prefixed }, docked: [dock] };
  return { ...both, vessels: [merged] };
}
