import { DEFAULT_SETTINGS, parseSettings, type Settings } from '../settings';

const KEY = 'delta-horizon-settings';

/** Reads the stored settings, falling back to defaults for anything missing or unreadable. */
export function loadSettings(storage: Pick<Storage, 'getItem'> = localStorage): Settings {
  try {
    const text = storage.getItem(KEY);
    return text === null ? DEFAULT_SETTINGS : parseSettings(JSON.parse(text));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Stores the settings. A browser that refuses (private mode, full storage) is not an error worth stopping for. */
export function saveSettings(settings: Settings, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // The settings still apply for this session.
  }
}
