import type { GameMode, GameRecord } from '../app/storage/gameStore';

/** The load screen's names for the kinds of game (2026-12-16). */
export const MODE_NAMES: Readonly<Record<GameMode, string>> = { career: 'Career', science: 'Science', sandbox: 'Sandbox' };

/**
 * Each game's name as the load screen shows it: games sharing a name (from before new games got a unique one) are told
 * apart by number, oldest first: "Apollo", "Apollo (2)", ... A name already unique is shown as it is.
 */
export function numberedNames(games: readonly Pick<GameRecord, 'id' | 'name' | 'createdAt'>[]): Map<string, string> {
  const groups = new Map<string, Pick<GameRecord, 'id' | 'name' | 'createdAt'>[]>();
  for (const game of games) {
    const key = game.name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), game]);
  }
  const out = new Map<string, string>();
  for (const group of groups.values()) {
    const byAge = [...group].sort((a, b) => a.createdAt - b.createdAt);
    byAge.forEach((game, index) => out.set(game.id, index === 0 || group.length === 1 ? game.name : `${game.name} (${index + 1})`));
  }
  return out;
}
