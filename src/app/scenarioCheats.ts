import type { WorldState } from '../sim/world/state';

/**
 * A dev scenario builds a fresh world with its own rules, so the game's sandbox cheat would be lost when one is loaded (2026-12-17,
 * the user: the infinite fuel toggle "dosent work for the test scenarios"). The scenario keeps its own rules, and infinite propellant
 * stays on if the game had it on. A scenario that turns it on itself (the relativity ones) keeps it either way.
 */
export function withGameCheats(scenario: WorldState, game: WorldState): WorldState {
  if (game.rules.infinitePropellant !== true || scenario.rules.infinitePropellant === true) return scenario;
  return { ...scenario, rules: { ...scenario.rules, infinitePropellant: true } };
}
