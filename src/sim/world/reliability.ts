import type { GameRules } from '../career/rules';
import { vesselAssembly } from '../vessel/merged';
import { engineStatus, partOwner } from './advanceVessel';
import type { SimContext } from './context';
import type { SimEvent } from './events';
import type { VesselState } from './state';

/**
 * Engine reliability (2026-11-30): off unless the game's rules switch it on. A failed engine is switched off (the same
 * state as the player's "Switch off" in its menu): the player can switch it on again to try once more, which always lights.
 * Nothing here is random in the sense of the sim's state: a roll is a hash of what is being rolled for, so the same world
 * always fails the same way.
 */

/** A number in [0, 1) that depends only on `seed` (FNV-1a over its characters). */
export function roll(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0) / 4294967296;
}

/** Of the engines a press lights, those that fail to: each fails with the rules' ignition chance. */
export function failedIgnitions(vesselId: string, engineIds: readonly string[], stage: number, rules: Pick<GameRules, 'ignitionFailureChance'>): string[] {
  const chance = rules.ignitionFailureChance ?? 0;
  if (chance <= 0) return [];
  return engineIds.filter((id) => roll(`${vesselId}/${id}/ignite/${stage}`) < chance);
}

/**
 * A step of random shutdowns: each burning engine of the vessel's own shuts down with probability rate × step. Returns the
 * vessel (switched-off engines added) and the events, or the vessel as it was.
 */
export function shutdowns(vessel: VesselState, timeS: number, dtS: number, rules: Pick<GameRules, 'engineShutdownPerHour'>, sim: SimContext): { vessel: VesselState; events: SimEvent[] } {
  const perHour = rules.engineShutdownPerHour ?? 0;
  if (perHour <= 0 || vessel.isDebris || vessel.motion.kind !== 'physics' || vessel.throttle <= 0) return { vessel, events: [] };
  const assembly = vesselAssembly(vessel, sim.catalog);
  const burning = engineStatus(vessel, assembly).burningEngines;
  if (burning.length === 0) return { vessel, events: [] };
  const probability = (perHour / 3600) * dtS;
  const step = Math.round(timeS / dtS);
  const failed = burning.filter(({ engine }) => partOwner(vessel, engine.part.instanceId)?.holder === vessel && roll(`${vessel.id}/${engine.part.instanceId}/shutdown/${step}`) < probability).map(({ engine }) => engine.part.instanceId);
  if (failed.length === 0) return { vessel, events: [] };
  return {
    vessel: { ...vessel, disabledEngines: [...new Set([...vessel.disabledEngines, ...failed])] },
    events: failed.map((partId): SimEvent => ({ type: 'engineFailed', timeS, vesselId: vessel.id, partId, cause: 'shutdown' })),
  };
}
