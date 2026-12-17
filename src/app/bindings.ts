/**
 * The bindings table. Every control is a named action; keys map to actions
 * here and nowhere else, so any of them can be rebound.
 */

export const ACTION_LABELS = {
  rotateLeft: 'Rotate left',
  rotateRight: 'Rotate right',
  throttleUp: 'Throttle up',
  throttleDown: 'Throttle down',
  throttleFull: 'Full throttle',
  throttleCut: 'Cut throttle',
  stage: 'Activate next stage',
  toggleLegs: 'Deploy or stow landing legs',
  toggleRcs: 'Switch RCS on or off',
  cycleSas: 'Cycle SAS mode',
  toggleVelocityReference: 'Switch velocity reference (orbit / surface)',
  toggleMap: 'Toggle map view',
  toggleMapScope: 'Map: switch between the local view and the whole system',
  warpDown: 'Timewarp down',
  warpUp: 'Timewarp up',
  warpStop: 'Stop timewarp',
  warpToApoapsis: 'Warp to the next apoapsis',
  warpToPeriapsis: 'Warp to the next periapsis',
  warpToSoi: 'Warp to the next change of sphere of influence',
  toggleEngineerPanel: "Toggle the engineer's panel",
  previousVessel: 'Switch to previous vessel in range',
  nextVessel: 'Switch to next vessel in range',
  cycleTarget: 'Target the next vessel in range (then none)',
  rcsForward: 'RCS: move forward (toward the nose)',
  rcsBack: 'RCS: move back (toward the tail)',
  rcsLeft: "RCS: move to the vessel's left",
  rcsRight: "RCS: move to the vessel's right",
  togglePumpPanel: 'Open or close the propellant pump',
  pause: 'Pause menu',
  quicksave: 'Quicksave',
  quickload: 'Quickload',
  deleteSelected: 'Delete the selected part or node',
  toggleSymmetry: 'Mirror symmetry on or off (builder)',
  rotatePart: 'Turn the carried or selected part a quarter turn counter-clockwise (builder)',
  rotatePartBack: 'Turn the carried or selected part a quarter turn clockwise (builder)',
  flipPart: 'Flip the carried or selected part left for right (builder)',
  undo: 'Undo (builder)',
  redo: 'Redo (builder)',
  cycleCamera: 'Camera: Auto, Chase (nose up) or Free (north up); in the builder, pick up a new part like the one under the pointer',
  zoomToFit: 'Zoom to fit the vessel or rocket',
  actionGroup1: 'Action group 1',
  actionGroup2: 'Action group 2',
  actionGroup3: 'Action group 3',
  actionGroup4: 'Action group 4',
  actionGroup5: 'Action group 5',
  actionGroup6: 'Action group 6',
  actionGroup7: 'Action group 7',
  actionGroup8: 'Action group 8',
  actionGroup9: 'Action group 9',
} as const;

export type Action = keyof typeof ACTION_LABELS;

export const ACTIONS = Object.keys(ACTION_LABELS) as Action[];

/** One key, or one key with modifiers, identified by its physical position (`KeyboardEvent.code`). */
export interface KeyBinding {
  readonly code: string;
  readonly shift?: boolean;
  readonly alt?: boolean;
  /** Command on a Mac. */
  readonly meta?: boolean;
}

export type Bindings = Readonly<Record<Action, readonly KeyBinding[]>>;

