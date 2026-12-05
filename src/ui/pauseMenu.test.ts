import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPauseGroups, createPauseMenu, nextPauseFocusIndex, type PauseMenuHandle } from './pauseMenu';

describe('buildPauseGroups', () => {
  it('orders Resume first, Flight and Revert in the middle, and Settings then Quit last', () => {
    const noop = (): void => {};
    const groups = buildPauseGroups({
      resume: { id: 'resume', label: 'Resume', onSelect: noop },
      flight: [{ id: 'save', label: 'Quicksave', hint: 'F5', onSelect: noop }],
      revert: [
        { id: 'revert-launch', label: 'Revert to launch', onSelect: noop },
        { id: 'revert-builder', label: 'Revert to builder', onSelect: noop },
      ],
      system: [
        { id: 'controls', label: 'Controls', onSelect: noop },
        { id: 'settings', label: 'Settings', onSelect: noop },
      ],
      quit: [{ id: 'quit', label: 'Quit to title', onSelect: noop }],
    });

    expect(groups.map((g) => g.kind)).toEqual(['resume', 'flight', 'revert', 'system']);

    expect(groups[0]?.actions[0]).toMatchObject({
      isPrimary: true,
      tone: 'primary',
      hint: 'Esc',
    });
    expect(groups[2]?.heading).toBe('Revert');
    expect(groups[2]?.actions.map((a) => [a.action.id, a.tone])).toEqual([
      ['revert-launch', 'warn'],
      ['revert-builder', 'warn'],
    ]);
    expect(groups[3]?.heading).toBe('Options');
    expect(groups[3]?.actions.map((a) => [a.action.id, a.tone, a.separated])).toEqual([
      ['controls', 'default', false],
      ['settings', 'default', false],
      ['quit', 'danger', true],
    ]);
  });

  it('omits empty groups and does not separate quit when no system actions exist', () => {
    const noop = (): void => {};
    const groups = buildPauseGroups({
      resume: { label: 'Resume', hint: 'P', onSelect: noop },
      flight: [],
      revert: [],
      extraGroups: [{ heading: 'Empty', actions: [] }],
      quit: [{ label: 'Quit', onSelect: noop }],
    });

    expect(groups.map((g) => g.kind)).toEqual(['resume', 'system']);
    expect(groups[0]?.actions[0]?.hint).toBe('P');
    expect(groups[1]?.heading).toBeUndefined();
    expect(groups[1]?.actions[0]?.separated).toBe(false);
  });
});

describe('nextPauseFocusIndex', () => {
  it('wraps ArrowDown and ArrowUp across enabled items', () => {
    expect(nextPauseFocusIndex(-1, 4, 'ArrowDown')).toBe(0);
    expect(nextPauseFocusIndex(0, 4, 'ArrowDown')).toBe(1);
    expect(nextPauseFocusIndex(3, 4, 'ArrowDown')).toBe(0);
    expect(nextPauseFocusIndex(-1, 4, 'ArrowUp')).toBe(3);
    expect(nextPauseFocusIndex(0, 4, 'ArrowUp')).toBe(3);
    expect(nextPauseFocusIndex(2, 4, 'ArrowUp')).toBe(1);
  });

  it('supports Home, End, Tab, and Shift+Tab wrapping', () => {
    expect(nextPauseFocusIndex(2, 4, 'Home')).toBe(0);
    expect(nextPauseFocusIndex(0, 4, 'End')).toBe(3);
    expect(nextPauseFocusIndex(3, 4, 'Tab', false)).toBe(0);
    expect(nextPauseFocusIndex(0, 4, 'Tab', true)).toBe(3);
    expect(nextPauseFocusIndex(2, 4, 'Tab', true)).toBe(1);
  });

  it('returns null when empty or key is unhandled', () => {
    expect(nextPauseFocusIndex(0, 0, 'ArrowDown')).toBeNull();
    expect(nextPauseFocusIndex(0, 3, 'Enter')).toBeNull();
    expect(nextPauseFocusIndex(0, 3, 'a')).toBeNull();
  });
});

