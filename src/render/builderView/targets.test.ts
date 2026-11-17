import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../../sim/testing/catalog';
import { boosterRocket } from '../../sim/testing/designs';
import { assemble } from '../../sim/vessel/assemble';
import { columnTargetAt, sideTargetAt } from './targets';

const catalog = testCatalog();
const starter = assemble(starterRocket(), catalog);
const bottom = Math.min(...starter.core.map((part) => part.bottomM));

describe('where a let-go part joins the rocket', () => {
  it('joins the gap whose edge it is near, below the last part', () => {
    const target = columnTargetAt(starter, { x: 0, bottomY: bottom - 2.2, topY: bottom - 0.2 });
    expect(target).toMatchObject({ kind: 'column', column: null, index: starter.core.length });
  });

  it('stays loose when it is away from the rocket, across or along', () => {
    expect(columnTargetAt(starter, { x: 6, bottomY: bottom - 2, topY: bottom })).toBeNull();
    expect(columnTargetAt(starter, { x: 0, bottomY: bottom - 9, topY: bottom - 7 })).toBeNull();
  });

  it('a side part joins beside a tank, in 0.1 m steps (exact without steps), and stays loose far away', () => {
    const tank = starter.core.find((part) => part.def.tank)!;
    const y = tank.bottomM + tank.heightM / 2 + 0.03;
    const near = sideTargetAt(starter, { x: tank.diameterM / 2 + 0.3, y });
    expect(near).toMatchObject({ kind: 'side', parentId: tank.instanceId });
    const along = (near as { alongM: number }).alongM;
    expect(Math.abs(along * 10 - Math.round(along * 10))).toBeLessThan(1e-9);
    const exact = sideTargetAt(starter, { x: tank.diameterM / 2 + 0.3, y }, false) as { alongM: number };
    expect(exact.alongM).toBeCloseTo(tank.bottomM + tank.heightM - y, 9);
    expect(sideTargetAt(starter, { x: 8, y })).toBeNull();
  });

  it('a free radial decoupler face takes a main part', () => {
    const free = assemble({ ...boosterRocket({}), parts: boosterRocket({}).parts.filter((part) => !/^(bt|be|nc)-/.test(part.id)) }, catalog);
    const decoupler = free.sideParts.find((part) => part.def.radialDecoupler)!;
    const faceX = (part: { acrossM: number }) => -part.acrossM - (Math.sign(part.acrossM) || 1) * 0.8;
    const x = faceX(decoupler);
    expect(columnTargetAt(free, { x, bottomY: decoupler.centreM - 1, topY: decoupler.centreM + 1 })).toMatchObject({ kind: 'column', column: decoupler.instanceId, index: 0 });
  });
});
