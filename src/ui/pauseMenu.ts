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
  mouse('Click a warp arrow', 'Set that timewarp level (the row under the clock)');
  mouse('Click the path (map)', 'Place the maneuver node there, or warp there');
  mouse('Click the node (map)', 'Open its panel: fine steps, move it in time, warp to it, delete it');
  mouse('Wheel over a node handle', 'Change that part of the burn (10 m/s; Shift 100, Alt 1)');
  const wrapper = el('div', 'controls-scroll');
  wrapper.append(table);
  return wrapper;
}
