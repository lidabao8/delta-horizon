import type { SimEvent } from '../sim/world/events';

/**
 * Landings on legs with shock struts (2026-12-12) come in two events: `touchdown` when a foot meets the ground, and `landed` (with
 * `settled`) once the vessel has come to rest, at a speed of nearly nothing. The player is told the touchdown's speed, so this keeps
 * the hardest touchdown of each vessel since it last left the ground and puts it on its `landed` event for the messages and the
 * landed screen. Only what is shown changes; the sim's events are left as they are.
 */
export class TouchdownSpeeds {
  private readonly hardest = new Map<string, { readonly descentSpeedMS: number; readonly horizontalSpeedMS: number }>();

  /** The events as the player is told them. */
  shown(events: readonly SimEvent[]): SimEvent[] {
    return events.map((event) => {
      switch (event.type) {
        case 'touchdown': {
          const before = this.hardest.get(event.vesselId);
          if (!before || event.descentSpeedMS > before.descentSpeedMS) this.hardest.set(event.vesselId, { descentSpeedMS: event.descentSpeedMS, horizontalSpeedMS: event.horizontalSpeedMS });
          return event;
        }
        case 'liftoff':
        case 'destroyed':
          this.hardest.delete(event.vesselId);
          return event;
        case 'landed': {
          const touch = this.hardest.get(event.vesselId);
          this.hardest.delete(event.vesselId);
          return event.settled && touch ? { ...event, ...touch } : event;
        }
        default:
          return event;
      }
    });
  }
}
