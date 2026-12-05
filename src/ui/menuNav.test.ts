import { describe, expect, it } from 'vitest';
import { handleMenuNavKey, nextNavIndex, visibleNavItems, type MenuKeyEvent, type MenuNavItem } from './menuNav';

interface FakeButton extends MenuNavItem {
  label: string;
  hidden: boolean;
  disabled: boolean;
  focusCount: number;
  clickCount: number;
}

const makeButton = (label: string, hidden = false, disabled = false): FakeButton => ({
  label,
  hidden,
  disabled,
  focusCount: 0,
  clickCount: 0,
  focus() {
    this.focusCount += 1;
  },
  click() {
    this.clickCount += 1;
  },
});

const makeKey = (
  key: string,
  overrides: Partial<Pick<MenuKeyEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'defaultPrevented'>> = {},
): MenuKeyEvent & { prevented: boolean } => {
  const event = {
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    defaultPrevented: false,
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
    ...overrides,
  };
  return event;
};

describe('menuNav', () => {
  it('filters out hidden and disabled menu items', () => {
    const items = [
      makeButton('Continue', true),
      makeButton('New game'),
      makeButton('Load game', false, true),
      makeButton('Settings'),
    ];
    expect(visibleNavItems(items).map((item) => item.label)).toEqual(['New game', 'Settings']);
  });

  it('wraps ArrowDown and ArrowUp indices and clamps Home and End', () => {
    expect(nextNavIndex(-1, 4, 'ArrowDown')).toBe(0);
    expect(nextNavIndex(-1, 4, 'ArrowUp')).toBe(3);
    expect(nextNavIndex(3, 4, 'ArrowDown')).toBe(0);
    expect(nextNavIndex(0, 4, 'ArrowUp')).toBe(3);
    expect(nextNavIndex(2, 4, 'Home')).toBe(0);
    expect(nextNavIndex(1, 4, 'End')).toBe(3);
    expect(nextNavIndex(0, 0, 'ArrowDown')).toBe(-1);
  });

  it('moves focus across visible buttons with Arrow keys, Home, and End', () => {
    const cont = makeButton('Continue', true);
    const fresh = makeButton('New game');
    const load = makeButton('Load game');
    const settings = makeButton('Settings');
    const items = [cont, fresh, load, settings];

    const downFromNone = makeKey('ArrowDown');
    expect(handleMenuNavKey(items, null, downFromNone)).toBe(fresh);
    expect(downFromNone.prevented).toBe(true);
    expect(fresh.focusCount).toBe(1);

    const downNext = makeKey('ArrowDown');
    expect(handleMenuNavKey(items, fresh, downNext)).toBe(load);
    expect(load.focusCount).toBe(1);

    const endKey = makeKey('End');
    expect(handleMenuNavKey(items, fresh, endKey)).toBe(settings);
    expect(settings.focusCount).toBe(1);

    const wrapDown = makeKey('ArrowDown');
    expect(handleMenuNavKey(items, settings, wrapDown)).toBe(fresh);
    expect(fresh.focusCount).toBe(2);

    const wrapUp = makeKey('ArrowUp');
    expect(handleMenuNavKey(items, fresh, wrapUp)).toBe(settings);
    expect(settings.focusCount).toBe(2);

    const homeKey = makeKey('Home');
    expect(handleMenuNavKey(items, settings, homeKey)).toBe(fresh);
    expect(fresh.focusCount).toBe(3);
  });

  it('activates the focused visible button on Enter and ignores unfocused Enter', () => {
    const cont = makeButton('Continue');
    const fresh = makeButton('New game');
    const items = [cont, fresh];

    const unfocusedEnter = makeKey('Enter');
    expect(handleMenuNavKey(items, null, unfocusedEnter)).toBeNull();
    expect(unfocusedEnter.prevented).toBe(false);
    expect(cont.clickCount).toBe(0);

    const focusedEnter = makeKey('Enter');
    expect(handleMenuNavKey(items, fresh, focusedEnter)).toBe(fresh);
    expect(focusedEnter.prevented).toBe(true);
    expect(fresh.clickCount).toBe(1);

    fresh.hidden = true;
    const hiddenEnter = makeKey('Enter');
    expect(handleMenuNavKey(items, fresh, hiddenEnter)).toBeNull();
    expect(fresh.clickCount).toBe(1);
  });

  it('ignores modified, already handled, or unrelated keys', () => {
    const items = [makeButton('Continue'), makeButton('New game')];
    const [first] = items;

    for (const event of [
      makeKey('ArrowDown', { ctrlKey: true }),
      makeKey('ArrowDown', { altKey: true }),
      makeKey('ArrowDown', { metaKey: true }),
      makeKey('ArrowDown', { defaultPrevented: true }),
      makeKey('Escape'),
      makeKey('Tab'),
    ]) {
      expect(handleMenuNavKey(items, first ?? null, event)).toBeNull();
      expect(event.prevented).toBe(false);
    }
  });
});
