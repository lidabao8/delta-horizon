/**
 * Parts researched but not yet used in a design (2026-12-01), per game, so the builder's parts list can mark them new.
 * A per-browser convenience kept in localStorage (not in the save): when storage is unavailable the marks simply do not
 * persist.
 */

const key = (gameId: string): string => `dh-new-parts-${gameId}`;

export function loadNewParts(gameId: string): string[] {
  try {
    const raw = localStorage.getItem(key(gameId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveNewParts(gameId: string, ids: readonly string[]): void {
  try {
    if (ids.length === 0) localStorage.removeItem(key(gameId));
    else localStorage.setItem(key(gameId), JSON.stringify(ids));
  } catch {
    // Storage blocked: the marks last until the page reloads.
  }
}

/** The list with `added` put in and `used` taken out; the same array when nothing changes. */
export function updatedNewParts(list: readonly string[], added: readonly string[], used: ReadonlySet<string>): readonly string[] {
  const next = [...new Set([...list, ...added])].filter((id) => !used.has(id));
  return next.length === list.length && next.every((id, i) => id === list[i]) ? list : next;
}
