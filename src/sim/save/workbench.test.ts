import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DataError } from '../data/errors';
import { starterRocket, testCatalog } from '../testing/catalog';
import { boosterRocket } from '../testing/designs';
import { detachSection, sectionBlueprint } from '../vessel/sections';
import { deserializeWorkbench, emptyWorkbench, serializeWorkbench, WORKBENCH_FORMAT_VERSION } from './workbench';

const catalog = testCatalog();
const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('the workbench record', () => {
  it('reads the version 1 record (a bare design file) as a workbench with nothing loose', () => {
    const workbench = deserializeWorkbench(fixture('workbench-v1.json'), catalog, 'fixture');
    expect(workbench.loose).toEqual([]);
    expect(workbench.design.name).toBe('Lumen Starter');
  });

  it('round-trips a rocket with loose pieces', () => {
    const detached = detachSection(boosterRocket({}), catalog, 'rd-l', false);
    if (!detached.ok || detached.rest === null) throw new Error('detach failed');
    const workbench = { design: detached.rest, loose: [{ blueprint: sectionBlueprint('Loose', detached.section), xM: 3.5, yM: -1.25 }], rocket: { xM: 0, yM: 0 } };
    const text = JSON.stringify(serializeWorkbench(workbench));
    const back = deserializeWorkbench(JSON.parse(text), catalog, 'test');
    expect(back).toEqual(JSON.parse(JSON.stringify(workbench)));
    expect(JSON.parse(text).formatVersion).toBe(WORKBENCH_FORMAT_VERSION);
  });

  it('keeps a half-built rocket and the other pieces when one piece is bad', () => {
    const noCapsule = { ...starterRocket(), parts: starterRocket().parts.filter((part) => part.partId !== 'capsule' && part.partId !== 'parachute').map((part, i) => (i === 0 ? { ...part, attachedTo: null } : part)) };
    const file = JSON.parse(JSON.stringify(serializeWorkbench(emptyWorkbench(noCapsule as never))));
    const good = { blueprint: { formatVersion: 3, name: 'x', parts: [{ id: 'a', partId: 'tank', attachedTo: null }] }, xM: 1, yM: 2 };
    const bad = { blueprint: { formatVersion: 3, name: 'x', parts: [{ id: 'a', partId: 'warp-drive', attachedTo: null }] }, xM: 0, yM: 0 };
    const back = deserializeWorkbench({ ...file, loose: [bad, good] }, catalog, 'test');
    expect(back.loose).toHaveLength(1);
    expect(back.design.parts.some((part) => part.partId === 'capsule')).toBe(false);
  });

  it('refuses a newer record, a corrupt rocket, and something that is not a workbench', () => {
    const file = JSON.parse(JSON.stringify(serializeWorkbench(emptyWorkbench(starterRocket()))));
    expect(() => deserializeWorkbench({ ...file, formatVersion: 3 }, catalog, 'test')).toThrow(DataError);
    const broken = { ...file, design: { ...file.design, blueprint: { formatVersion: 3, name: 'x', parts: [{ id: 'a', partId: 'warp-drive', attachedTo: null }] } } };
    expect(() => deserializeWorkbench(broken, catalog, 'test')).toThrow(DataError);
    expect(() => deserializeWorkbench({ hello: 1 }, catalog, 'test')).toThrow(DataError);
  });
});