export const DEFAULT_BINDINGS: Bindings = {
  rotateLeft: [{ code: 'KeyA' }],
  rotateRight: [{ code: 'KeyD' }],
  throttleUp: [{ code: 'ShiftLeft' }, { code: 'ShiftRight' }],
  throttleDown: [{ code: 'ControlLeft' }, { code: 'ControlRight' }],
  throttleFull: [{ code: 'KeyZ' }],
  throttleCut: [{ code: 'KeyX' }],
  stage: [{ code: 'Space' }],
  cycleSas: [{ code: 'KeyT' }],
  toggleLegs: [{ code: 'KeyG' }],
  toggleRcs: [{ code: 'KeyB' }],
  toggleVelocityReference: [{ code: 'KeyV' }],
  toggleMap: [{ code: 'KeyM' }],
  toggleMapScope: [{ code: 'KeyN' }],
  warpDown: [{ code: 'Comma' }],
  warpUp: [{ code: 'Period' }],
  warpStop: [{ code: 'Slash' }],
  warpToApoapsis: [{ code: 'KeyJ' }],
  warpToPeriapsis: [{ code: 'KeyK' }],
  warpToSoi: [{ code: 'KeyL' }],
  toggleEngineerPanel: [{ code: 'Tab' }],
  previousVessel: [{ code: 'BracketLeft' }],
  nextVessel: [{ code: 'BracketRight' }],
  cycleTarget: [{ code: 'KeyY' }],
  rcsForward: [{ code: 'ArrowUp' }],
  rcsBack: [{ code: 'ArrowDown' }],
  rcsLeft: [{ code: 'ArrowLeft' }],
  rcsRight: [{ code: 'ArrowRight' }],
  togglePumpPanel: [{ code: 'KeyP' }],
  pause: [{ code: 'Escape' }],
  quicksave: [{ code: 'F5' }],
  quickload: [{ code: 'F9' }],
  deleteSelected: [{ code: 'Delete' }, { code: 'Backspace' }],
  toggleSymmetry: [{ code: 'KeyR' }],
  rotatePart: [{ code: 'KeyE' }],
  rotatePartBack: [{ code: 'KeyQ' }],
  flipPart: [{ code: 'KeyF' }],
  undo: [{ code: 'KeyZ', meta: true }],
  redo: [{ code: 'KeyZ', meta: true, shift: true }],
  cycleCamera: [{ code: 'KeyC' }],
  zoomToFit: [{ code: 'KeyH' }],
  actionGroup1: [{ code: 'Digit1' }],
  actionGroup2: [{ code: 'Digit2' }],
  actionGroup3: [{ code: 'Digit3' }],
  actionGroup4: [{ code: 'Digit4' }],
  actionGroup5: [{ code: 'Digit5' }],
  actionGroup6: [{ code: 'Digit6' }],
  actionGroup7: [{ code: 'Digit7' }],
  actionGroup8: [{ code: 'Digit8' }],
  actionGroup9: [{ code: 'Digit9' }],
};

/** The parts of a keyboard event that bindings look at. */
export interface KeyEventLike {
  readonly code: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

const modifierCount = (binding: KeyBinding): number =>
  (binding.shift ? 1 : 0) + (binding.alt ? 1 : 0) + (binding.meta ? 1 : 0);

/**
 * The actions a key event triggers. Command and Option must match exactly,
 * so Cmd+R still reloads the page. Shift is itself a game key (throttle up),
 * so a binding without Shift still fires while Shift is held; when a binding
 * with Shift also matches, the more specific one wins.
 */
export function actionsForKey(bindings: Bindings, event: KeyEventLike): Action[] {
  let best = -1;
  let matches: Action[] = [];
  for (const action of ACTIONS) {
    for (const binding of bindings[action]) {
      if (binding.code !== event.code) continue;
      if (Boolean(binding.meta) !== event.metaKey || Boolean(binding.alt) !== event.altKey) continue;
      if (binding.shift && !event.shiftKey) continue;
      const specificity = modifierCount(binding);
      if (specificity > best) {
        best = specificity;
        matches = [action];
      } else if (specificity === best && !matches.includes(action)) {
        matches.push(action);
      }
    }
  }
  return matches;
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Option',
  AltRight: 'Option',
  MetaLeft: 'Cmd',
  MetaRight: 'Cmd',
  Space: 'Space',
  Escape: 'Esc',
  Tab: 'Tab',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

/** A readable name for a key code: "A", "7", "F5", "Shift", ",". */
export function keyName(code: string): string {
  const named = KEY_NAMES[code];
  if (named) return named;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

/** A readable name for one binding: "Z", "Cmd+Z", "Shift+Cmd+Z". */
export const describeBinding = (binding: KeyBinding): string =>
  [binding.shift ? 'Shift' : '', binding.alt ? 'Option' : '', binding.meta ? 'Cmd' : '', keyName(binding.code)]
    .filter(Boolean)
    .join('+');

/** All the keys bound to an action, for the controls reference: "Shift", "Delete / Backspace". */
export function describeAction(bindings: Bindings, action: Action): string {
  const names = [...new Set(bindings[action].map(describeBinding))];
  return names.length > 0 ? names.join(' / ') : 'Not bound';
}
