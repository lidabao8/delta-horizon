import { TextCell, el } from './dom';

export interface DevScenario {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/** The dev-only panel: frame rate and a list of test scenarios to load. Never part of a production build. */
export class DevMenu {
  readonly element = el('div', 'dev-menu');
  private readonly fps: TextCell;
  private readonly frameTimes: number[] = [];

  constructor(scenarios: readonly DevScenario[], onLoad: (id: string) => void) {
    const head = el('div', 'dev-head');
    head.append(el('span', 'dev-title', 'Dev'));
    const fps = el('span', 'dev-fps', '');
    head.append(fps);
    this.fps = new TextCell(fps);
    this.element.append(head);

    for (const scenario of scenarios) {
      const button = el('button', 'button button-small', scenario.name);
      button.type = 'button';
      button.title = scenario.description;
      button.addEventListener('click', () => {
        onLoad(scenario.id);
        button.blur();
      });
      this.element.append(button);
    }
    this.element.append(el('div', 'dev-hint', '` hides this panel'));
  }

  toggle(): void {
    this.element.hidden = !this.element.hidden;
  }

  /** Records one frame's duration and shows the average rate over the last second or so. */
  recordFrame(frameS: number): void {
    if (frameS <= 0) return;
    this.frameTimes.push(frameS);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    const average = this.frameTimes.reduce((sum, time) => sum + time, 0) / this.frameTimes.length;
    const worst = Math.max(...this.frameTimes);
    this.fps.set(`${(1 / average).toFixed(0)} fps · worst ${(worst * 1000).toFixed(0)} ms`);
  }
}
