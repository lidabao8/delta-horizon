import { ACTIONS, DEFAULT_BINDINGS, describeBinding, type Action, type Bindings, type KeyBinding } from './bindings';

export type GraphicsQuality = 'low' | 'medium' | 'high';

/** The player's settings. Stored separately from saves, and shared by every game. */
export interface Settings {
  readonly version: 1;
  readonly bindings: Bindings;
  /** 0.75 to 2: scales every panel and all text. */
  readonly uiScale: number;
  readonly graphics: GraphicsQuality;
  /** Volumes, 0 to 1. */
  readonly audio: { readonly master: number; readonly effects: number; readonly music: number };
  /** Use colours that stay distinct with the common forms of colour blindness. */
  readonly colorSafe: boolean;
  /** Tone down flicker and flashes. */
  readonly reducedFlashing: boolean;
  /** The builder snaps tank sizes to fixed steps (on); off, sizes follow the pointer to 0.01 m. */
  readonly snapTankSizes: boolean;
  /** A landing or a crash shows its end screen by itself (on, default); off, the flight goes on until the player chooses "End flight" in the pause menu. */
  readonly autoEndScreen: boolean;
  /** The camera shakes at lift-off, staging and crashes (on, default). */
  readonly screenShake: boolean;
  /** Zooming out of the flight view glides into the map (on, default); off, the map is a separate screen opened with M or the Map button, as in KSP or SFS. */
  readonly zoomIntoMap: boolean;
  /** Offer the guided first launch on a new game. */
  readonly tutorial: boolean;
  /** Show one-time hints. */
  readonly hints: boolean;
  /** 3D look plan, L1 (2026-12-21): draw the flight in 3D (lit models, tilted camera) over the same 2D physics. Off: the 2D look. */
  readonly look3d: boolean;
  /** How far the 3D camera is tilted from straight on (degrees, 0 to 40). */
  readonly tilt3dDeg: number;
  /** Shadows between parts in the 3D look. */
  readonly shadows3d: boolean;
  /** The hints already shown. */
  readonly hintsSeen: readonly string[];
}

export const MIN_UI_SCALE = 0.75;
export const MAX_UI_SCALE = 2;

/** The flight HUD's width and the height the panels need at 100%, in CSS pixels. */
const HUD_WIDTH_AT_1X_PX = 720;
const LAYOUT_HEIGHT_AT_1X_PX = 460;

/**
 * The interface scale actually used: the player's choice, reduced if the
 * window is too small for the panels at that size, but never below the minimum.
 */
