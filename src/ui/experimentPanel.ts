import type { InstrumentRow } from '../sim/career/experiments';
import { el } from './dom';
import { icon } from './icons';
import { formatScience } from './format';

/**
 * The experiments panel (Milestone 8e): the flown vessel's instruments, each
 * with a Run button that is on only where the instrument works, and what a
 * run is worth. Shown only while the vessel carries instruments.
 */
const STATUS_TEXT: Readonly<Record<InstrumentRow['status'], string>> = {
  ready: 'Ready',
  done: 'Done here',
  wrongPlace: 'Does not work here',
  railsWarp: 'Slow the warp to run it',
};

export class ExperimentPanel {
  readonly element = el('div', 'experiment-panel');
  private last = '';

  constructor(private readonly run: (partId: string) => void) {
    this.element.hidden = true;
  }

  update(rows: readonly InstrumentRow[] | null): void {
    const shown = rows !== null && rows.length > 0;
    this.element.hidden = !shown;
    if (!shown) {
      this.last = '';
      return;
    }
    const signature = JSON.stringify(rows);
    if (signature === this.last) return;
    this.last = signature;
    this.element.replaceChildren(el('div', 'panel-title', 'Experiments'));
    for (const row of rows) {
      const line = el('div', `experiment-row experiment-${row.status}`);
      const sendable = row.sending === 'ok';
      // Milestone LF: KSP's big square report buttons: green to run and keep the result, blue to transmit it.
      const button = el('button', `node-button science-action ${row.stored ? 'science-send' : 'science-run'}`);
      button.append(icon(row.stored ? 'comms' : 'science'), el('span', 'science-action-label', row.stored ? 'Send' : 'Run'));
      button.dataset.tip = row.stored ? 'Transmit the stored result home' : 'Run the experiment and keep the result';
      button.type = 'button';
      button.tabIndex = -1;
      // A result already stored can only be sent: with no link or charge there is nothing for the button to do.
      button.disabled = row.status !== 'ready' || (row.stored && !sendable);
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => this.run(row.partId));
      const lacking = row.sending === 'noPower' ? 'not enough charge to send' : 'no link to send';
      const worth = row.worth > 0 ? `${formatScience(row.worth)} here` : 'Counted before';
      const note =
        row.status !== 'ready'
          ? STATUS_TEXT[row.status]
          : row.stored
            ? sendable
              ? 'Stored: send it now'
              : `Stored: ${lacking}`
            : sendable
              ? worth
              : `${worth}; ${lacking}: it is stored and pays in full when brought home`;
      line.append(el('span', 'experiment-name', row.name), el('span', 'experiment-note', note), button);
      this.element.append(line);
    }
  }
}
