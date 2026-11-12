import { DataError } from '../sim/data/errors';
import { el } from './dom';

/**
 * Replaces the page with a readable account of why the game could not start.
 * A bad data file lists every problem found in it.
 */
export function showErrorScreen(error: unknown): void {
  const screen = el('div', 'error-screen');
  const panel = el('div', 'error-panel');

  if (error instanceof DataError) {
    panel.append(el('h1', undefined, 'A game data file is not valid'));
    panel.append(el('p', 'error-source', error.source));
    const list = el('ul');
    for (const issue of error.issues) list.append(el('li', undefined, issue));
    panel.append(list);
    panel.append(el('p', 'error-hint', 'Correct the file, then reload the page.'));
  } else {
    panel.append(el('h1', undefined, 'Delta Horizon could not start'));
    panel.append(el('p', 'error-source', error instanceof Error ? error.message : String(error)));
    panel.append(el('p', 'error-hint', 'Reloading the page may help. The browser console has the details.'));
  }

  screen.append(panel);
  document.body.replaceChildren(screen);
}
