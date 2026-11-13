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
  const mouse = el('tr');
  mouse.append(el('td', 'controls-key', 'Mouse wheel'), el('td', undefined, 'Zoom'));
  table.append(mouse);
  const wrapper = el('div', 'controls-scroll');
  wrapper.append(table);
  return wrapper;
}
