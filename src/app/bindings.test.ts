import { describe, expect, it } from 'vitest';
import { ACTIONS, DEFAULT_BINDINGS, actionsForKey, describeAction, describeBinding, keyName } from './bindings';

const key = (code: string, mods: Partial<{ shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({
  code,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('default bindings', () => {
  it('binds every action', () => {
    for (const action of ACTIONS) expect(DEFAULT_BINDINGS[action].length, action).toBeGreaterThan(0);
  });

  it('match the controls table in the plan', () => {
    const expected: Record<string, string> = {
      rotateLeft: 'A',
      rotateRight: 'D',
      throttleUp: 'Shift',
      throttleDown: 'Ctrl',
      throttleFull: 'Z',
      throttleCut: 'X',
      stage: 'Space',
      cycleSas: 'T',
      toggleLegs: 'G',
      toggleVelocityReference: 'V',
      toggleMap: 'M',
      toggleMapScope: 'N',
      warpDown: ',',
      warpUp: '.',
      warpStop: '/',
      warpToApoapsis: 'J',
      warpToPeriapsis: 'K',
      warpToSoi: 'L',
      toggleEngineerPanel: 'Tab',
      previousVessel: '[',
      nextVessel: ']',
      cycleTarget: 'Y',
      toggleRcs: 'B',
      rcsForward: '↑',
      rcsBack: '↓',
      rcsLeft: '←',
      rcsRight: '→',
      togglePumpPanel: 'P',
      pause: 'Esc',
      quicksave: 'F5',
      quickload: 'F9',
      deleteSelected: 'Delete / Backspace',
      toggleSymmetry: 'R',
      rotatePart: 'E',
      rotatePartBack: 'Q',
      flipPart: 'F',
      undo: 'Cmd+Z',
      redo: 'Shift+Cmd+Z',
      cycleCamera: 'C',
      zoomToFit: 'H',
      actionGroup1: '1',
      actionGroup2: '2',
      actionGroup3: '3',
      actionGroup4: '4',
      actionGroup5: '5',
      actionGroup6: '6',
      actionGroup7: '7',
      actionGroup8: '8',
      actionGroup9: '9',
    };
    for (const action of ACTIONS) expect(describeAction(DEFAULT_BINDINGS, action), action).toBe(expected[action]);
  });
});

describe('actionsForKey', () => {
  it('maps a plain key to its action', () => {
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyA'))).toEqual(['rotateLeft']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('Space'))).toEqual(['stage']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('ShiftRight', { shiftKey: true }))).toEqual(['throttleUp']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyU'))).toEqual([]);
  });

  it('still steers while Shift is held for throttle', () => {
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyD', { shiftKey: true }))).toEqual(['rotateRight']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyZ', { shiftKey: true }))).toEqual(['throttleFull']);
  });

  it('tells Z, Cmd+Z and Shift+Cmd+Z apart', () => {
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyZ'))).toEqual(['throttleFull']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyZ', { metaKey: true }))).toEqual(['undo']);
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyZ', { metaKey: true, shiftKey: true }))).toEqual(['redo']);
  });

  it('leaves browser shortcuts alone', () => {
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyA', { metaKey: true }))).toEqual([]);
    expect(actionsForKey(DEFAULT_BINDINGS, key('KeyM', { altKey: true }))).toEqual([]);
  });

  it('returns every action bound to the same key', () => {
    const doubled = { ...DEFAULT_BINDINGS, throttleCut: [{ code: 'KeyZ' }] };
    expect(actionsForKey(doubled, key('KeyZ'))).toEqual(['throttleFull', 'throttleCut']);
  });
});

describe('key names', () => {
  it('are readable', () => {
    expect(keyName('KeyW')).toBe('W');
    expect(keyName('Digit7')).toBe('7');
    expect(keyName('F5')).toBe('F5');
    expect(keyName('BracketLeft')).toBe('[');
    expect(describeBinding({ code: 'KeyZ', meta: true, shift: true })).toBe('Shift+Cmd+Z');
    expect(describeAction({ ...DEFAULT_BINDINGS, stage: [] }, 'stage')).toBe('Not bound');
  });
});
