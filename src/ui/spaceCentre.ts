import { TextCell, el } from './dom';
import { guideTarget } from './guide';
import { icon } from './icons';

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

/** The places the space center's buttons lead to (Milestone LF). */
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
  /** The next goal (2026-12-01): a milestone to aim for, how, and its reward; hidden in Sandbox. */
  private readonly goal = el('button', 'space-center-goal');
  private goalKey = '';
  /** Called with the building under the pointer, so the panorama can highlight it. */
  onHover: (place: PlaceKey | null) => void = () => {};

  /** Kept for callers from the campus era; the SFS-style bar lays itself out (Milestone LF). */
  layout(_rects: unknown): void {}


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

    // Milestone LF: SFS-style: the live launch site fills the screen behind a row of big buttons along the bottom.
    const places: [PlaceKey, string, string, string, () => void][] = [
      ['builder', 'Builder', 'Design a rocket, then launch it.', 'newDesign', actions.openBuilder],
      ['launchpad', 'Launchpad', 'Launch a design from your library.', 'launch', actions.openLaunchpad],
      ['tracking', 'Tracking station', 'See every flight, and fly, recover or end one.', 'map', actions.openTrackingStation],
      ['research', 'Research', 'Spend science on new parts and abilities.', 'science', actions.openResearch],
      ['mission', 'Mission control', 'Milestones to reach, and the launchpad.', 'flag', actions.openMissionControl],
      ['records', 'Records', 'Highest, fastest, farthest and the landings, for this game.', 'records', actions.openRecords],
    ];
    const grid = el('div', 'space-center-places hub-bar');
    for (const [key, name, description, iconName, open] of places) {
      const place = guideTarget(el('button', `space-center-place hub-button hub-${key}`), name.toLowerCase());
      place.type = 'button';
      place.dataset.tip = description;
      place.append(icon(iconName), el('span', 'place-name', name));
      place.addEventListener('click', open);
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
    this.goal.type = 'button';
    this.goal.hidden = true;
    this.goal.dataset.tip = 'Open Mission control';
    this.goal.addEventListener('click', actions.openMissionControl);
    this.element.append(this.goal);
  }

  /**
   * `career` is the funds and science line, or null in a Sandbox game (which hides the career places). `goal` is the next
   * milestone to aim for (its name, how to reach it, its reward), or null for none (Sandbox, or every milestone reached).
   */
  update(date: string, flightCount: number, career: string | null, goal: { name: string; how: string; reward: string } | null = null): void {
    const goalKey = goal ? `${goal.name}|${goal.how}|${goal.reward}` : '';
    if (goalKey !== this.goalKey) {
      this.goalKey = goalKey;
      this.goal.hidden = goal === null;
      if (goal) this.goal.replaceChildren(el('span', 'goal-kicker', 'Next goal'), el('span', 'goal-name', goal.name), el('span', 'goal-how', goal.how), el('span', 'goal-reward', goal.reward));
    }
    this.date.set(date);
    this.careerLine.set(career ?? '');
    for (const place of this.careerPlaces) place.hidden = career === null;
    this.flights.set(flightCount === 0 ? 'No flights in progress' : flightCount === 1 ? '1 flight in progress' : `${flightCount} flights in progress`);
  }
}
