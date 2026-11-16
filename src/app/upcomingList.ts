import type { SimContext } from '../sim/world/context';
import type { VesselState, WorldState } from '../sim/world/state';
import { vesselUpcomingSearch, type UpcomingEvent } from '../sim/world/upcoming';

/**
 * The upcoming events of every flight, kept between frames (Milestone 7 step
 * A8). A vessel on rails is searched again only when its orbit changes (a new
 * motion object) or the search's horizon has passed (as rails warp searches
 * again there); one in physics at most a few times a second. The search is
 * the sim's own, read only.
 */
export class UpcomingList {
  private readonly onRails = new WeakMap<object, { events: UpcomingEvent[]; untilS: number }>();
  private readonly inPhysics = new Map<string, { atMs: number; events: UpcomingEvent[] }>();

  constructor(
    private readonly sim: SimContext,
    private readonly refreshMs = 400,
    /** The search; a test may count calls. */
    private readonly search: typeof vesselUpcomingSearch = vesselUpcomingSearch,
  ) {}

  /** Every non-debris vessel's events still ahead, soonest first. */
  events(world: WorldState, nowMs: number): UpcomingEvent[] {
    const all: UpcomingEvent[] = [];
    for (const vessel of world.vessels) {
      if (vessel.isDebris) continue;
      for (const event of this.of(vessel, world, nowMs)) if (event.atS > world.timeS) all.push(event);
    }
    return all.sort((a, b) => a.atS - b.atS);
  }

  private of(vessel: VesselState, world: WorldState, nowMs: number): UpcomingEvent[] {
    if (vessel.motion.kind === 'landed') return [];
    // A node's burn time moves as the node is edited, so a vessel with nodes is keyed on them too.
    if (vessel.motion.kind === 'rails' && vessel.nodes.length === 0) {
      let known = this.onRails.get(vessel.motion);
      if (!known || world.timeS >= known.untilS) {
        known = this.search(vessel, world.timeS, this.sim);
        this.onRails.set(vessel.motion, known);
      }
      return known.events;
    }
    const known = this.inPhysics.get(vessel.id);
    if (known && nowMs - known.atMs < this.refreshMs) return known.events;
    const events = this.search(vessel, world.timeS, this.sim).events;
    this.inPhysics.set(vessel.id, { atMs: nowMs, events });
    return events;
  }
}
