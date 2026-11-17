import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, actionsForKey } from './bindings';
import { DEFAULT_SETTINGS, bindingConflicts, effectiveUiScale, parseSettings, rebind } from './settings';
import { loadSettings, saveSettings } from './storage/settingsStore';

/** A stand-in for localStorage. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('settings storage', () => {
  it('gives the defaults when nothing is stored', () => {
    expect(loadSettings(memoryStorage())).toEqual(DEFAULT_SETTINGS);
  });

  it('bindings round-trip through storage', () => {
    const storage = memoryStorage();
    let settings = rebind(DEFAULT_SETTINGS, 'stage', { code: 'Enter' });
    settings = rebind(settings, 'undo', { code: 'KeyU', meta: true, shift: true });
    settings = { ...settings, uiScale: 1.5, graphics: 'low', colorSafe: true, hintsSeen: ['orbit'] };
    saveSettings(settings, storage);

    const loaded = loadSettings(storage);
    expect(loaded).toEqual(settings);
    expect(actionsForKey(loaded.bindings, { code: 'Enter', shiftKey: false, altKey: false, metaKey: false })).toEqual(['stage']);
    expect(actionsForKey(loaded.bindings, { code: 'Space', shiftKey: false, altKey: false, metaKey: false })).toEqual([]);
  });

  it('survives unreadable storage', () => {
    expect(loadSettings(memoryStorage({ 'delta-horizon-settings': '{not json' }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings({ getItem: () => { throw new Error('blocked'); } })).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, { setItem: () => { throw new Error('full'); } })).not.toThrow();
  });
});

describe('parseSettings', () => {
  it('unknown settings from an older or newer version fall back to defaults', () => {
    const old = {
      version: 0,
      bindings: { stage: [{ code: 'Enter' }], fireLasers: [{ code: 'KeyL' }] },
      uiScale: 1.25,
      difficulty: 'hard',
      audio: { master: 0.3 },
    };
    const settings = parseSettings(old);
    expect(settings.version).toBe(1);
    expect(settings.uiScale).toBe(1.25);
    // The binding it knows is kept; actions it never heard of get their defaults; unknown ones are dropped.
    expect(settings.bindings.stage).toEqual([{ code: 'Enter' }]);
    expect(settings.bindings.cycleSas).toEqual(DEFAULT_BINDINGS.cycleSas);
    expect(Object.keys(settings.bindings)).not.toContain('fireLasers');
    expect(settings.audio).toEqual({ master: 0.3, effects: 0.8, music: 0.5 });
    expect(settings.graphics).toBe('high');
    expect(settings.tutorial).toBe(true);
    expect('difficulty' in settings).toBe(false);
  });

  it('repairs values of the wrong type or out of range', () => {
    const settings = parseSettings({
      uiScale: 9,
      graphics: 'ultra',
      audio: { master: -1, effects: 'loud', music: 2 },
      colorSafe: 'yes',
      hintsSeen: ['orbit', 7, null],
      bindings: { stage: [{ code: 'Space', meta: true }, { code: '' }, 'junk'], pause: 'Escape' },
    });
    expect(settings.uiScale).toBe(2);
    expect(settings.graphics).toBe('high');
    expect(settings.audio).toEqual({ master: 0, effects: 0.8, music: 1 });
    expect(settings.colorSafe).toBe(false);
    expect(settings.hintsSeen).toEqual(['orbit']);
    expect(settings.bindings.stage).toEqual([{ code: 'Space', meta: true }]);
    expect(settings.bindings.pause).toEqual(DEFAULT_BINDINGS.pause);
  });

  it('gives the defaults for something that is not an object at all', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('settings')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps an action that was deliberately left with no key', () => {
    expect(parseSettings({ bindings: { toggleMap: [] } }).bindings.toggleMap).toEqual([]);
  });
});

describe('binding conflicts', () => {
  it('there are none in the default bindings', () => {
    expect(bindingConflicts(DEFAULT_BINDINGS)).toEqual([]);
  });

  it('a key bound to two actions is detected, naming both', () => {
    const settings = rebind(DEFAULT_SETTINGS, 'toggleMap', { code: 'KeyT' });
    expect(bindingConflicts(settings.bindings)).toEqual([{ key: 'T', actions: ['cycleSas', 'toggleMap'] }]);
  });

  it('the same key with different modifiers is not a conflict', () => {
    const settings = rebind(DEFAULT_SETTINGS, 'toggleMap', { code: 'KeyZ', alt: true });
    expect(bindingConflicts(settings.bindings)).toEqual([]);
  });

  it('left and right Shift count as the same key', () => {
    const settings = rebind(DEFAULT_SETTINGS, 'stage', { code: 'ShiftRight' });
    expect(bindingConflicts(settings.bindings)).toEqual([{ key: 'Shift', actions: ['throttleUp', 'stage'] }]);
  });

  it('rebinding replaces the old key and leaves other actions alone', () => {
    const settings = rebind(DEFAULT_SETTINGS, 'stage', { code: 'Enter' });
    expect(settings.bindings.stage).toEqual([{ code: 'Enter' }]);
    expect(settings.bindings.pause).toBe(DEFAULT_BINDINGS.pause);
    expect(DEFAULT_SETTINGS.bindings.stage).toEqual([{ code: 'Space' }]);
  });
});

describe('the interface scale in use', () => {
  it('is the chosen scale when the window has room for it', () => {
    expect(effectiveUiScale(2, 1470, 956)).toBe(2);
    expect(effectiveUiScale(1.25, 1470, 956)).toBe(1.25);
    expect(effectiveUiScale(0.75, 1024, 768)).toBe(0.75);
  });

  it('shrinks to fit a small window, but never below the minimum', () => {
    expect(effectiveUiScale(2, 1024, 768) * 660).toBeLessThanOrEqual(1024);
    expect(effectiveUiScale(2, 300, 200)).toBe(0.75);
  });
});

describe('settings saved before the warp-to keys existed (Milestone 4 step B3)', () => {
  it('give the new actions their default keys, keeping the rest as stored', () => {
    const { warpToApoapsis: _a, warpToPeriapsis: _p, warpToSoi: _s, ...older } = DEFAULT_BINDINGS;
    const stored = { ...DEFAULT_SETTINGS, bindings: { ...older, stage: [{ code: 'KeyB' }] } };
    const read = parseSettings(JSON.parse(JSON.stringify(stored)));
    expect(read.bindings.warpToApoapsis).toEqual(DEFAULT_BINDINGS.warpToApoapsis);
    expect(read.bindings.warpToPeriapsis).toEqual(DEFAULT_BINDINGS.warpToPeriapsis);
    expect(read.bindings.warpToSoi).toEqual(DEFAULT_BINDINGS.warpToSoi);
    expect(read.bindings.stage).toEqual([{ code: 'KeyB' }]);
  });

  it('the new keys clash with nothing', () => {
    expect(bindingConflicts(DEFAULT_BINDINGS)).toEqual([]);
  });
});

describe('the tank snapping setting (Milestone 5)', () => {
  it('is on by default and read tolerantly', () => {
    expect(DEFAULT_SETTINGS.snapTankSizes).toBe(true);
    expect(parseSettings({}).snapTankSizes).toBe(true);
    expect(parseSettings({ snapTankSizes: false }).snapTankSizes).toBe(false);
    expect(parseSettings({ snapTankSizes: 'no' }).snapTankSizes).toBe(true);
  });
});

describe('the grid snapping setting (Milestone 5)', () => {
  it('is on by default and read tolerantly', () => {
    expect(DEFAULT_SETTINGS.snapToGrid).toBe(true);
    expect(parseSettings({ snapToGrid: false }).snapToGrid).toBe(false);
    expect(parseSettings({ snapToGrid: 1 }).snapToGrid).toBe(true);
  });
});
