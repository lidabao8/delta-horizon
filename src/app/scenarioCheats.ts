import type { WorldState } from '../sim/world/state';

/** The sandbox cheats a dev scenario carries over from the game that loads it. */
const CARRIED_CHEATS = ['infinitePropellant', 'noCrashDamage'] as const;

/**
 * A dev scenario builds a fresh world with its own rules, so the game's sandbox cheats would be lost when one is loaded (2026-12-17,
 * the user: the infinite fuel toggle "dosent work for the test scenarios"; 2026-12-19, the same for no crash damage). The scenario
 * keeps its own rules, and each cheat stays on if the game had it on. A scenario that turns a cheat on itself (the relativity ones turn
 * on infinite propellant) keeps it either way.
 */
export function withGameCheats(scenario: WorldState, game: WorldState): WorldState {
  const missing = CARRIED_CHEATS.filter((cheat) => game.rules[cheat] === true && scenario.rules[cheat] !== true);
  if (missing.length === 0) return scenario;
  const added = Object.fromEntries(missing.map((cheat) => [cheat, true as const]));
  return { ...scenario, rules: { ...scenario.rules, ...added } };
}
