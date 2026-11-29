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

/** The places, in the order the panorama draws them (Milestone LF: `render/sceneBackdrop.ts`'s `CampusPlace`). */
export type PlaceKey = 'builder' | 'research' | 'mission' | 'launchpad' | 'tracking' | 'records';

/**
 * The space centre: the hub between flights. Milestone LF: a drawn side-view campus behind it (the game's renderer), with
 * a clickable, labelled hotspot over each building, a top bar with the date and the career's funds and science, and
 * Save, Load and Main menu at the bottom right.
 */
export class SpaceCentre {
  readonly element = el('div', 'space-center');
  private readonly date: TextCell;
  private readonly flights: TextCell;
  private readonly careerLine: TextCell;
  private readonly careerPlaces: HTMLElement[] = [];
  private readonly hotspots = new Map<PlaceKey, HTMLElement>();
  private lastLayout = '';
  /** Called with the building under the pointer, so the panorama can highlight it. */
  onHover: (place: PlaceKey | null) => void = () => {};

  /** Puts each hotspot over its building (screen rectangles from the panorama's layout). */
  layout(rects: Readonly<Record<PlaceKey, { x: number; y: number; w: number; h: number }>>): void {
    const key = JSON.stringify(rects);
    if (key === this.lastLayout) return;
    this.lastLayout = key;
    for (const [place, spot] of this.hotspots) {
      const r = rects[place];
      spot.style.left = `${r.x}px`;
      spot.style.top = `${r.y}px`;
      spot.style.width = `${r.w}px`;
      spot.style.height = `${r.h}px`;
    }
  }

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

    const places: [PlaceKey, string, string, () => void][] = [
      ['builder', 'Builder', 'Design a rocket, then launch it.', actions.openBuilder],
      ['launchpad', 'Launchpad', 'Launch a design from your library.', actions.openLaunchpad],
      ['tracking', 'Tracking station', 'See every flight, and fly, recover or end one.', actions.openTrackingStation],
      ['research', 'Research', 'Spend science on new parts and abilities.', actions.openResearch],
      ['mission', 'Mission control', 'Milestones to reach, and the launchpad.', actions.openMissionControl],
      ['records', 'Records', 'Highest, fastest, farthest and the landings, for this game.', actions.openRecords],
    ];
    const grid = el('div', 'space-center-places');
    for (const [key, name, description, open] of places) {
      const place = guideTarget(el('button', 'space-center-place campus-spot'), name.toLowerCase());
      place.type = 'button';
      const tag = el('span', 'campus-tag');
      tag.append(el('span', 'place-name', name), el('span', 'place-description', description));
      place.append(tag);
      place.addEventListener('click', open);
      place.addEventListener('pointerenter', () => this.onHover(key));
      place.addEventListener('pointerleave', () => this.onHover(null));
      if (open === actions.openResearch || open === actions.openMissionControl) this.careerPlaces.push(place);
      this.hotspots.set(key, place);
      grid.append(place);
    }
    this.element.append(grid);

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
