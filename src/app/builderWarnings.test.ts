import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../sim/testing/catalog';
import { assemble } from '../sim/vessel/assemble';
import { addPart, addSidePart } from '../sim/vessel/builder';
import { blockedEngineWarnings } from '../sim/vessel/builderWarnings';
import { portMarks } from './builderMarkers';

const catalog = testCatalog();

describe('the builder warnings and port marks (Milestone 5 A7)', () => {
  it('the starter rocket has no blocked engine, and a part under an engine blocks it', () => {
    expect(blockedEngineWarnings(assemble(starterRocket(), catalog))).toEqual([]);
    const length = assemble(starterRocket(), catalog).core.length;
    const blocked = addPart(starterRocket(), catalog, 'tank', length).blueprint;
    const warnings = blockedEngineWarnings(assemble(blocked, catalog));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('stage-1-engine');
  });

  it('a port on top of the capsule has an arrow pointing up, out of its face', () => {
    const design = addPart(starterRocket(), catalog, 'docking-port', 0).blueprint;
    const marks = portMarks(assemble(design, catalog));
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ kind: 'face', dir: { x: 0, y: 1 } });
  });

  it('a side port has an arrow outward and ticks at its height on both sides', () => {
    const design = addSidePart(starterRocket(), catalog, 'side-docking-port', 'lander-tank', 'left', 0.8, false).blueprint;
    const marks = portMarks(assemble(design, catalog));
    const face = marks.find((mark) => mark.kind === 'face')!;
    const ticks = marks.filter((mark) => mark.kind === 'align');
    expect(face.dir.x).not.toBe(0);
    expect(ticks).toHaveLength(2);
    expect(ticks[0]!.at.y).toBeCloseTo(face.at.y, 9);
    expect(ticks[0]!.at.x).toBeCloseTo(-ticks[1]!.at.x, 9);
  });
});
