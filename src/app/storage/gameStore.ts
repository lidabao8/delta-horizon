import type { Catalog } from '../../sim/data/catalog';
import { DataError } from '../../sim/data/errors';
import { deserializeSave, serializeSave, type SaveContents, type SaveFile } from '../../sim/save/game';
import { GAME_STORE, SAVE_STORE, deleteRecord, getAllRecords, getRecord, putRecord } from './db';

/** A named game: a world the player returns to, with its own saves. */
export interface GameRecord {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly lastPlayedAt: number;
  /** 2026-12-16: which kind of game it is, kept from its saves (absent on a game with no saves, or from before). */
  readonly mode?: GameMode;
}

/** The three kinds of game, as the load screen names them. */
export type GameMode = 'career' | 'science' | 'sandbox';

/** A world's kind of game: no career is a sandbox; a career under Science rules is a science game. */
export function gameModeOf(world: { readonly career?: unknown; readonly rules?: { readonly scienceMode?: boolean } }): GameMode {
  if (world.career == null) return 'sandbox';
  return world.rules?.scienceMode ? 'science' : 'career';
}

/** A name not taken by any of `taken`: the name itself, or with " (2)", " (3)" ... after it (2026-12-16). */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.trim().toLowerCase()));
  if (!used.has(name.trim().toLowerCase())) return name;
  for (let n = 2; ; n += 1) {
    const candidate = `${name} (${n})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** A game keeps its newest three autosaves (Milestone UX), one quicksave and any number of named manual saves. */
export type SaveSlot = 'auto' | 'quick' | 'manual';

/** A save as the load screen lists it, without its contents. */
export interface SaveSummary {
  readonly id: string;
  readonly gameId: string;
  readonly slot: SaveSlot;
  readonly name: string;
  /** Milliseconds since 1970. */
  readonly savedAt: number;
  /** The game date in the save, in seconds. */
  readonly gameTimeS: number;
  readonly flightCount: number;
}

interface SaveRecord extends SaveSummary {
  readonly file: SaveFile;
}

const GAME_EXPORT_KIND = 'delta-horizon-game';

/** A whole game as an exported file: its name and every save. */
interface GameExport {
  readonly kind: typeof GAME_EXPORT_KIND;
  readonly formatVersion: 1;
  readonly name: string;
  readonly saves: readonly { readonly slot: SaveSlot; readonly name: string; readonly savedAt: number; readonly file: SaveFile }[];
}

const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;

const SLOT_NAMES: Readonly<Record<Exclude<SaveSlot, 'manual'>, string>> = { auto: 'Autosave', quick: 'Quicksave' };

/** How many autosaves a game keeps (Milestone UX): each autosave is a new record, and the oldest beyond these is deleted. */
export const AUTOSAVES_KEPT = 3;

/** Save games in browser storage. A corrupt save fails to load on its own; it never affects the others. */
export class GameStore {
  constructor(private readonly catalog: Catalog) {}

  /** Every game, most recently played first. */
  async listGames(): Promise<GameRecord[]> {
    const games = await getAllRecords<GameRecord>(GAME_STORE);
    // A game from before modes were kept takes its mode from its newest save, once, and keeps it.
    const missing = games.filter((game) => !game.mode);
    if (missing.length > 0) {
      const saves = await getAllRecords<SaveRecord>(SAVE_STORE);
      for (const [index, game] of games.entries()) {
        if (game.mode) continue;
        const newest = saves.filter((save) => save.gameId === game.id).sort((a, b) => b.savedAt - a.savedAt)[0];
        const world = (newest?.file as { world?: { career?: unknown; rules?: { scienceMode?: boolean } } } | undefined)?.world;
        if (!world) continue;
        const withMode: GameRecord = { ...game, mode: gameModeOf(world) };
        await putRecord(GAME_STORE, withMode);
        games[index] = withMode;
      }
    }
    return games.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  }

  async createGame(name: string, mode?: GameMode): Promise<GameRecord> {
    const now = Date.now();
    const taken = (await getAllRecords<GameRecord>(GAME_STORE)).map((game) => game.name);
    const game: GameRecord = { id: newId('game'), name: uniqueName(name.trim() || 'New game', taken), createdAt: now, lastPlayedAt: now, ...(mode ? { mode } : {}) };
    await putRecord(GAME_STORE, game);
    return game;
  }

  /** Deletes a game and all of its saves. */
  async deleteGame(gameId: string): Promise<void> {
    for (const save of await this.listSaves(gameId)) await deleteRecord(SAVE_STORE, save.id);
    await deleteRecord(GAME_STORE, gameId);
  }

  /** A game's saves, newest first. */
  async listSaves(gameId: string): Promise<SaveSummary[]> {
    const records = await getAllRecords<SaveRecord>(SAVE_STORE);
    return records
      .filter((record) => record.gameId === gameId)
      .map(({ file: _file, ...summary }) => summary)
      .sort((a, b) => b.savedAt - a.savedAt);
  }

  /**
   * Writes a save. The quicksave has one slot, which is replaced; autosaves rotate, the newest three kept (an autosave from
   * before, under the old single id, counts as one of them); a manual save replaces an earlier one of the same name.
   */
  async write(gameId: string, slot: SaveSlot, name: string, contents: SaveContents): Promise<SaveSummary> {
    const label = slot === 'manual' ? name.trim() || 'Save' : SLOT_NAMES[slot];
    if (slot === 'auto') {
      const autos = (await this.listSaves(gameId)).filter((save) => save.slot === 'auto');
      // Newest first: keep room for the one being written.
      for (const old of autos.slice(AUTOSAVES_KEPT - 1)) await deleteRecord(SAVE_STORE, old.id);
    }
    const record: SaveRecord = {
      id: slot === 'manual' ? `${gameId}/manual/${label}` : slot === 'auto' ? `${gameId}/auto/${newId('a')}` : `${gameId}/${slot}`,
      gameId,
      slot,
      name: label,
      savedAt: Date.now(),
      gameTimeS: contents.world.timeS,
      flightCount: contents.world.vessels.filter((vessel) => !vessel.isDebris).length,
      file: serializeSave(contents, this.catalog),
    };
    await putRecord(SAVE_STORE, record);
    const game = await getRecord<GameRecord>(GAME_STORE, gameId);
    if (game) await putRecord(GAME_STORE, { ...game, lastPlayedAt: record.savedAt, mode: gameModeOf(contents.world) });
    const { file: _file, ...summary } = record;
    return summary;
  }

  /** Reads and validates a save. Throws a DataError with a readable message if it is corrupt. */
  async read(saveId: string): Promise<SaveContents> {
    const record = await getRecord<SaveRecord>(SAVE_STORE, saveId);
    if (!record) throw new Error('That save no longer exists.');
    return deserializeSave(record.file, this.catalog, `the save "${record.name}"`);
  }

  deleteSave(saveId: string): Promise<unknown> {
    return deleteRecord(SAVE_STORE, saveId);
  }

  /** A game and all of its saves as one object, ready to be written to a file. */
  async exportGame(gameId: string): Promise<{ fileName: string; data: unknown }> {
    const game = await getRecord<GameRecord>(GAME_STORE, gameId);
    if (!game) throw new Error('That game no longer exists.');
    const records = (await getAllRecords<SaveRecord>(SAVE_STORE)).filter((record) => record.gameId === gameId);
    const data: GameExport = {
      kind: GAME_EXPORT_KIND,
      formatVersion: 1,
      name: game.name,
      saves: records.map(({ slot, name, savedAt, file }) => ({ slot, name, savedAt, file })),
    };
    return { fileName: `${game.name.replace(/[^\w -]+/g, '').trim() || 'game'}.deltahorizon.json`, data };
  }

  /**
   * Imports a game from an exported file as a new game. Every save in it is
   * validated first; if any is corrupt, nothing is imported.
   */
  async importGame(raw: unknown, source: string): Promise<GameRecord> {
    const file = raw as Partial<GameExport> | null;
    if (!file || typeof file !== 'object' || file.kind !== GAME_EXPORT_KIND || !Array.isArray(file.saves)) {
      throw new DataError(source, ['this is not an exported Delta Horizon game']);
    }
    const checked = file.saves.map((save, index) => ({
      save,
      contents: deserializeSave(save?.file, this.catalog, `${source}, save ${index + 1}`),
    }));
    const game = await this.createGame(typeof file.name === 'string' ? file.name : 'Imported game');
    for (const { save, contents } of checked) {
      const slot: SaveSlot = save.slot === 'auto' || save.slot === 'quick' ? save.slot : 'manual';
      await this.write(game.id, slot, String(save.name ?? 'Save'), contents);
    }
    return game;
  }
}
