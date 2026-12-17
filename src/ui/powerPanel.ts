import type { PowerReadout } from '../sim/world/charge';
import type { LinkState, VesselLink } from '../sim/world/comms';
import { el } from './dom';

/**
 * The power and link panel (Milestone 9): a vessel's charge with its rate, whether it is in sunlight, and whether its radio reaches
 * home. Shown for a vessel that makes or spends power, and for any vessel with a radio.
 */
const LINK_TEXT: Readonly<Record<LinkState, string>> = {
  linked: 'Linked',
  range: 'No link: out of range',
  blocked: 'No link: a world is in the way',
  noRadio: 'No radio',
  noPower: 'No link: radio off, no charge',
};

const formatCharge = (joules: number): string => (joules >= 1e6 ? `${(joules / 1e6).toFixed(2)} MJ` : `${(joules / 1e3).toFixed(joules >= 1e5 ? 0 : 1)} kJ`);
const formatWatts = (watts: number): string => `${watts >= 0 ? '+' : '−'}${Math.abs(watts).toFixed(Math.abs(watts) >= 100 ? 0 : 1)} W`;

function formatDuration(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

export class PowerPanel {
  readonly element = el('div', 'power-panel');
  private last = '';

  constructor() {
    this.element.hidden = true;
  }

  update(power: PowerReadout | null, link: VesselLink | null, relayNames: (id: string) => string): void {
    const shown = power !== null || (link !== null && link.state !== 'noRadio');
    this.element.hidden = !shown;
    if (!shown) {
      this.last = '';
      return;
    }
    const rows: [string, string, string][] = [];
    if (power) {
      const percent = Math.round(power.fraction * 100);
      rows.push(['Charge', `${percent}% (${formatCharge(power.chargeJ)})`, power.dark ? 'bad' : power.fraction < 0.2 ? 'warn' : '']);
      const rate = power.emptyInS !== null ? `${formatWatts(power.netW)}, empty in ${formatDuration(power.emptyInS)}` : formatWatts(power.netW);
      rows.push(['Power', rate, power.netW < 0 ? 'warn' : '']);
      if (power.sun !== null) rows.push(['Sun', power.sun === 'sunlit' ? `Sunlight, ${Math.round(power.flux * 100)}% of Cradle's` : 'Shadow', power.sun === 'shadow' ? 'warn' : '']);
      if (power.dark) rows.push(['Control', 'Lost: no charge, SAS switched off', 'bad']);
    }
    if (link) {
      const via = link.state === 'linked' && link.hops > 1 ? ` via ${link.path.slice(1, -1).map(relayNames).join(', ')}` : '';
      rows.push(['Link', link.state === 'linked' ? `${LINK_TEXT.linked}${via}` : LINK_TEXT[link.state], link.state === 'linked' ? 'good' : 'warn']);
      // Milestone I: the data rate falls as the ship races away (a readout; sending stays instant).
      if (link.state === 'linked' && link.rateShare !== undefined) rows.push(['Data rate', `${formatRate(link.rateShare)} of full`, link.rateShare < 0.5 ? 'warn' : '']);
    }
    const signature = JSON.stringify(rows);
    if (signature === this.last) return;
    this.last = signature;
    this.element.replaceChildren(el('div', 'panel-title', power ? 'Power and link' : 'Link'));
    for (const [label, value, tone] of rows) {
      const line = el('div', `power-row${tone ? ` power-${tone}` : ''}`);
      line.append(el('span', 'power-label', label), el('span', 'power-value', value));
      this.element.append(line);
    }
  }
}

/** A rate share as a percent: two significant figures below 1%. */
function formatRate(share: number): string {
  const percent = share * 100;
  return percent >= 1 ? `${Math.round(percent)}%` : `${percent.toPrecision(2)}%`;
}
