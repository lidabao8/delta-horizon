import { TextCell, el } from './dom';
import { guideTarget } from './guide';

export interface SpaceCentreActions {
  openBuilder(): void;
  openLaunchpad(): void;
  openTrackingStation(): void;
  /** Career only. */
  openResearch(): void;
  openMissionControl(): void;
  /** Milestone UX: the game's records. */
  openRecords(): void;
  saveGame(): void;
  loadGame(): void;
  mainMenu(): void;
}

/** The space centre: the hub between flights. It shows the date and leads to the builder, the launchpad and the tracking station. */
export class SpaceCentre {
  readonly element = el('div', 'space-center');
  private readonly date: TextCell;
  private readonly flights: TextCell;
  private readonly careerLine: TextCell;
  private readonly careerPlaces: HTMLElement[] = [];

  constructor(actions: SpaceCentreActions) {
    const panel = el('div', 'space-center-panel');
    panel.append(el('h1', 'space-center-title', 'Space Center'));
    const date = el('div', 'space-center-date');
    const flights = el('div', 'space-center-flights');
    this.date = new TextCell(date);
    this.flights = new TextCell(flights);
    const careerLine = el('div', 'space-center-career');
    this.careerLine = new TextCell(careerLine);
    panel.append(date, flights, careerLine);

    const places: [string, string, () => void][] = [
      ['Builder', 'Design a rocket, then launch it.', actions.openBuilder],
      ['Launchpad', 'Launch a design from your library.', actions.openLaunchpad],
      ['Tracking station', 'See every flight, and fly, recover or end one.', actions.openTrackingStation],
      ['Research', 'Spend science on new parts and abilities.', actions.openResearch],
      ['Mission control', 'Milestones to reach, and the launchpad.', actions.openMissionControl],
      ['Records', 'Highest, fastest, farthest and the landings, for this game.', actions.openRecords],
    ];
    const grid = el('div', 'space-center-places');
    for (const [name, description, open] of places) {
      const place = guideTarget(el('button', 'button space-center-place'), name.toLowerCase());
      place.type = 'button';
      place.append(el('span', 'place-name', name), el('span', 'place-description', description));
      place.addEventListener('click', open);
      if (open === actions.openResearch || open === actions.openMissionControl) this.careerPlaces.push(place);
      grid.append(place);
    }
    panel.append(grid);

    const menu = el('div', 'space-center-menu');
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

  /** `career` is the funds and science line, or null in a Sandbox game (which hides the career places). */
  update(date: string, flightCount: number, career: string | null): void {
    this.date.set(date);
    this.careerLine.set(career ?? '');
    for (const place of this.careerPlaces) place.hidden = career === null;
    this.flights.set(flightCount === 0 ? 'No flights in progress' : flightCount === 1 ? '1 flight in progress' : `${flightCount} flights in progress`);
  }
}
