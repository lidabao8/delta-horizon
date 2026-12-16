import { withStoredPlaces } from '../../sim/vessel/placement';
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DataError } from '../../sim/data/errors';
import { starterRocket, testCatalog } from '../../sim/testing/catalog';
import { testSim } from '../../sim/testing/sim';
import { resizeTank, renameDesign } from '../../sim/vessel/builder';
import { findScenario } from '../../sim/world/scenarios';
import { emptyWorld } from '../../sim/world/state';
import { SAVE_STORE, getRecord, putRecord } from './db';
import { DesignLibrary, STARTER_ID } from './designLibrary';
import { GameStore } from './gameStore';

const catalog = testCatalog();
const sim = testSim();
const orbit = () => ({ world: findScenario('low-orbit').build(sim, starterRocket()), revertToLaunch: null, revertToBuilder: null });
const pad = () => {
  const world = findScenario('pad').build(sim, starterRocket());
  return { world, revertToLaunch: world, revertToBuilder: emptyWorld() };
};

describe('GameStore', () => {
  it('keeps several named games, most recently played first', async () => {
    const store = new GameStore(catalog);
    const first = await store.createGame('  Alpha  ');
    const second = await store.createGame('');
    expect(first.name).toBe('Alpha');
    expect(second.name).toBe('New game');
    await store.write(first.id, 'auto', '', orbit());
    const games = await store.listGames();
    expect(games.map((game) => game.id).slice(0, 2)).toEqual([first.id, second.id]);
  });

  it('keeps up to three autosaves (Milestone UX), one quicksave and any number of named saves per game', async () => {
    const store = new GameStore(catalog);
    const game = await store.createGame('Slots');
    await store.write(game.id, 'auto', 'ignored', orbit());
    await store.write(game.id, 'auto', 'ignored', pad());
    await store.write(game.id, 'quick', '', orbit());
    await store.write(game.id, 'manual', 'Before the burn', orbit());
    await store.write(game.id, 'manual', 'In orbit', orbit());
    await store.write(game.id, 'manual', 'In orbit', pad());

    const saves = await store.listSaves(game.id);
    expect(saves.map((save) => save.name).sort()).toEqual(['Autosave', 'Autosave', 'Before the burn', 'In orbit', 'Quicksave']);
    // Newest first: the pad autosave was written last.
    expect(saves.find((save) => save.slot === 'auto')!.flightCount).toBe(1);
    for (let i = 0; i < 4; i += 1) await store.write(game.id, 'auto', '', orbit());
    expect((await store.listSaves(game.id)).filter((save) => save.slot === 'auto')).toHaveLength(3);
    // Saves of another game are not listed.
    const other = await store.createGame('Other');
    expect(await store.listSaves(other.id)).toEqual([]);
  });

  it('loads back exactly what was saved, including the revert points', async () => {
    const store = new GameStore(catalog);
    const game = await store.createGame('Round trip');
    const contents = pad();
    const summary = await store.write(game.id, 'manual', 'On the pad', contents);
    expect(await store.read(summary.id)).toEqual(contents);
  });

  it('a corrupt save gives a readable error and leaves the other saves untouched', async () => {
    const store = new GameStore(catalog);
    const game = await store.createGame('Damaged');
    const good = await store.write(game.id, 'manual', 'Good', orbit());
    const bad = await store.write(game.id, 'manual', 'Bad', orbit());
    const record = (await getRecord<any>(SAVE_STORE, bad.id))!;
    record.file.world.vessels[0].motion = { kind: 'gone' };
    await putRecord(SAVE_STORE, record);

    await expect(store.read(bad.id)).rejects.toBeInstanceOf(DataError);
    await expect(store.read(bad.id)).rejects.toThrow(/^the save "Bad" is not valid:/);
    expect((await store.read(good.id)).world).toEqual(orbit().world);
    expect(await store.listSaves(game.id)).toHaveLength(2);
    await expect(store.read('no-such-save')).rejects.toThrow('That save no longer exists.');
  });

  it('deletes a save, and a game with all of its saves', async () => {
    const store = new GameStore(catalog);
    const game = await store.createGame('Doomed');
    const keep = await store.createGame('Kept');
    const save = await store.write(game.id, 'manual', 'One', orbit());
    await store.write(game.id, 'quick', '', orbit());
    await store.write(keep.id, 'auto', '', orbit());

    await store.deleteSave(save.id);
    expect((await store.listSaves(game.id)).map((s) => s.name)).toEqual(['Quicksave']);
    await store.deleteGame(game.id);
    expect((await store.listGames()).some((g) => g.id === game.id)).toBe(false);
    expect(await store.listSaves(game.id)).toEqual([]);
    expect(await store.listSaves(keep.id)).toHaveLength(1);
  });

  it('an exported game imports cleanly as a new game with the same saves', async () => {
    const store = new GameStore(catalog);
    const game = await store.createGame('Voyage: one/two');
    await store.write(game.id, 'auto', '', pad());
    await store.write(game.id, 'manual', 'In orbit', orbit());

    const { fileName, data } = await store.exportGame(game.id);
    expect(fileName).toBe('Voyage onetwo.deltahorizon.json');
    const imported = await store.importGame(JSON.parse(JSON.stringify(data)), '"voyage.json"');
    expect(imported.id).not.toBe(game.id);
    // 2026-12-16: beside the original it is numbered, so the two are told apart.
    expect(imported.name).toBe('Voyage: one/two (2)');

    const saves = await store.listSaves(imported.id);
    expect(saves.map((save) => save.name).sort()).toEqual(['Autosave', 'In orbit']);
    const loaded = await store.read(saves.find((save) => save.name === 'In orbit')!.id);
    expect(loaded.world).toEqual(orbit().world);
  });

  it('refuses a file that is not a game, or one with a corrupt save, importing nothing', async () => {
    const store = new GameStore(catalog);
    const before = (await store.listGames()).length;
    await expect(store.importGame({ hello: 'world' }, '"notes.json"')).rejects.toThrow(/"notes.json" is not valid:\n.*not an exported Delta Horizon game/);

    const game = await store.createGame('Source');
    await store.write(game.id, 'manual', 'Fine', orbit());
    const { data } = await store.exportGame(game.id);
    const damaged = JSON.parse(JSON.stringify(data));
    damaged.saves[0].file.world.timeS = 'yesterday';
    await expect(store.importGame(damaged, '"damaged.json"')).rejects.toThrow(/"damaged.json", save 1 is not valid/);
    expect((await store.listGames()).length).toBe(before + 1);
  });
});

