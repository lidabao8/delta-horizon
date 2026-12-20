import { TextCell, el } from './dom';

export interface DevScenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/** Where one frame's time went, in milliseconds. */
export interface FrameSplit {
  readonly simMs: number;
  readonly drawMs: number;
  readonly hudMs: number;
}

/**
 * The dev panel's groups (2026-12-05, the user: "reorder and organize the dev panel and make it draggable"), in order, each listing
 * scenario ids in the order shown. A scenario in no group goes under "Other", so a new one is never lost.
 */
export const DEV_GROUPS: readonly { readonly title: string; readonly ids: readonly string[] }[] = [
  { title: 'Launch', ids: ['pad', 'gimbal-pad', 'side-parts'] },
  { title: 'Cradle: orbit and return', ids: ['low-orbit', 'falling', 'reentry', 'inflatable-orbit'] },
  { title: 'Moons and transfers', ids: ['transfer', 'lumen-legs', 'transfer-rust'] },
  {
    title: 'Other worlds',
    ids: ['orbit-ember', 'landed-ember', 'orbit-vesper', 'landed-vesper', 'orbit-rust', 'landed-rust', 'orbit-pip', 'landed-pip', 'orbit-flint', 'landed-flint', 'orbit-ash', 'landed-ash'],
  },
  {
    title: 'Gas giant moons',
    ids: ['orbit-squall', 'landed-squall', 'orbit-gale', 'landed-gale', 'orbit-rime', 'landed-rime', 'orbit-veil', 'landed-veil', 'orbit-glint', 'landed-glint'],
  },
  { title: 'Interstellar', ids: ['interstellar-leaving', 'interstellar-between', 'interstellar-arriving', 'orbit-gloam', 'landed-gloam'] },
  { title: 'Relativity', ids: ['relativity-gloam', 'relativity-crossing', 'relativity-coasting', 'relativity-braking'] },
  { title: 'Antimatter', ids: ['antimatter-station', 'antimatter-beam-core', 'antimatter-catalyzed-rust', 'antimatter-trap-power'] },
  { title: 'Interstellar drives', ids: ['drive-ramjet', 'drive-sail-probe', 'drive-magsail-brake', 'drive-dust-pair'] },
  { title: 'Other targets', ids: ['twins-arriving', 'lantern-orbit', 'lantern-beam', 'maw-orbit', 'maw-falling'] },
  { title: 'Fusion', ids: ['fusion-torch-cradle', 'fusion-tempest', 'fusion-titanus', 'fusion-aster'] },
  { title: 'Rendezvous and docking', ids: ['rendezvous', 'rcs-pair', 'bump', 'docked-pair'] },
  { title: 'Power and link', ids: ['probe-sun', 'probe-shadow', 'probe-dark', 'relay-pair'] },
  { title: 'Career', ids: ['career-pad', 'career-late', 'instruments'] },
  { title: 'Performance and tools', ids: ['crowd'] },
];

const FOLD_KEY = 'delta-horizon-dev-folds';

function readFolds(): Record<string, boolean> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(FOLD_KEY) ?? '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** The scenarios sorted into the panel's groups, in order; those in no group last, under "Other". */
export function devGroups(scenarios: readonly DevScenario[]): { title: string; scenarios: DevScenario[] }[] {
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
  const placed = new Set<string>();
  const groups = DEV_GROUPS.map((group) => ({
    title: group.title,
    scenarios: group.ids.flatMap((id) => {
      const scenario = byId.get(id);
      if (!scenario || placed.has(id)) return [];
      placed.add(id);
      return [scenario];
    }),
  }));
  const rest = scenarios.filter((scenario) => !placed.has(scenario.id));
  if (rest.length > 0) groups.push({ title: 'Other', scenarios: [...rest] });
  return groups;
}

