import { SAS_MODES, isTargetMode, type SasMode } from '../../sim/flight/sas';
import type { Command } from '../../sim/world/commands';
import { el, svg } from '../dom';

const LABELS: Readonly<Record<SasMode, string>> = {
  off: 'Off',
  hold: 'Hold',
  prograde: 'Prograde',
  retrograde: 'Retrograde',
  maneuver: 'Maneuver',
  target: 'Target',
  antiTarget: 'Anti-target',
  radialIn: 'Radial in',
  radialOut: 'Radial out',
};

/** What the SAS menu is drawn from. */
export interface SasMenuInput {
  readonly current: SasMode;
  /** The modes this game allows (in a career, those researched). */
  readonly allowed: readonly SasMode[];
  readonly hasNode: boolean;
  /** Whether a target is set: the target modes need one. Left out counts as none. */
  readonly hasTarget?: boolean;
  /** The research that unlocks each mode needing one, by name. */
  readonly unlocks: Partial<Record<SasMode, string>>;
  /** The key that cycles SAS, for the tooltips. */
  readonly key?: string;
}

/** One icon's state. */
export interface SasMenuItem {
  readonly mode: SasMode;
  readonly lit: boolean;
  /** Not researched in this career. */
  readonly locked: boolean;
  /** Researched but not usable now (maneuver with no node, the target modes with no target). */
  readonly disabled: boolean;
  readonly title: string;
}

/**
 * The SAS menu's icons, one per mode in the T key's order. A locked mode
 * names the research that unlocks it; maneuver is disabled without a node,
 * as the T key skips it then.
 */
export function sasMenuItems(input: SasMenuInput): SasMenuItem[] {
  return SAS_MODES.map((mode) => {
    const locked = !input.allowed.includes(mode);
    const noNode = mode === 'maneuver' && !input.hasNode;
    const noTarget = isTargetMode(mode) && !input.hasTarget;
    const disabled = !locked && (noNode || noTarget);
    const label = `SAS ${LABELS[mode]}`;
    const title = locked
      ? `${label}: needs the ${input.unlocks[mode] ?? 'Docking'} research`
      : noNode
        ? `${label}: place a maneuver node on the map first`
        : noTarget
          ? `${label}: choose a target first (on the map, or with the target key)`
          : `${label}${input.key ? ` (${input.key} cycles)` : ''}`;
    return { mode, lit: mode === input.current, locked, disabled, title };
  });
}

/** The command a click on an icon sends, or null when the icon does nothing. The same command the T key sends. */
export function sasMenuCommand(item: SasMenuItem): Command | null {
  if (item.locked || item.disabled || item.lit) return null;
  return { type: 'setSasMode', mode: item.mode };
}

/** Each mode's icon, drawn in a 24 × 24 box; they differ by shape, not only by color. */
function icon(mode: SasMode): SVGSVGElement {
  const root = svg('svg', { viewBox: '-12 -12 24 24', class: `sas-icon sas-icon-${mode}`, 'aria-hidden': 'true' });
  switch (mode) {
    case 'off':
      root.append(svg('circle', { r: 7 }), svg('line', { x1: -5, y1: 5, x2: 5, y2: -5 }));
      break;
    case 'hold':
      root.append(svg('rect', { x: -6, y: -6, width: 12, height: 12, rx: 1.5 }), svg('circle', { r: 1.8, class: 'sas-dot' }));
      break;
    case 'prograde':
      root.append(
        svg('circle', { r: 5 }),
        svg('line', { x1: 0, y1: -5, x2: 0, y2: -10 }),
        svg('line', { x1: -5, y1: 0, x2: -10, y2: 0 }),
        svg('line', { x1: 5, y1: 0, x2: 10, y2: 0 }),
      );
      break;
    case 'retrograde':
      root.append(svg('circle', { r: 6 }), svg('line', { x1: -4.2, y1: -4.2, x2: 4.2, y2: 4.2 }), svg('line', { x1: 4.2, y1: -4.2, x2: -4.2, y2: 4.2 }));
      break;
    case 'maneuver':
      root.append(svg('path', { d: 'M 0 -8 L 7 0 L 0 8 L -7 0 Z' }));
      break;
    case 'radialOut':
      // A dot with three short spokes outward.
      root.append(
        svg('circle', { r: 2.5, class: 'sas-dot' }),
        svg('line', { x1: 0, y1: -4.5, x2: 0, y2: -9 }),
        svg('line', { x1: 3.9, y1: 2.25, x2: 7.8, y2: 4.5 }),
        svg('line', { x1: -3.9, y1: 2.25, x2: -7.8, y2: 4.5 }),
      );
      break;
    case 'radialIn':
      // A ring with three spokes pointing in.
      root.append(
        svg('circle', { r: 8 }),
        svg('line', { x1: 0, y1: -8, x2: 0, y2: -3 }),
        svg('line', { x1: 6.9, y1: 4, x2: 2.6, y2: 1.5 }),
        svg('line', { x1: -6.9, y1: 4, x2: -2.6, y2: 1.5 }),
      );
      break;
    case 'target':
      // A hexagon, as the target's marker on the dial, with a dot.
      root.append(svg('path', { d: 'M 7 0 L 3.5 6.1 L -3.5 6.1 L -7 0 L -3.5 -6.1 L 3.5 -6.1 Z' }), svg('circle', { r: 1.8, class: 'sas-dot' }));
      break;
    case 'antiTarget':
      // A hexagon crossed out.
      root.append(
        svg('path', { d: 'M 7 0 L 3.5 6.1 L -3.5 6.1 L -7 0 L -3.5 -6.1 L 3.5 -6.1 Z' }),
        svg('line', { x1: -3.5, y1: -3.5, x2: 3.5, y2: 3.5 }),
        svg('line', { x1: 3.5, y1: -3.5, x2: -3.5, y2: 3.5 }),
      );
      break;
  }
  return root;
}

/** A column of clickable SAS icons beside the attitude indicator. */
export class SasMenu {
  readonly element = el('div', 'sas-menu');
  private readonly buttons = new Map<SasMode, HTMLButtonElement>();
  private items: SasMenuItem[] = [];
  private lastKey = '';

  constructor(onCommand: (command: Command) => void) {
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'SAS mode');
    for (const mode of SAS_MODES) {
      const button = el('button', 'sas-button');
      button.type = 'button';
      button.tabIndex = -1;
      button.dataset['mode'] = mode;
      button.append(icon(mode));
      // Keep keyboard focus where it was: a focused button would take the Space key (stage) as a click.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        const item = this.items.find((candidate) => candidate.mode === mode);
        const command = item ? sasMenuCommand(item) : null;
        if (command) onCommand(command);
      });
      this.buttons.set(mode, button);
      this.element.append(button);
    }
  }

  update(input: SasMenuInput): void {
    this.items = sasMenuItems(input);
    const key = this.items.map((item) => `${item.lit ? 1 : 0}${item.locked ? 1 : 0}${item.disabled ? 1 : 0}${item.title}`).join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;
    for (const item of this.items) {
      const button = this.buttons.get(item.mode)!;
      button.classList.toggle('sas-lit', item.lit);
      button.classList.toggle('sas-locked', item.locked);
      button.classList.toggle('sas-disabled', item.disabled);
      button.title = item.title;
      button.setAttribute('aria-label', item.title);
      button.setAttribute('aria-pressed', String(item.lit));
    }
  }
}
