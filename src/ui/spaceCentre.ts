import { TextCell, el } from './dom';
import { guideTarget } from './guide';

export interface SpaceCentreActions {
  openBuilder(): void;
  openLaunchpad(): void;
  openTrackingStation(): void;
  saveGame(): void;
  loadGame(): void;
  mainMenu(): void;
}

/** The space centre: the hub between flights. It shows the date and leads to the builder, the launchpad and the tracking station. */
export class SpaceCentre {
  readonly element = el('div', 'space-centre');
  private readonly date: TextCell;
  private readonly flights: TextCell;

  constructor(actions: SpaceCentreActions) {
    const panel = el('div', 'space-centre-panel');
    panel.append(el('h1', 'space-centre-title', 'Space Centre'));
    const date = el('div', 'space-centre-date');
    const flights = el('div', 'space-centre-flights');
    this.date = new TextCell(date);
    this.flights = new TextCell(flights);
    panel.append(date, flights);

    const places: [string, string, () => void][] = [
      ['Builder', 'Design a rocket, then launch it.', actions.openBuilder],
      ['Launchpad', 'Launch a design from your library.', actions.openLaunchpad],
      ['Tracking station', 'See every flight, and fly, recover or end one.', actions.openTrackingStation],
    ];
    const grid = el('div', 'space-centre-places');
    for (const [name, description, open] of places) {
      const place = guideTarget(el('button', 'button space-centre-place'), name.toLowerCase());
      place.type = 'button';
      place.append(el('span', 'place-name', name), el('span', 'place-description', description));
      place.addEventListener('click', open);
      grid.append(place);
    }
    panel.append(grid);

    const menu = el('div', 'space-centre-menu');
    for (const [label, action] of [
      ['Save game', actions.saveGame],
      ['Load game', actions.loadGame],
      ['Main menu', actions.mainMenu],
    ] as const) {
      const button = el('button', 'button button-small', label);
      button.type = 'button';
      button.addEventListener('click', action);
      menu.append(button);
    }
    panel.append(menu);
    this.element.append(panel);
  }

  update(date: string, flightCount: number): void {
    this.date.set(date);
    this.flights.set(flightCount === 0 ? 'No flights in progress' : flightCount === 1 ? '1 flight in progress' : `${flightCount} flights in progress`);
  }
}
