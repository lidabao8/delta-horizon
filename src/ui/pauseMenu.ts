import { ACTIONS, ACTION_LABELS, describeAction, type Bindings } from '../app/bindings';
import { el } from './dom';
import type { Overlay } from './overlay';

export interface PauseMenuActions {
  resume(): void;
  revertToLaunch(): void;
  revertToBuilder(): void;
}

/** A table of every action and the keys bound to it, read from the bindings table. */
export function controlsReference(bindings: Bindings): HTMLElement {
  const table = el('table', 'controls');
  for (const action of ACTIONS) {
    const row = el('tr');
    row.append(el('td', 'controls-key', describeAction(bindings, action)), el('td', undefined, ACTION_LABELS[action]));
    table.append(row);
  }
  const mouse = el('tr');
  mouse.append(el('td', 'controls-key', 'Mouse wheel'), el('td', undefined, 'Zoom'));
  table.append(mouse);
  const wrapper = el('div', 'controls-scroll');
  wrapper.append(table);
  return wrapper;
}

/** Shows the pause menu in `overlay`. The game is stopped while it is open. */
export function showPauseMenu(overlay: Overlay, bindings: Bindings, actions: PauseMenuActions): void {
  const main = (): void => {
    overlay.show('Paused', [], [
      { label: 'Resume', onClick: actions.resume, primary: true },
      { label: 'Revert to launch', onClick: actions.revertToLaunch },
      { label: 'Revert to builder', onClick: actions.revertToBuilder },
      { label: 'Controls', onClick: controls },
    ]);
  };
  const controls = (): void => {
    overlay.show('Controls', [controlsReference(bindings)], [{ label: 'Back', onClick: main, primary: true }]);
  };
  main();
}
