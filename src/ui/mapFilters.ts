import type { MapFilters } from '../render/mapView/mapView';
import { el } from './dom';
import { icon } from './icons';

/**
 * The map's filter buttons (Milestone LF, A3.5), KSP-style: small icon toggles at the bottom of the map that show or hide
 * debris, other vessels, flags, the comm links and the spheres of influence.
 */
export class MapFilterBar {
  readonly element = el('div', 'map-filters');

  constructor(filters: MapFilters) {
    const entries: [keyof MapFilters, string, string][] = [
      ['vessels', 'ship', 'Other vessels'],
      ['debris', 'debris', 'Debris'],
      ['flags', 'flag', 'Flags'],
      ['comms', 'relay', 'Comm links'],
      ['soi', 'soi', 'Spheres of influence'],
    ];
    for (const [key, name, tip] of entries) {
      const button = el('button', 'map-filter');
      button.type = 'button';
      button.append(icon(name));
      const sync = () => {
        button.classList.toggle('map-filter-on', filters[key]);
        button.dataset.tip = `${tip}: ${filters[key] ? 'shown' : 'hidden'}`;
      };
      button.addEventListener('click', () => {
        filters[key] = !filters[key];
        sync();
        button.blur();
      });
      sync();
      this.element.append(button);
    }
  }
}
