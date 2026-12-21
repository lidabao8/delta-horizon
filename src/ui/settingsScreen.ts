import { ACTIONS, ACTION_LABELS, describeAction, type Action, type KeyBinding } from '../app/bindings';
import {
  DEFAULT_SETTINGS,
  MAX_UI_SCALE,
  MIN_UI_SCALE,
  bindingConflicts,
  rebind,
  type GraphicsQuality,
  type Settings,
} from '../app/settings';
import { el } from './dom';
import type { Overlay } from './overlay';

export interface SettingsHost {
  get(): Settings;
  /** Applies and stores new settings at once. */
  set(settings: Settings): void;
  toggleFullscreen(): void;
  close(): void;
}

const MODIFIER_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);

/**
 * Waits for the player to press the key (or key with modifiers) they want.
 * A modifier pressed and released on its own counts as that key. Escape
 * cancels and resolves to null.
 */
function captureKey(): Promise<KeyBinding | null> {
  return new Promise((resolve) => {
    let loneModifier: string | null = null;
    const done = (binding: KeyBinding | null): void => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      resolve(binding);
    };
    const onDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        done(null);
      } else if (MODIFIER_CODES.has(event.code)) {
        loneModifier = event.code;
      } else if (event.code) {
        done({
          code: event.code,
          ...(event.shiftKey ? { shift: true } : {}),
          ...(event.altKey ? { alt: true } : {}),
          ...(event.metaKey ? { meta: true } : {}),
        });
      }
    };
    const onUp = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (loneModifier === event.code) done({ code: event.code });
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
  });
}

const section = (title: string, ...rows: HTMLElement[]): HTMLElement => {
  const element = el('section', 'settings-section');
  element.append(el('h3', 'panel-title', title), ...rows);
  return element;
};

const row = (label: string, control: HTMLElement, note = ''): HTMLElement => {
  const element = el('label', 'settings-row');
  const text = el('span', 'settings-label', label);
  if (note) text.append(el('span', 'settings-note', note));
  element.append(text, control);
  return element;
};

function slider(min: number, max: number, step: number, value: number, format: (value: number) => string, onChange: (value: number) => void): HTMLElement {
  const wrap = el('span', 'settings-slider');
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  const readout = el('span', 'readout-value', format(value));
  input.addEventListener('input', () => {
    readout.textContent = format(Number(input.value));
    onChange(Number(input.value));
  });
  wrap.append(input, readout);
  return wrap;
}

function checkbox(checked: boolean, onChange: (checked: boolean) => void): HTMLElement {
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return input;
}

const percent = (value: number): string => `${Math.round(value * 100)}%`;