const describeDom = typeof document !== 'undefined' ? describe : describe.skip;

describeDom('createPauseMenu (DOM)', () => {
  const mounted: PauseMenuHandle[] = [];

  afterEach(() => {
    while (mounted.length > 0) {
      const menu = mounted.pop();
      menu?.destroy();
      menu?.overlay.remove();
    }
    document.body.innerHTML = '';
  });

  it('renders grouped actions with Resume first and largest, Revert together, and Quit last', () => {
    const onResume = vi.fn();
    const onLaunch = vi.fn();
    const onBuilder = vi.fn();
    const onSettings = vi.fn();
    const onQuit = vi.fn();

    const menu = createPauseMenu({
      subtitle: 'Orbiter I · T+00:04:12',
      resume: { id: 'resume', label: 'Resume flight', onSelect: onResume },
      revert: [
        { id: 'revert-launch', label: 'Revert to launch', onSelect: onLaunch },
        { id: 'revert-builder', label: 'Revert to builder', onSelect: onBuilder },
      ],
      system: [{ id: 'settings', label: 'Settings', onSelect: onSettings }],
      quit: [{ id: 'quit', label: 'Quit to title', onSelect: onQuit }],
    });
    mounted.push(menu);
    document.body.append(menu.overlay);

    expect(menu.buttons.map((b) => b.dataset.action)).toEqual([
      'resume',
      'revert-launch',
      'revert-builder',
      'settings',
      'quit',
    ]);
    expect(menu.buttons[0]?.classList.contains('pause-resume')).toBe(true);
    expect(menu.buttons[0]?.classList.contains('button-primary')).toBe(true);
    expect(menu.panel.querySelector('.pause-group-revert')?.querySelectorAll('button')).toHaveLength(2);
    expect(menu.buttons[4]?.classList.contains('pause-action-danger')).toBe(true);
    expect(menu.buttons[4]?.classList.contains('pause-action-separated')).toBe(true);

    menu.buttons[0]?.click();
    menu.buttons[1]?.click();
    menu.buttons[2]?.click();
    menu.buttons[3]?.click();
    menu.buttons[4]?.click();
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onLaunch).toHaveBeenCalledTimes(1);
    expect(onBuilder).toHaveBeenCalledTimes(1);
    expect(onSettings).toHaveBeenCalledTimes(1);
    expect(onQuit).toHaveBeenCalledTimes(1);
  });

  it('navigates with arrow keys, Home, End, and Tab while skipping disabled actions', () => {
    const noop = (): void => {};
    const menu = createPauseMenu({
      resume: { id: 'resume', label: 'Resume', onSelect: noop },
      revert: [
        { id: 'revert-launch', label: 'Revert to launch', disabled: true, onSelect: noop },
        { id: 'revert-builder', label: 'Revert to builder', onSelect: noop },
      ],
      quit: [{ id: 'quit', label: 'Quit', onSelect: noop }],
    });
    mounted.push(menu);
    document.body.append(menu.overlay);

    menu.focusFirst();
    expect(document.activeElement).toBe(menu.buttons[0]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[2]);
    expect(menu.body.dataset.nav).toBe('keyboard');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[3]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[0]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[3]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[0]);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menu.buttons[3]);
  });

  it('closes on Escape and ignores keys when covered by a later overlay or after destroy', () => {
    const onResume = vi.fn();
    const menu = createPauseMenu({
      resume: { id: 'resume', label: 'Resume', onSelect: onResume },
      quit: [{ id: 'quit', label: 'Quit', onSelect: vi.fn() }],
    });
    mounted.push(menu);
    document.body.append(menu.overlay);
    menu.focusFirst();

    const settingsOverlay = document.createElement('div');
    settingsOverlay.className = 'overlay';
    document.body.append(settingsOverlay);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onResume).not.toHaveBeenCalled();

    settingsOverlay.remove();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onResume).toHaveBeenCalledTimes(1);

    menu.destroy();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });
});
