import { nextStageToFire } from '../vessel/staging';
import { DOCK_SEPARATOR, type VesselState } from './state';

/**
 * Staging of a docked vessel (Milestone 7b). Each owner (the vessel itself,
 * each partner) keeps its own stage numbers and its own counter. The stage
 * key fires the vessel's own next stage while it has one, then each
 * partner's, in dock order. A vessel with nothing docked stages as always.
 */

/** Whose stage the next press fires, the stage, and the prefix of that owner's parts; null with nothing left. */
export interface NextStageOwner {
  /** '' for the vessel's own parts, `d1/` for a partner's. */
  readonly prefix: string;
  /** The owner's record id: the vessel's, or the partner's. */
  readonly ownerId: string;
  readonly holder: Pick<VesselState, 'blueprint' | 'nextStage'>;
  readonly stage: number;
}

export function nextStageOwner(vessel: VesselState): NextStageOwner | null {
  if (vessel.isDebris) return null;
  const own = nextStageToFire(vessel.blueprint, vessel.nextStage);
  if (own !== null) return { prefix: '', ownerId: vessel.id, holder: vessel, stage: own };
  for (const dock of vessel.docked) {
    const stage = nextStageToFire(dock.partner.blueprint, dock.partner.nextStage);
    if (stage !== null) return { prefix: `${dock.dockId}${DOCK_SEPARATOR}`, ownerId: dock.partner.id, holder: dock.partner, stage };
  }
  return null;
}

/** The vessel with that owner's counter moved past `stage`. */
export function advanceOwner(vessel: VesselState, owner: NextStageOwner): VesselState {
  if (owner.prefix === '') return { ...vessel, nextStage: owner.stage + 1 };
  return {
    ...vessel,
    docked: vessel.docked.map((dock) => (dock.partner.id === owner.ownerId ? { ...dock, partner: { ...dock.partner, nextStage: owner.stage + 1 } } : dock)),
  };
}

/** The prefix of an owner's parts in the vessel now (it may have changed after a split), or null if it has left. */
export function prefixOfOwner(vessel: VesselState, ownerId: string): string | null {
  if (vessel.id === ownerId) return '';
  const dock = vessel.docked.find((candidate) => candidate.partner.id === ownerId);
  return dock ? `${dock.dockId}${DOCK_SEPARATOR}` : null;
}

/** Whether a part of the merged vessel (by merged id) is one of an owner's (by its prefix), not one of a later partner's. */
export const ownedBy = (mergedId: string, prefix: string): boolean =>
  mergedId.startsWith(prefix) && !mergedId.slice(prefix.length).includes(DOCK_SEPARATOR);
