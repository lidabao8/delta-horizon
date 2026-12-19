import { getBody } from '../bodies/system';
import { massParts } from '../vessel/assemble';
import { vesselAssembly } from '../vessel/merged';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import { toRails } from './rails';
import { splitVessel } from './split';
import { DOCK_SEPARATOR, type VesselState, type WorldState } from './state';

/**
 * 2026-12-19 (interstellar plan check): a part lost on a vessel that is not flown, at `timeS`, as the flight step loses one
 * (`advanceVessel`'s `lose` and the step's split): an overlay just goes; the root part, or a docked partner's overlay, takes the
 * vessel; any other part leaves with what hangs beyond it as a piece of its own. The pieces go on rails at `timeS`.
 *
 * Returns the vessels that replace `vessel` (none when it is destroyed), the world's next vessel number and the events.
 */
export function loseBackgroundPart(
  world: WorldState,
  vessel: VesselState,
  partId: string,
  timeS: number,
  cause: 'heat' | 'dust',
  sim: SimContext,
): { readonly vessels: readonly VesselState[]; readonly nextVesselNumber: number; readonly events: readonly SimEvent[] } {
  const assembly = vesselAssembly(vessel, sim.catalog);
  const part = massParts(assembly).find((candidate) => candidate.instanceId === partId);
  const body = getBody(sim.bodies, vessel.bodyId);
  const destroyed = (): { vessels: VesselState[]; nextVesselNumber: number; events: SimEvent[] } => ({
    vessels: [],
    nextVesselNumber: world.nextVesselNumber,
    events: [{ type: 'destroyed', timeS, vesselId: vessel.id, vesselName: vessel.name, isDebris: vessel.isDebris, bodyId: body.id, longitudeRad: 0, cause, descentSpeedMS: 0, horizontalSpeedMS: 0, tiltRad: 0 }],
  });
  if (!part) return destroyed();
  const surface = part.def.overlay || part.column === -2;
  const docked = partId.includes(DOCK_SEPARATOR);
  if ((surface && docked) || (!surface && part.parentId === null)) return destroyed();
  const lost: SimEvent = { type: 'partLost', timeS, vesselId: vessel.id, vesselName: vessel.name, partName: part.def.name, partId, cause };
  if (surface) {
    const blueprint = { ...vessel.blueprint, parts: vessel.blueprint.parts.filter((instance) => instance.id !== partId) };
    return { vessels: [{ ...vessel, blueprint }], nextVesselNumber: world.nextVesselNumber, events: [lost] };
  }
  const split = splitVessel({ ...world, timeS, vessels: [vessel] }, vessel, { decouplerIds: [partId] }, [], sim);
  return { vessels: split.pieces.map((piece) => toRails(piece, timeS)), nextVesselNumber: split.world.nextVesselNumber, events: [lost, ...split.events] };
}
