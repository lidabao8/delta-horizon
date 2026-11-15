import { el } from './dom';

export interface OrbitMenuChoice {
  readonly label: string;
  readonly onChoose: () => void;
}

/**
 * The small menu a click on the orbit opens on the map: "Place node here",
 * "Warp to here". It closes on a choice, on Escape, or on a click anywhere
 * else.
 */
export class OrbitMenu {
  readonly element = el('div', 'orbit-menu');

  constructor() {
    this.element.hidden = true;
    window.addEventListener('pointerdown', (event) => {
      if (!this.element.hidden && !this.element.contains(event.target as Node)) this.hide();
    });
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.hide();
    });
  }

  show(screenX: number, screenY: number, choices: readonly OrbitMenuChoice[]): void {
    this.element.replaceChildren();
    for (const choice of choices) {
      const button = el('button', 'orbit-menu-item', choice.label);
      button.type = 'button';
      button.tabIndex = -1;
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        this.hide();
        choice.onChoose();
      });
      this.element.append(button);
    }
    this.element.style.left = `${screenX + 8}px`;
    this.element.style.top = `${screenY + 8}px`;
    this.element.hidden = choices.length === 0;
  }

  hide(): void {
    this.element.hidden = true;
  }
}