export function effectiveUiScale(chosen: number, windowWidthPx: number, windowHeightPx: number): number {
  const fits = Math.min(windowWidthPx / HUD_WIDTH_AT_1X_PX, windowHeightPx / LAYOUT_HEIGHT_AT_1X_PX);
  return Math.max(MIN_UI_SCALE, Math.min(chosen, fits));
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  bindings: DEFAULT_BINDINGS,
  uiScale: 1,
  graphics: 'high',
  audio: { master: 0.8, effects: 0.8, music: 0.5 },
  colorSafe: false,
  reducedFlashing: false,
  snapTankSizes: true,
  autoEndScreen: true,
  screenShake: true,
  zoomIntoMap: true,
  tutorial: true,
  hints: true,
  hintsSeen: [],
  look3d: false,
  tilt3dDeg: 15,
  shadows3d: true,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const numberIn = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

const flag = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

function parseBinding(raw: unknown): KeyBinding | null {
  if (!isRecord(raw) || typeof raw['code'] !== 'string' || raw['code'] === '') return null;
  return {
    code: raw['code'],
    ...(raw['shift'] === true ? { shift: true } : {}),
    ...(raw['alt'] === true ? { alt: true } : {}),
    ...(raw['meta'] === true ? { meta: true } : {}),
  };
}

/**
 * Reads stored bindings. An action that is missing (added in a newer version)
 * or unreadable gets its default; an action the game no longer has is dropped.
 */
function parseBindings(raw: unknown): Bindings {
  const stored = isRecord(raw) ? raw : {};
  const bindings = {} as Record<Action, readonly KeyBinding[]>;
  for (const action of ACTIONS) {
    const list = stored[action];
    bindings[action] = Array.isArray(list)
      ? list.map(parseBinding).filter((binding): binding is KeyBinding => binding !== null)
      : DEFAULT_BINDINGS[action];
  }
  return bindings;
}

/**
 * Reads stored settings, whatever state they are in. Anything missing,
 * of the wrong type, out of range or unknown falls back to its default, so
 * settings written by an older or newer version never stop the game.
 */
export function parseSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const audio = isRecord(raw['audio']) ? raw['audio'] : {};
  const graphics = raw['graphics'];
  return {
    version: 1,
    bindings: parseBindings(raw['bindings']),
    uiScale: numberIn(raw['uiScale'], MIN_UI_SCALE, MAX_UI_SCALE, DEFAULT_SETTINGS.uiScale),
    graphics: graphics === 'low' || graphics === 'medium' || graphics === 'high' ? graphics : DEFAULT_SETTINGS.graphics,
    audio: {
      master: numberIn(audio['master'], 0, 1, DEFAULT_SETTINGS.audio.master),
      effects: numberIn(audio['effects'], 0, 1, DEFAULT_SETTINGS.audio.effects),
      music: numberIn(audio['music'], 0, 1, DEFAULT_SETTINGS.audio.music),
    },
    colorSafe: flag(raw['colorSafe'], DEFAULT_SETTINGS.colorSafe),
    reducedFlashing: flag(raw['reducedFlashing'], DEFAULT_SETTINGS.reducedFlashing),
    snapTankSizes: flag(raw['snapTankSizes'], DEFAULT_SETTINGS.snapTankSizes),
    autoEndScreen: flag(raw['autoEndScreen'], DEFAULT_SETTINGS.autoEndScreen),
    screenShake: flag(raw['screenShake'], DEFAULT_SETTINGS.screenShake),
    zoomIntoMap: flag(raw['zoomIntoMap'], DEFAULT_SETTINGS.zoomIntoMap),
    tutorial: flag(raw['tutorial'], DEFAULT_SETTINGS.tutorial),
    hints: flag(raw['hints'], DEFAULT_SETTINGS.hints),
    look3d: flag(raw['look3d'], DEFAULT_SETTINGS.look3d),
    tilt3dDeg: numberIn(raw['tilt3dDeg'], 0, 40, DEFAULT_SETTINGS.tilt3dDeg),
    shadows3d: flag(raw['shadows3d'], DEFAULT_SETTINGS.shadows3d),
    hintsSeen: Array.isArray(raw['hintsSeen'])
      ? raw['hintsSeen'].filter((hint): hint is string => typeof hint === 'string')
      : [],
  };
}

/** Sets an action's binding to a single key, replacing whatever it had. */
export const rebind = (settings: Settings, action: Action, binding: KeyBinding): Settings => ({
  ...settings,
  bindings: { ...settings.bindings, [action]: [binding] },
});

/** A key that more than one action is bound to. */
export interface BindingConflict {
  /** The key, as shown to the player: "Z", "Cmd+Z". */
  readonly key: string;
  readonly actions: readonly Action[];
}

/** Every key bound to two or more actions. A key with different modifiers counts as a different key. */
export function bindingConflicts(bindings: Bindings): BindingConflict[] {
  const byKey = new Map<string, Action[]>();
  for (const action of ACTIONS) {
    for (const key of new Set(bindings[action].map(describeBinding))) {
      byKey.set(key, [...(byKey.get(key) ?? []), action]);
    }
  }
  return [...byKey].filter(([, actions]) => actions.length > 1).map(([key, actions]) => ({ key, actions }));
}
