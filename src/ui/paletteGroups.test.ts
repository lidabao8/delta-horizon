import { describe, expect, it } from 'vitest';
import { testCatalog } from '../sim/testing/catalog';
import { groupOf, paletteModel } from './paletteGroups';

const catalog = testCatalog();

describe('the parts grid model', () => {
  it('puts every part in exactly one group, in a fixed order, leaving out retired parts (Milestone 12t: the Gimbal Engine)', () => {
    const model = paletteModel(catalog.partList, new Set());
    expect(model.flatMap((group) => group.entries.map((entry) => entry.id)).sort()).toEqual(catalog.partList.filter((part) => !part.retired).map((part) => part.id).sort());
    expect(model.flatMap((group) => group.entries.map((entry) => entry.id))).not.toContain('engine-g');
    expect(model.map((group) => group.group)).toEqual(['Command', 'Propellant', 'Engines', 'Coupling', 'Structure', 'Utility', 'Power and radio', 'Science']);
  });

  it('sorts by what a part is', () => {
    const group = (id: string) => groupOf(catalog.parts[id]!);
    expect([group('capsule'), group('tank'), group('engine-a'), group('radial-decoupler'), group('docking-port'), group('parachute'), group('landing-leg'), group('nose-cone'), group('rcs-block')]).toEqual([
      'Command', 'Propellant', 'Engines', 'Coupling', 'Coupling', 'Utility', 'Utility', 'Utility', 'Utility',
    ]);
  });

  it('puts the strut, beams and panels in Structure (2026-12-19)', () => {
    for (const id of ['strut', 'truss', 'girder', 'box-frame', 'pipe', 'hull-panel', 'foil-panel']) expect(groupOf(catalog.parts[id]!)).toBe('Structure');
  });

  it('marks locked parts and says what is needed, and gives figures for the others', () => {
    const model = paletteModel(catalog.partList, new Set(['engine-v']));
    const entries = model.flatMap((group) => group.entries);
    expect(entries.find((entry) => entry.id === 'engine-v')).toMatchObject({ locked: true });
    expect(entries.find((entry) => entry.id === 'engine-v')!.details).toContain('not researched');
    expect(entries.find((entry) => entry.id === 'engine-a')!.details).toContain('kN');
  });
});
