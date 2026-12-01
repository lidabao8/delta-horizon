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

/** The dev-only panel: frame rate and a list of test scenarios to load. Never part of a production build. */
export class DevMenu {
  readonly element = el('div', 'dev-menu');
  private readonly fps: TextCell;
  private readonly split: TextCell;
  private readonly frameTimes: number[] = [];
  private readonly splits: FrameSplit[] = [];

  constructor(scenarios: readonly DevScenario[], onLoad: (id: string) => void) {
    const head = el('div', 'dev-head');
    head.append(el('span', 'dev-title', 'Dev'));
    const fps = el('span', 'dev-fps', '');
    head.append(fps);
    this.fps = new TextCell(fps);
    const split = el('div', 'dev-split', '');
    split.title = 'Milliseconds per frame, averaged over the last second: the sim (its steps), drawing (PixiJS) and the HUD';
    this.split = new TextCell(split);
    this.element.append(head, split);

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
    // Milestone PA: every part in every state, at three zooms.
    const gallery = el('a', 'button button-small', 'Part gallery');
    gallery.setAttribute('href', '/gallery.html');
    gallery.setAttribute('target', '_blank');
    this.element.append(gallery);
    this.element.append(el('div', 'dev-hint', '` hides this panel'));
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
