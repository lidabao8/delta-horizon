import { DOCK_SEPARATOR, type DockedPartner, type PartnerState, type VesselState } from './state';

/**
 * Joining two vessels' records into one docked vessel (Milestone 7b). Only
 * the records: where the merged vessel is and how it moves is the caller's
 * (capture, step B4, works that out with momentum conserved).
 */

/** What a vessel keeps of its own as a docked partner. */
export function asPartner(vessel: VesselState): PartnerState {
  const { propellant: _p, bodyId: _b, motion: _m, angleRad: _a, angularRateRadS: _r, throttle: _t, steer: _s, translate: _tr, legs: _l, parachute: _c, ...rest } = vessel;
  return rest;
}

/** The first free dock id of a vessel: `d1`, then `d2`, … */
export function nextDockId(vessel: Pick<VesselState, 'docked'>): string {
  for (let n = 1; ; n += 1) {
    const id = `d${n}`;
    if (!vessel.docked.some((dock) => dock.dockId === id)) return id;
  }
}

/**
 * The host's record with `partner` docked at `hostPortId` (the host's port,
 * by its merged id) by the partner's port `portId` (by the partner's merged
 * id). The partner's propellant joins the host's under the new dock's prefix.
 * Motion, attitude and the controls stay the host's.
 */
export function joinRecords(host: VesselState, partner: VesselState, hostPortId: string, portId: string): VesselState {
  const dockId = nextDockId(host);
  const dock: DockedPartner = { dockId, hostPortId, portId, partner: asPartner(partner) };
  const prefixed = Object.fromEntries(Object.entries(partner.propellant).map(([id, kg]) => [`${dockId}${DOCK_SEPARATOR}${id}`, kg]));
  return { ...host, propellant: { ...host.propellant, ...prefixed }, docked: [...host.docked, dock] };
}
