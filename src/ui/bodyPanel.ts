import type { Body } from '../sim/bodies/system';
import type { BudgetLeg } from '../sim/vessel/budget';
import { bodyFacts } from './bodyFacts';
import { el } from './dom';

/** The map's body panel (Milestone UX): what a focused body is like, with a button for the Δv map. */
export class BodyPanel {
  readonly element = el('div', 'transfer-panel body-panel');
  private readonly title = el('div', 'body-panel-title');
  private readonly rows = el('div', 'body-panel-rows');
  private key = '';

  constructor(openDeltaVMap: () => void) {
    this.element.hidden = true;
    const button = el('button', 'node-button', 'Δv map');
    button.type = 'button';
    button.title = 'The Δv budget from the pad to every destination, as a chart';
    // Keep keyboard focus where it was, so Space still stages.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', openDeltaVMap);
    this.element.append(this.title, this.rows, button);
  }

  update(body: Body | null, legs: readonly BudgetLeg[]): void {
    this.element.hidden = body === null;
    if (!body || body.id === this.key) return;
    this.key = body.id;
    this.title.textContent = body.name;
    this.rows.replaceChildren(
      ...bodyFacts(body, legs).map(({ label, value }) => {
        const row = el('div', 'body-panel-row');
        row.append(el('span', 'body-panel-label', label), el('span', 'body-panel-value', value));
        return row;
      }),
    );
  }
}
