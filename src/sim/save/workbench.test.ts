import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DataError } from '../data/errors';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { assemble } from '../vessel/assemble';
import { lift } from '../vessel/freeBuilder';
import { withStoredPlaces } from '../vessel/placement';
import { deserializeWorkbench, emptyWorkbench, serializeWorkbench, WORKBENCH_FORMAT_VERSION } from './workbench';

const catalog = testCatalog();
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('the workbench record', () => {
  it('reads the version 1 record (a bare design file) as a workbench with nothing loose', () => {
    const workbench = deserializeWorkbench(fixture('workbench-v1.json'), catalog, 'fixture');
    expect(workbench.loose).toEqual([]);
    expect(workbench.design.name).toBe('Lumen Starter');
  });

  it('reads a version 2 record written before the free builder (no places) and places its parts with the old stack rules', () => {
    const workbench = deserializeWorkbench(fixture('workbench-v2-pre-sfs.json'), catalog, 'fixture');
    expect(workbench.loose).toHaveLength(1);
    expect(workbench.design.parts.some((part) => part.place !== undefined)).toBe(false);
    const placed = withStoredPlaces(workbench.design, catalog);
    expect(placed.parts.every((part) => part.place !== undefined)).toBe(true);
    // The same assembly either way: the places are what the stack rules would give.
    const plain = assemble(workbench.design, catalog);
    const free = assemble(placed, catalog);
    expect(free.allParts.map((part) => [part.instanceId, part.centreM])).toEqual(plain.allParts.map((part) => [part.instanceId, part.centreM]));
  });

  it('round-trips a rocket with loose pieces', () => {
    const lifted = lift(withStoredPlaces(boosterRocket({}), catalog), catalog, 'rd-l');
    if (!lifted) throw new Error('lift failed');
    const workbench = { design: lifted.rest, loose: [{ blueprint: lifted.piece, xM: 3.5, yM: -1.25 }], rocket: { xM: 0, yM: 0 } };
    const text = JSON.stringify(serializeWorkbench(workbench));
    const back = deserializeWorkbench(JSON.parse(text), catalog, 'test');
    expect(back).toEqual(JSON.parse(JSON.stringify(workbench)));
    expect(JSON.parse(text).formatVersion).toBe(WORKBENCH_FORMAT_VERSION);
  });

  it('keeps a half-built rocket and the other pieces when one piece is bad', () => {
    const noCapsule = { ...starterRocket(), parts: starterRocket().parts.filter((part) => part.partId !== 'capsule' && part.partId !== 'parachute').map((part, i) => (i === 0 ? { ...part, attachedTo: null } : part)) };
    const file = JSON.parse(JSON.stringify(serializeWorkbench(emptyWorkbench(noCapsule as never))));
    const good = { blueprint: { formatVersion: 2, name: 'x', parts: [{ id: 'a', partId: 'tank', attachedTo: null }] }, xM: 1, yM: 2 };
    const bad = { blueprint: { formatVersion: 4, name: 'x', parts: [{ id: 'a', partId: 'warp-drive', attachedTo: null }] }, xM: 0, yM: 0 };
    const back = deserializeWorkbench({ ...file, loose: [bad, good] }, catalog, 'test');
    expect(back.loose).toHaveLength(1);
    expect(back.design.parts.some((part) => part.partId === 'capsule')).toBe(false);
  });

  it('refuses a newer record, a corrupt rocket, and something that is not a workbench', () => {
    const file = JSON.parse(JSON.stringify(serializeWorkbench(emptyWorkbench(starterRocket()))));
    expect(() => deserializeWorkbench({ ...file, formatVersion: 4 }, catalog, 'test')).toThrow(DataError);
    const broken = { ...file, design: { ...file.design, blueprint: { formatVersion: 4, name: 'x', parts: [{ id: 'a', partId: 'warp-drive', attachedTo: null }] } } };
    expect(() => deserializeWorkbench(broken, catalog, 'test')).toThrow(DataError);
    expect(() => deserializeWorkbench({ hello: 1 }, catalog, 'test')).toThrow(DataError);
  });
});
