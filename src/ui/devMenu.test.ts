import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../sim/world/scenarios';
import { DEV_GROUPS, devGroups } from './devMenu';

/** The dev panel's groups (2026-12-05): every scenario shows once, in a named group. */
describe('dev panel groups', () => {
  it('puts every scenario in exactly one named group, none under "Other"', () => {
    const groups = devGroups(SCENARIOS);
    const shown = groups.flatMap((group) => group.scenarios.map((scenario) => scenario.id));
    expect([...shown].sort()).toEqual(SCENARIOS.map((scenario) => scenario.id).sort());
    expect(groups.some((group) => group.title === 'Other')).toBe(false);
  });

  it('names no scenario that does not exist', () => {
    const ids = new Set(SCENARIOS.map((scenario) => scenario.id));
    expect(DEV_GROUPS.flatMap((group) => group.ids).filter((id) => !ids.has(id))).toEqual([]);
  });

  it('keeps a new scenario under "Other" rather than losing it', () => {
    const groups = devGroups([...SCENARIOS, { id: 'brand-new', name: 'New', description: '' }]);
    expect(groups.at(-1)).toMatchObject({ title: 'Other', scenarios: [{ id: 'brand-new' }] });
  });
});
