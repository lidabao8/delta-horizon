import { TextCell, el } from './dom';

/** One vessel as the tracking station lists it. */
export interface TrackedVessel {
  readonly id: string;
  readonly name: string;
  /** Where it is and what it is doing, in a few words. */
  readonly status: string;
  readonly canRecover: boolean;
}

export interface TrackingActions {
  fly(id: string): void;
  focus(id: string): void;
  /** Recovers a vessel landed at home, or ends the flight of any other. */
  remove(id: string): void;
  back(): void;
}

/** The tracking station's side panel: the date, the warp level and a list of every vessel. */
export class TrackingPanel {
  readonly element = el('div', 'builder-panel tracking-panel');
  private readonly clock: TextCell;
  private readonly list = el('div', 'tracking-list');
  private listKey = '';

  constructor(private readonly actions: TrackingActions) {
    const clock = el('div', 'tracking-clock');
    this.clock = new TextCell(clock);
    const back = el('button', 'button', 'Back to space center');
    back.type = 'button';
    back.addEventListener('click', actions.back);
    this.element.append(
      el('div', 'panel-title', 'Tracking station'),
      clock,
      el('div', 'panel-title', 'Flights'),
      this.list,
      el('div', 'builder-hint', 'Timewarp works here: , and . change it, / stops it. Click a vessel on the map to center on it.'),
      back,
    );
  }

  update(clock: string, vessels: readonly TrackedVessel[], debrisCount: number): void {
    this.clock.set(clock);
    const key = JSON.stringify([vessels, debrisCount]);
    if (key === this.listKey) return;
    this.listKey = key;
    this.list.replaceChildren();
    if (vessels.length === 0) this.list.append(el('div', 'builder-empty', 'No flights in progress.'));

    for (const vessel of vessels) {
      const item = el('div', 'tracking-item');
      const name = el('button', 'tracking-name', vessel.name);
      name.type = 'button';
      name.title = 'Center the map on this vessel';
      name.addEventListener('click', () => this.actions.focus(vessel.id));
      item.append(name, el('div', 'tracking-status', vessel.status));
      const buttons = el('div', 'builder-row');
      const add = (label: string, onClick: () => void): void => {
        // Milestone LF: KSP's coloured action buttons: Fly green, Recover orange, End flight red.
        const tone = label === 'Fly' ? 'track-fly' : label === 'Recover' ? 'track-recover' : 'track-end';
        const button = el('button', `button button-small ${tone}`, label);
        button.type = 'button';
        button.addEventListener('click', onClick);
        buttons.append(button);
      };
      add('Fly', () => this.actions.fly(vessel.id));
      add(vessel.canRecover ? 'Recover' : 'End flight', () => this.actions.remove(vessel.id));
      item.append(buttons);
      this.list.append(item);
    }
    if (debrisCount > 0) {
      this.list.append(el('div', 'builder-hint', debrisCount === 1 ? '1 piece of debris' : `${debrisCount} pieces of debris`));
    }
  }
}
