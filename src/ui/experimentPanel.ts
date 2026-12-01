import type { InstrumentRow, StoredRow } from '../sim/career/experiments';
import { el } from './dom';
import { icon } from './icons';
import { formatScience } from './format';

/**
 * The experiments panel (Milestone 8e; KSP-style since Milestone KS). The top line says where the vessel is for science
 * (situation and biome). Then each experiment on board (a crewed capsule's crew report first), what a result from here is
 * worth brought home and sent, and Run, which stores the result; Run all runs every experiment worth anything here. Below,
 * the results on board, each with Send (the experiment's transmit share; needs a link and charge) and what bringing it home pays.
 * Shown only while the vessel carries an experiment or a result.
 */
const STATUS_TEXT: Readonly<Record<InstrumentRow['status'], string>> = {
  ready: 'Ready',
  held: 'Result on board',
  wrongPlace: 'Does not work here',
  railsWarp: 'Slow the warp to run it',
};

export interface ExperimentPanelState {
  /** Where the vessel is for science, in words, or null when nowhere. */
  readonly here: string | null;
  readonly rows: readonly InstrumentRow[];
  readonly stored: readonly StoredRow[];
  /** A Sandbox game: experiments run, but nothing pays. */
  readonly sandbox: boolean;
}

export class ExperimentPanel {
  readonly element = el('div', 'experiment-panel');
  private last = '';

  constructor(
    private readonly run: (partId: string) => void,
    private readonly send: (partId: string, key: string) => void,
  ) {
    this.element.hidden = true;
  }

  update(state: ExperimentPanelState | null): void {
    const shown = state !== null && (state.rows.length > 0 || state.stored.length > 0);
    this.element.hidden = !shown;
    if (!shown) {
      this.last = '';
      return;
    }
    const signature = JSON.stringify(state);
    if (signature === this.last) return;
    this.last = signature;
    this.element.replaceChildren(el('div', 'panel-title', 'Experiments'));
    this.element.append(el('div', 'experiment-here', state.here ? `Here: ${state.here}` : 'Here: nowhere science can be done'));

    const worthText = (row: InstrumentRow): string => {
      if (state.sandbox) return 'Sandbox: pays nothing';
      if (row.worth <= 0.05) return 'Nothing left to learn here';
      return `${formatScience(row.worth)} home · ${formatScience(row.sendWorth)} sent`;
    };
    const runnable = state.rows.filter((row) => row.status === 'ready' && (state.sandbox || row.worth > 0.05));
    for (const row of state.rows) {
      const line = el('div', `experiment-row experiment-${row.status}`);
      // Milestone LF: KSP's big square report buttons: green to run and keep the result, blue to transmit it.
      const button = el('button', 'node-button science-action science-run');
      button.append(icon('science'), el('span', 'science-action-label', 'Run'));
      button.dataset.tip = 'Run the experiment and keep the result on board';
      button.type = 'button';
      button.tabIndex = -1;
      button.disabled = row.status !== 'ready';
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => this.run(row.partId));
      const note = row.status === 'ready' ? worthText(row) : row.status === 'held' ? `${STATUS_TEXT.held}: send it or bring it home` : STATUS_TEXT[row.status];
      // A separate Send button (2026-12-01): sends this experiment's newest result, kept on board until now.
      const send = el('button', 'node-button science-action science-send');
      send.append(icon('comms'), el('span', 'science-action-label', 'Send'));
      send.type = 'button';
      send.tabIndex = -1;
      const canSend = row.heldKey !== null && row.sending === 'ok';
      send.disabled = !canSend;
      send.dataset.tip =
        row.heldKey === null
          ? 'Nothing to send: run it first'
          : row.sending === 'ok'
            ? state.sandbox
              ? 'Transmit the result home'
              : `Transmit the result home for ${formatScience(row.heldSendWorth)} (it leaves the vessel)`
            : row.sending === 'noPower'
              ? 'Not enough charge to send'
              : 'No link to send';
      send.addEventListener('mousedown', (event) => event.preventDefault());
      send.addEventListener('click', () => {
        if (row.heldKey) this.send(row.partId, row.heldKey);
      });
      line.append(el('span', 'experiment-name', row.name), el('span', 'experiment-note', note), button, send);
      this.element.append(line);
    }
    if (runnable.length > 1) {
      const all = el('button', 'button button-small experiment-all', `Run all (${runnable.length})`);
      all.type = 'button';
      all.tabIndex = -1;
      all.dataset.tip = 'Run every experiment that is worth something here';
      all.addEventListener('mousedown', (event) => event.preventDefault());
      all.addEventListener('click', () => {
        for (const row of runnable) this.run(row.partId);
      });
      this.element.append(all);
    }

    if (state.stored.length > 0) {
      this.element.append(el('div', 'experiment-subtitle', `All results on board (${state.stored.length})`));
      for (const result of state.stored) {
        const line = el('div', 'experiment-row experiment-stored');
        const sendable = result.sending === 'ok';
        const button = el('button', 'node-button science-action science-send');
        button.append(icon('comms'), el('span', 'science-action-label', 'Send'));
        button.type = 'button';
        button.tabIndex = -1;
        button.disabled = !sendable;
        button.dataset.tip = sendable ? 'Transmit this result home (it leaves the vessel)' : result.sending === 'noPower' ? 'Not enough charge to send' : 'No link to send';
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => this.send(result.partId, result.key));
        const note = state.sandbox ? 'Sandbox: pays nothing' : `${formatScience(result.sendWorth)} sent · ${formatScience(result.returnWorth)} home`;
        line.append(el('span', 'experiment-name', result.name), el('span', 'experiment-note', `${result.where} · ${note}`), button);
        this.element.append(line);
      }
    }
  }
}
