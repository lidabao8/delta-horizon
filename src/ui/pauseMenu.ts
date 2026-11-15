import { ACTIONS, ACTION_LABELS, describeAction, type Bindings } from '../app/bindings';
import { el } from './dom';

/** A table of every action and the keys bound to it, read from the bindings table. */
export function controlsReference(bindings: Bindings): HTMLElement {
  const table = el('table', 'controls');
  for (const action of ACTIONS) {
    const row = el('tr');
    row.append(el('td', 'controls-key', describeAction(bindings, action)), el('td', undefined, ACTION_LABELS[action]));
    table.append(row);
  }
  const mouse = (key: string, what: string): void => {
    const row = el('tr');
    row.append(el('td', 'controls-key', key), el('td', undefined, what));
    table.append(row);
  };
  mouse('Mouse wheel', 'Zoom');
  mouse('Click an SAS icon', 'Set the SAS mode (the menu beside the attitude dial)');
  const wrapper = el('div', 'controls-scroll');
  wrapper.append(table);
  return wrapper;
}
