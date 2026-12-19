import type { SimEvent } from '../sim/world/events';

/** The one-shot sounds the game can play. */
export type SoundId =
  | 'ignition'
  | 'stage'
  | 'parachute'
  | 'parachuteTorn'
  | 'crush'
  | 'inflate'
  | 'touchdown'
  | 'explosion'
  | 'distantExplosion'
  /** Milestone A: a trap letting its antimatter go (a sharp white crack, then a long deep roll). */
  | 'annihilation'
  | 'warning'
  | 'denied'
  | 'chime'
  | 'click';

/** A sound to play, with how strongly (0 to 1). */
export interface SoundCue {
  readonly id: SoundId;
  readonly intensity: number;
}

/** Touchdowns slower than this are a vessel settling onto the ground, not a landing worth a sound. */
const SILENT_TOUCHDOWN_MS = 0.5;
/** A touchdown at this speed gets the full thud. */
const HARD_TOUCHDOWN_MS = 12;

const cue = (id: SoundId, intensity = 1): SoundCue => ({ id, intensity });

function cueFor(event: SimEvent, active: boolean, inFlightView: boolean): SoundCue | null {
  switch (event.type) {
    case 'engineIgnited':
      return active ? cue('ignition') : null;
    case 'stageSeparated':
      return active ? cue('stage') : null;
    case 'parachuteArmed':
      return active ? cue('click') : null;
    case 'docked':
      return active ? cue('touchdown', 0.5) : null;
    case 'undocked':
      return active ? cue('stage', 0.5) : null;
    case 'fusionIgnited':
      return active ? cue('stage', 0.6) : null;
    case 'fusionShutDown':
      return active ? cue('click') : null;
    case 'legsMoving':
      return active ? cue('click') : null;
    case 'legsRefused':
    case 'inflateRefused':
    case 'fusionIgnitionRefused':
    case 'experimentRefused':
      return active ? cue('denied') : null;
    case 'tankInflated':
      return active ? cue('inflate') : null;
    case 'parachuteDeployed':
      return active ? cue('parachute') : null;
    case 'parachuteDestroyed':
      return active ? cue('parachuteTorn') : null;
    case 'partLost':
      // 2026-12-13: a part crushed by a gas giant's air groans and crumples, then the warning.
      if (event.cause === 'pressure') return active ? cue('crush') : inFlightView ? cue('crush', 0.4) : null;
      return active ? cue('warning', 0.9) : null;
    case 'engineFailed':
    case 'dustShieldWorn':
      return active ? cue('warning', 0.9) : null;
    case 'landed':
    case 'touchdown':
      if (!active || event.descentSpeedMS < SILENT_TOUCHDOWN_MS) return null;
      return cue('touchdown', Math.min(1, 0.3 + event.descentSpeedMS / HARD_TOUCHDOWN_MS));
    case 'productionStopped':
      if (!active) return null;
      return event.reason === 'noStartCharge' ? cue('denied') : cue('warning', 0.6);
    case 'trapFailed':
      // Milestone A (A10): its own sound, heard from the flight view; louder for a bigger blast (a gram is about 1 km).
      return active || inFlightView ? cue('annihilation', Math.min(1, 0.5 + event.radiusM / 20_000)) : null;
    case 'destroyed':
      if (active) return cue('explosion');
      // Debris is only heard when it can be seen go.
      return inFlightView ? cue('distantExplosion', 0.5) : null;
    case 'engineBurnout':
      return active ? cue('warning', 0.6) : null;
    case 'warpStopped':
      return warpStoppedCue(event.reason);
    case 'warpRefused':
    case 'targetRefused':
      return cue('denied');
    case 'lostUnattended':
      return cue('warning', 0.6);
    case 'soiChanged':
    case 'nodeCompleted':
    case 'nodeRefused':
    case 'burnProgramEnded':
    case 'burnPlanStep':
    case 'firstLanding':
    case 'milestoneReached':
      return active ? cue('chime') : null;
    case 'experimentDone':
    case 'resultSent':
    case 'recoveryPaid':
      return active ? cue('click') : null;
    case 'liftoff':
    case 'debrisRemoved':
    case 'vesselSwitched':
    case 'vesselRecovered':
    case 'flightEnded':
      return null;
  }
}

/**
 * The sounds for one step's events. Each sound plays at most once per step
 * (at the strongest intensity asked for), so a burst of events such as a
 * stage separating and the next engine lighting does not stack up.
 * A torn parachute also sounds the warning.
 */
export function cuesForEvents(
  events: readonly SimEvent[],
  activeVesselId: string | null,
  inFlightView: boolean,
): SoundCue[] {
  const strongest = new Map<SoundId, number>();
  const add = (next: SoundCue): void => {
    strongest.set(next.id, Math.max(strongest.get(next.id) ?? 0, next.intensity));
  };
  for (const event of events) {
    const found = cueFor(event, event.vesselId === activeVesselId, inFlightView);
    if (!found) continue;
    add(found);
    if (found.id === 'parachuteTorn') add(cue('warning'));
  }
  // A stage separating lights the next engine in the same step; the bang says enough.
  if (strongest.has('stage')) strongest.delete('ignition');
  return [...strongest].map(([id, intensity]) => ({ id, intensity }));
}

/** A warning for what needs attention now (air, ground); a chime for an arrival. Every reason has its sound. */
export function warpStoppedCue(reason: Extract<SimEvent, { type: 'warpStopped' }>['reason']): SoundCue {
  switch (reason) {
    case 'atmosphere':
    case 'impact':
    case 'heat':
    case 'ground':
    case 'trapPower':
    case 'dust':
    case 'partLost':
      return cue('warning');
    case 'maneuver':
    case 'target':
    case 'soiChanged':
    case 'engines':
    case 'parachute':
    case 'program':
    case 'flip':
    case 'starSystem':
      return cue('chime');
  }
}
