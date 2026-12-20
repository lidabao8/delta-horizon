import { describe, expect, it } from 'vitest';
import { parseBlueprint } from './blueprintSchema';
import { DataError } from './errors';

const valid = (): any => ({
  formatVersion: 5,
  name: 'Hopper',
  parts: [
    { id: 'capsule', partId: 'capsule', attachedTo: null },
    { id: 'chute', partId: 'parachute', attachedTo: { instanceId: 'capsule', node: 'top' } },
    {
      id: 'tank',
      partId: 'tank',
      params: { diameterM: 1.25, lengthM: 2 },
      attachedTo: { instanceId: 'capsule', node: 'bottom' },
    },
    {
      id: 'engine',
      partId: 'engine-a',
      params: { thrustLimit: 0.5 },
      attachedTo: { instanceId: 'tank', node: 'bottom' },
    },
  ],
});

const issuesOf = (raw: unknown): string => {
  try {
    parseBlueprint(raw, 'design "Hopper"');
  } catch (error) {
    if (error instanceof DataError) return error.issues.join('\n');
    throw error;
  }
  throw new Error('expected a DataError, but the blueprint parsed');
};

describe('parseBlueprint', () => {
  it('accepts a valid stack and returns it unchanged', () => {
    expect(parseBlueprint(valid(), 'test')).toEqual(valid());
  });

  it('names the source in the error', () => {
    const raw = valid();
    raw.name = '';
    expect(() => parseBlueprint(raw, 'design "Hopper"')).toThrow(/^design "Hopper" is not valid:/);
  });

  it('rejects an unknown format version', () => {
    const raw = valid();
    raw.formatVersion = 6;
    expect(issuesOf(raw)).toMatch(/^formatVersion: /);
  });

  it('rejects a blueprint with no root or two roots', () => {
    const none = valid();
    none.parts[0].attachedTo = { instanceId: 'engine', node: 'bottom' };
    expect(issuesOf(none)).toMatch(/exactly one part must be the root .* found 0/);

    const two = valid();
    two.parts[1].attachedTo = null;
    expect(issuesOf(two)).toMatch(/exactly one part must be the root .* found 2/);
  });

  it('rejects duplicate instance ids', () => {
    const raw = valid();
    raw.parts[3].id = 'tank';
    expect(issuesOf(raw)).toMatch(/parts\[3\] \(tank\)\.id: duplicate instance id "tank"/);
  });

  it('rejects a link to an instance that does not exist', () => {
    const raw = valid();
    raw.parts[3].attachedTo.instanceId = 'tnak';
    expect(issuesOf(raw)).toMatch(/parts\[3\] \(engine\)\.attachedTo: attached to unknown instance "tnak"/);
  });

  it('rejects two parts on the same node', () => {
    const raw = valid();
    raw.parts[3].attachedTo = { instanceId: 'capsule', node: 'bottom' };
    expect(issuesOf(raw)).toMatch(/the bottom node of "capsule" already has a part attached/);
  });

  it('rejects attachment loops', () => {
    const raw = valid();
    raw.parts[2].attachedTo = { instanceId: 'engine', node: 'top' };
    expect(issuesOf(raw)).toMatch(/form a loop/);
  });

  it('rejects a thrust limit outside 1–100% and unknown params', () => {
    const low = valid();
    low.parts[3].params.thrustLimit = 0;
    expect(issuesOf(low)).toMatch(/parts\[3\] \(engine\)\.params\.thrustLimit: /);

    const unknown = valid();
    unknown.parts[2].params.colour = 'red';
    expect(issuesOf(unknown)).toMatch(/colour/);
  });
});