describe('DesignLibrary', () => {
  const library = new DesignLibrary(catalog, starterRocket());
  const tall = renameDesign(resizeTank(starterRocket(), catalog, 'stage-1-tank', { lengthM: 6 }), 'Tall Boy');

  it('always lists the starter rocket, which cannot be renamed or deleted', async () => {
    const entries = await library.list();
    expect(entries[0]).toMatchObject({ id: STARTER_ID, name: 'Lumen Starter', builtIn: true });
    await library.delete(STARTER_ID);
    await library.rename(STARTER_ID, 'Mine');
    expect((await library.list())[0]!.name).toBe('Lumen Starter');
    expect(await library.load(STARTER_ID)).toBe(starterRocket());
  });

  it('saves, loads, renames and deletes named designs', async () => {
    const id = await library.save(tall);
    expect(await library.load(id)).toEqual(withStoredPlaces(tall, catalog));
    // Saving again under the same name replaces it rather than adding another.
    expect(await library.save(tall)).toBe(id);
    expect((await library.list()).filter((entry) => entry.name === 'Tall Boy')).toHaveLength(1);

    await library.rename(id, 'Taller Boy');
    expect((await library.load(id)).name).toBe('Taller Boy');
    await library.delete(id);
    await expect(library.load(id)).rejects.toThrow('no longer in the library');
  });

  it('remembers the design open in the builder, apart from the named designs', async () => {
    expect(await library.loadWorkbench()).toBeNull();
    await library.saveWorkbench({ design: tall, loose: [], rocket: { xM: 0, yM: 0 } });
    expect(await library.loadWorkbench()).toEqual({ design: tall, loose: [], rocket: { xM: 0, yM: 0 } });
    expect((await library.list()).some((entry) => entry.id.startsWith('@work'))).toBe(false);
  });

  it('exports every saved design and imports them into a library', async () => {
    await library.save(tall);
    const exported = JSON.parse(JSON.stringify(await library.exportAll()));
    expect(exported.designs.map((design: any) => design.blueprint.name)).toContain('Tall Boy');

    const renamed = JSON.parse(JSON.stringify(exported));
    renamed.designs = [{ ...renamed.designs[0], blueprint: { ...renamed.designs[0].blueprint, name: 'From a friend' } }];
    expect(await library.importAll(renamed, '"designs.json"')).toBe(1);
    expect((await library.list()).map((entry) => entry.name)).toContain('From a friend');
  });

  it('refuses a corrupt design file with a readable message, importing nothing', async () => {
    const count = (await library.list()).length;
    await expect(library.importAll([1, 2, 3], '"junk.json"')).rejects.toThrow(/not an exported Delta Horizon design library/);
    const exported = JSON.parse(JSON.stringify(await library.exportAll()));
    exported.designs.push({ kind: 'delta-horizon-design', formatVersion: 1, blueprint: { formatVersion: 1, name: 'Empty', parts: [] } });
    await expect(library.importAll(exported, '"designs.json"')).rejects.toBeInstanceOf(DataError);
    expect((await library.list()).length).toBe(count);
  });
});

describe('subassemblies in the library (Milestone UX)', () => {
  const library = new DesignLibrary(catalog, starterRocket());

  it('save a section with no capsule, list it as a subassembly, load it, and survive a design saved under the same name', async () => {
    const starter = withStoredPlaces(starterRocket(), catalog);
    // The lower stages: everything from the first decoupler down, with no command part.
    const fromDecoupler = starter.parts.findIndex((part) => catalog.parts[part.partId]!.decoupler);
    const section = { ...starter, name: 'Lower stages', parts: starter.parts.slice(fromDecoupler).map((part, index) => (index === 0 ? { ...part, attachedTo: null } : part)) };
    const id = await library.saveSubassembly(section);
    expect((await library.list()).find((entry) => entry.id === id)).toMatchObject({ subassembly: true, name: 'Lower stages' });
    expect((await library.load(id)).parts).toHaveLength(section.parts.length);
    // A rocket saved under the same name is a new design; the subassembly stays as it was.
    const designId = await library.save({ ...starter, name: 'Lower stages' });
    expect(designId).not.toBe(id);
    expect((await library.list()).find((entry) => entry.id === id)!.subassembly).toBe(true);
  });
});