/** The dev panel: frame rate and the test scenarios to load, in folding groups. In every build; closed at start on the published page (2026-12-15). */
export class DevMenu {
  readonly element = el('div', 'dev-menu');
  private readonly fps: TextCell;
  private readonly split: TextCell;
  private readonly frameTimes: number[] = [];
  private readonly splits: FrameSplit[] = [];

  constructor(scenarios: readonly DevScenario[], onLoad: (id: string) => void) {
    // The head is the panel's title bar: it is dragged by it.
    const head = el('div', 'dev-head');
    head.append(el('span', 'dev-title', 'Dev'));
    const fps = el('span', 'dev-fps', '');
    head.append(fps);
    this.fps = new TextCell(fps);
    const split = el('div', 'dev-split', '');
    split.title = 'Milliseconds per frame, averaged over the last second: the sim (its steps), drawing (PixiJS) and the HUD';
    this.split = new TextCell(split);
    const list = el('div', 'dev-list');
    this.element.append(head, split, list);

    const folds = readFolds();
    for (const group of devGroups(scenarios)) {
      if (group.scenarios.length === 0) continue;
      const section = el('div', 'dev-group');
      const toggle = el('button', 'dev-group-head', '');
      toggle.type = 'button';
      const body = el('div', 'dev-group-body');
      const setOpen = (open: boolean): void => {
        body.hidden = !open;
        toggle.textContent = `${open ? '▾' : '▸'} ${group.title} (${group.scenarios.length})`;
      };
      setOpen(folds[group.title] !== false);
      toggle.addEventListener('click', () => {
        setOpen(body.hidden === true);
        const next = readFolds();
        next[group.title] = body.hidden !== true;
        try {
          globalThis.localStorage?.setItem(FOLD_KEY, JSON.stringify(next));
        } catch {
          // Folding still works for this session.
        }
        toggle.blur();
      });
      for (const scenario of group.scenarios) {
        const button = el('button', 'button button-small', scenario.name);
        button.type = 'button';
        button.title = scenario.description;
        button.addEventListener('click', () => {
          onLoad(scenario.id);
          button.blur();
        });
        body.append(button);
      }
      section.append(toggle, body);
      list.append(section);
    }
    // Milestone PA: every part in every state, at three zooms.
    // The part gallery is a dev-server page only: the published build has no gallery.html.
    if (import.meta.env.DEV) {
      const gallery = el('a', 'button button-small', 'Part gallery');
      gallery.setAttribute('href', '/gallery.html');
      gallery.setAttribute('target', '_blank');
      list.append(gallery);
    }
    // 3D look plan, L0 (2026-12-20): the 3D part gallery is published with the game, next to index.html.
    const gallery3d = el('a', 'button button-small', '3D part gallery');
    gallery3d.setAttribute('href', 'gallery3d.html');
    gallery3d.setAttribute('target', '_blank');
    list.append(gallery3d);
    this.element.append(el('div', 'dev-hint', '` hides this panel · drag it by its title'));
  }

  toggle(): void {
    this.element.hidden = !this.element.hidden;
  }

  /** Records one frame's duration and shows the average rate over the last second or so. */
  recordFrame(frameS: number, split?: FrameSplit): void {
    if (frameS <= 0) return;
    this.frameTimes.push(frameS);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    const average = this.frameTimes.reduce((sum, time) => sum + time, 0) / this.frameTimes.length;
    const worst = Math.max(...this.frameTimes);
    this.fps.set(`${(1 / average).toFixed(0)} fps · worst ${(worst * 1000).toFixed(0)} ms`);
    if (!split) return;
    this.splits.push(split);
    if (this.splits.length > 60) this.splits.shift();
    const mean = (key: keyof FrameSplit) => this.splits.reduce((sum, item) => sum + item[key], 0) / this.splits.length;
    this.split.set(`sim ${mean('simMs').toFixed(2)} · draw ${mean('drawMs').toFixed(2)} · HUD ${mean('hudMs').toFixed(2)} ms`);
  }
}
