import { el } from '../dom';

/** The air around the flown vessel's body, as the bar draws it; null around a body without air. */
export interface AtmosphereBarInput {
  readonly topAltitudeM: number;
  /** The air's color near the surface and near the top. */
  readonly lowColor: string;
  readonly highColor: string;
}

/**
 * Where the arrow sits along the bar: 0 at the surface, 1 at the top of the
 * atmosphere and above it, on a linear scale of altitude. Null (no bar)
 * around a body without air.
 */
export function atmosphereBarPosition(altitudeM: number, topAltitudeM: number | null): number | null {
  if (topAltitudeM === null || !(topAltitudeM > 0)) return null;
  return Math.min(1, Math.max(0, altitudeM / topAltitudeM));
}

/** A horizontal bar from the surface's air color to black at the top of the atmosphere, with an arrow at the vessel's height. */
export class AtmosphereBar {
  readonly element = el('div', 'atmo-bar');
  private readonly track = el('div', 'atmo-track');
  private readonly arrow = el('div', 'atmo-arrow');
  private lastColors = '';
  private lastPosition = -1;

  constructor() {
    this.element.append(this.arrow, this.track);
    this.element.hidden = true;
  }

  update(altitudeM: number, air: AtmosphereBarInput | null): void {
    const position = atmosphereBarPosition(altitudeM, air?.topAltitudeM ?? null);
    this.element.hidden = position === null;
    if (position === null || !air) return;
    const colors = `${air.lowColor}${air.highColor}${air.topAltitudeM}`;
    if (colors !== this.lastColors) {
      this.lastColors = colors;
      this.track.style.background = `linear-gradient(to right, ${air.lowColor}, ${air.highColor} 55%, #000 100%)`;
      this.element.title = `Atmosphere: from the ground to ${Math.round(air.topAltitudeM / 1000)} km`;
    }
    if (Math.abs(position - this.lastPosition) < 0.001) return;
    this.lastPosition = position;
    this.arrow.style.left = `${(position * 100).toFixed(2)}%`;
  }
}
