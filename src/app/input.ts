import { actionsForKey, type Action, type Bindings } from './bindings';

/**
 * Turns keyboard events into actions through the bindings table. It tracks
 * which actions are held down and queues the ones that were just pressed.
 * Bound keys do not reach the browser (so F5 does not reload the page).
 */
export class KeyboardInput {
  private readonly heldByCode = new Map<string, readonly Action[]>();
  private pressedQueue: Action[] = [];
  private readonly abort = new AbortController();

  constructor(private bindings: Bindings) {
    const options = { signal: this.abort.signal };
    window.addEventListener('keydown', (event) => this.onKeyDown(event), options);
    window.addEventListener('keyup', (event) => this.heldByCode.delete(event.code || codeFromKey(event.key)), options);
    // Keys released while the window is elsewhere never send keyup.
    window.addEventListener('blur', () => this.releaseAll(), options);
    document.addEventListener('visibilitychange', () => this.releaseAll(), options);
  }

  setBindings(bindings: Bindings): void {
    this.bindings = bindings;
    this.releaseAll();
  }

  /** Actions whose keys are down right now. */
  held(): ReadonlySet<Action> {
    const held = new Set<Action>();
    for (const actions of this.heldByCode.values()) for (const action of actions) held.add(action);
    return held;
  }

  /** Actions pressed since the last call, in order. Holding a key down counts once. */
  takePressed(): Action[] {
    const pressed = this.pressedQueue;
    this.pressedQueue = [];
    return pressed;
  }

  releaseAll(): void {
    this.heldByCode.clear();
  }

  dispose(): void {
    this.abort.abort();
  }

  private onKeyDown(event: KeyboardEvent): void {
    // Typing in a text box is typing, not flying.
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

    const actions = actionsForKey(this.bindings, {
      code: event.code || codeFromKey(event.key),
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
    });
    if (actions.length === 0) return;
    event.preventDefault();
    if (event.repeat) return;
    this.heldByCode.set(event.code || codeFromKey(event.key), actions);
    this.pressedQueue.push(...actions);
  }
}

const PUNCTUATION_CODES: Readonly<Record<string, string>> = {
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ' ': 'Space',
};

/**
 * Some virtual keyboards and automation tools send key events without a
 * physical key code. This recovers the code from the character typed, for
 * the keys the default bindings use.
 */
function codeFromKey(key: string): string {
  if (PUNCTUATION_CODES[key]) return PUNCTUATION_CODES[key];
  if (/^[a-zA-Z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  return key;
}
