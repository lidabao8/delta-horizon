import { describe, expect, it } from 'vitest';
import { flightCommands } from '../../app/flightControls';
import { allowed, sasModeUnlocks } from '../../sim/career/tech';
import { newCareer } from '../../sim/career/state';
import { testCatalog } from '../../sim/testing/catalog';
import { sasMenuCommand, sasMenuItems } from './sasMenu';

const catalog = testCatalog();

describe('the SAS menu', () => {
  it('lights the current mode and offers every mode in a Sandbox game, maneuver only with a node, the target modes only with a target', () => {
    const all = allowed(null, catalog).sasModes;
    const items = sasMenuItems({ current: 'hold', allowed: all, hasNode: false, unlocks: {} });
    // Milestone 7 added the radial and target modes.
    expect(items.map((item) => item.mode)).toEqual(['off', 'hold', 'prograde', 'retrograde', 'maneuver', 'radialOut', 'radialIn', 'target', 'antiTarget']);
    expect(items.find((item) => item.mode === 'target')).toMatchObject({ disabled: true, locked: false });
    expect(items.find((item) => item.mode === 'radialOut')).toMatchObject({ disabled: false, locked: false });
    const withTarget = sasMenuItems({ current: 'hold', allowed: all, hasNode: false, hasTarget: true, unlocks: {} });
    expect(withTarget.find((item) => item.mode === 'antiTarget')?.disabled).toBe(false);
    expect(items.filter((item) => item.lit).map((item) => item.mode)).toEqual(['hold']);
    expect(items.filter((item) => item.locked)).toEqual([]);
    expect(items.find((item) => item.mode === 'maneuver')).toMatchObject({ disabled: true, locked: false });
    const withNode = sasMenuItems({ current: 'hold', allowed: all, hasNode: true, unlocks: {} });
    expect(withNode.find((item) => item.mode === 'maneuver')?.disabled).toBe(false);
  });

  it('shows prograde locked in a new career, naming the Stability system', () => {
    const career = newCareer(catalog);
    const items = sasMenuItems({ current: 'hold', allowed: allowed(career, catalog).sasModes, hasNode: false, unlocks: sasModeUnlocks(catalog) });
    const prograde = items.find((item) => item.mode === 'prograde')!;
    expect(prograde.locked).toBe(true);
    expect(prograde.title).toContain('Stability system');
    expect(sasMenuCommand(prograde)).toBeNull();
    expect(items.find((item) => item.mode === 'off')?.locked).toBe(false);
  });

  it('sends the same command the SAS key sends to reach that mode', () => {
    const all = allowed(null, catalog).sasModes;
    const items = sasMenuItems({ current: 'hold', allowed: all, hasNode: false, unlocks: {} });
    const keyed = flightCommands(new Set(), ['cycleSas'], { throttle: 0, steer: 0, sasMode: 'hold', velocityReference: 'orbit', warpIndex: 0, sasModes: all }, 1 / 60);
    const prograde = items.find((item) => item.mode === 'prograde')!;
    expect(keyed).toEqual([sasMenuCommand(prograde)]);
    // The lit mode and a disabled maneuver send nothing.
    expect(sasMenuCommand(items.find((item) => item.lit)!)).toBeNull();
    expect(sasMenuCommand(items.find((item) => item.mode === 'maneuver')!)).toBeNull();
  });
});