/** Shows the settings screen. Every change applies and is stored straight away. */
export function showSettings(overlay: Overlay, host: SettingsHost): void {
  const refresh = (): void => showSettings(overlay, host);
  const settings = host.get();
  const change = (next: Partial<Settings>): void => host.set({ ...host.get(), ...next });

  // Controls: one row per action, with the key it is bound to.
  const controls = el('div', 'settings-controls');
  for (const action of ACTIONS) {
    const key = el('button', 'button button-small settings-key', describeAction(settings.bindings, action));
    key.type = 'button';
    key.title = 'Click, then press the new key. Esc cancels.';
    key.addEventListener('click', () => {
      key.textContent = 'Press a key…';
      key.classList.add('settings-key-waiting');
      void captureKey().then((binding) => {
        if (binding) host.set(rebind(host.get(), action as Action, binding));
        refresh();
      });
    });
    const item = el('div', 'settings-control');
    item.append(el('span', undefined, ACTION_LABELS[action]), key);
    controls.append(item);
  }
  const conflicts = bindingConflicts(settings.bindings);
  const warning = el('div', 'settings-warning');
  for (const conflict of conflicts) {
    warning.append(
      el('div', undefined, `${conflict.key} is bound to ${conflict.actions.map((action) => ACTION_LABELS[action].toLowerCase()).join(' and ')}.`),
    );
  }
  const reset = el('button', 'button button-small', 'Reset controls to defaults');
  reset.type = 'button';
  reset.addEventListener('click', () => {
    change({ bindings: DEFAULT_SETTINGS.bindings });
    refresh();
  });

  const quality = el('select', 'settings-select');
  for (const [value, label] of [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as const) {
    const option = el('option', undefined, label);
    option.value = value;
    option.selected = settings.graphics === value;
    quality.append(option);
  }
  quality.addEventListener('change', () => change({ graphics: quality.value as GraphicsQuality }));
  const fullscreen = el('button', 'button button-small', 'Switch fullscreen on or off');
  fullscreen.type = 'button';
  fullscreen.addEventListener('click', host.toggleFullscreen);

  const resetHints = el('button', 'button button-small', 'Show all hints again');
  resetHints.type = 'button';
  resetHints.addEventListener('click', () => {
    change({ hintsSeen: [] });
    resetHints.textContent = 'Hints will be shown again';
  });

  const body = el('div', 'settings');
  body.append(
    section(
      'Display',
      row('Interface size', slider(MIN_UI_SCALE, MAX_UI_SCALE, 0.05, settings.uiScale, percent, (uiScale) => change({ uiScale })), 'Scales every panel and all text.'),
      row('Graphics quality', quality, 'Star density and effects.'),
      row('3D look', checkbox(settings.look3d, (look3d) => change({ look3d })), 'Draws the flight in 3D: round lit parts, shadows and a tilted camera. The physics stays 2D. Hold the middle mouse button and drag to turn the camera.'),
      row('3D camera tilt', slider(0, 40, 1, settings.tilt3dDeg, (v) => `${Math.round(v)}°`, (tilt3dDeg) => change({ tilt3dDeg })), 'How far the 3D camera looks down on the ship.'),
      row('3D shadows', checkbox(settings.shadows3d, (shadows3d) => change({ shadows3d })), 'Parts cast shadows on each other and on the ground.'),
      row('Fullscreen', fullscreen),
    ),
    section(
      'Audio',
      row('Master volume', slider(0, 1, 0.05, settings.audio.master, percent, (master) => change({ audio: { ...host.get().audio, master } }))),
      row('Effects volume', slider(0, 1, 0.05, settings.audio.effects, percent, (effects) => change({ audio: { ...host.get().audio, effects } }))),
      row('Music volume', slider(0, 1, 0.05, settings.audio.music, percent, (music) => change({ audio: { ...host.get().audio, music } }))),
    ),
    section(
      'Accessibility',
      row('Color-vision-safe colors', checkbox(settings.colorSafe, (colorSafe) => change({ colorSafe })), 'Markers also differ by shape.'),
      row('Snap tank sizes', checkbox(settings.snapTankSizes, (snapTankSizes) => change({ snapTankSizes })), 'In the builder, tank handles move in fixed steps. Off: any size to 0.01 m.'),
      row('End screen after a landing or crash', checkbox(settings.autoEndScreen, (autoEndScreen) => change({ autoEndScreen })), 'On: the flight report opens by itself. Off: keep looking around, then choose End flight in the pause menu.'),
      row('Screen shake', checkbox(settings.screenShake, (screenShake) => change({ screenShake })), 'A small shake at lift-off and staging, a harder one when a vessel crashes.'),
      row('Zoom out into the map', checkbox(settings.zoomIntoMap, (zoomIntoMap) => change({ zoomIntoMap })), 'On: zooming out of the flight view glides into the map. Off: the map is its own screen, opened with M or the Map button.'),
      row('Reduce flashing', checkbox(settings.reducedFlashing, (reducedFlashing) => change({ reducedFlashing })), 'Steadier flames and gentler explosions.'),
    ),
    section(
      'Gameplay',
      row('Offer the tutorial on a new game', checkbox(settings.tutorial, (tutorial) => change({ tutorial }))),
      row('Show hints', checkbox(settings.hints, (hints) => change({ hints }))),
      row('Hints already seen', resetHints),
    ),
    section('Controls', controls, warning, reset),
  );

  // Milestone LF: KSP-style tabs, one section shown at a time; the last tab chosen is remembered while the game runs.
  const sections = [...body.querySelectorAll<HTMLElement>('.settings-section')];
  const tabs = el('div', 'settings-tabs');
  const show = (index: number) => {
    lastSettingsTab = index;
    sections.forEach((section, i) => (section.hidden = i !== index));
    [...tabs.children].forEach((tab, i) => tab.classList.toggle('settings-tab-on', i === index));
  };
  sections.forEach((section, i) => {
    const title = section.querySelector('.panel-title')?.textContent ?? `Tab ${i + 1}`;
    const tab = el('button', 'settings-tab', title);
    tab.type = 'button';
    tab.addEventListener('click', () => show(i));
    tabs.append(tab);
  });
  show(Math.min(lastSettingsTab, sections.length - 1));
  overlay.show('Settings', [tabs, body], [{ label: 'Done', onClick: host.close, primary: true }]);
}

let lastSettingsTab = 0;
