import { svg } from '../dom';

const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/**
 * The attitude indicator: a dial whose top is local vertical ("straight
 * up"). The pointer shows where the nose is aimed. The prograde marker (a
 * ring with three stubs) and the retrograde marker (a ring with a cross)
 * show the direction of travel and its opposite; they differ in shape as
 * well as colour.
 */
export class AttitudeIndicator {
  readonly element: SVGSVGElement;
  private readonly nose: SVGGElement;
  private readonly prograde: SVGGElement;
  private readonly retrograde: SVGGElement;
  private readonly maneuver: SVGGElement;
  private readonly target: SVGGElement;

  constructor() {
    this.element = svg('svg', { viewBox: '-60 -60 120 120', class: 'attitude', role: 'img' });
    this.element.setAttribute('aria-label', 'Attitude indicator');

    this.element.append(
      svg('circle', { r: 56, class: 'attitude-sky' }),
      svg('path', { d: 'M -56 0 A 56 56 0 0 0 56 0 Z', class: 'attitude-ground' }),
      svg('line', { x1: -56, y1: 0, x2: 56, y2: 0, class: 'attitude-horizon' }),
    );

    for (let degrees = 0; degrees < 360; degrees += 30) {
      const major = degrees % 90 === 0;
      this.element.append(
        svg('line', {
          x1: 0,
          y1: -56,
          x2: 0,
          y2: major ? -47 : -51,
          class: 'attitude-tick',
          transform: `rotate(${degrees})`,
        }),
      );
    }

    this.prograde = svg('g', { class: 'attitude-prograde' });
    this.prograde.append(
      svg('circle', { cx: 0, cy: -36, r: 6 }),
      svg('line', { x1: 0, y1: -42, x2: 0, y2: -47 }),
      svg('line', { x1: -6, y1: -36, x2: -11, y2: -36 }),
      svg('line', { x1: 6, y1: -36, x2: 11, y2: -36 }),
    );

    this.retrograde = svg('g', { class: 'attitude-retrograde' });
    this.retrograde.append(
      svg('circle', { cx: 0, cy: -36, r: 6 }),
      svg('line', { x1: -4.2, y1: -40.2, x2: 4.2, y2: -31.8 }),
      svg('line', { x1: 4.2, y1: -40.2, x2: -4.2, y2: -31.8 }),
    );

    // The maneuver marker: a diamond, unlike either velocity marker.
    this.maneuver = svg('g', { class: 'attitude-maneuver', visibility: 'hidden' });
    this.maneuver.append(svg('path', { d: 'M 0 -45 L 7 -36 L 0 -27 L -7 -36 Z' }));

    // The target marker: a hexagon with a dot, unlike the velocity and maneuver markers.
    this.target = svg('g', { class: 'attitude-target', visibility: 'hidden' });
    this.target.append(svg('path', { d: 'M 0 -43 L 6 -39.5 L 6 -32.5 L 0 -29 L -6 -32.5 L -6 -39.5 Z' }), svg('circle', { cx: 0, cy: -36, r: 1.6 }));

    this.nose = svg('g', { class: 'attitude-nose' });
    this.nose.append(
      svg('path', { d: 'M 0 -50 L 7 -34 L 2.2 -34 L 2.2 14 L -2.2 14 L -2.2 -34 L -7 -34 Z' }),
      svg('circle', { r: 3.4 }),
    );

    this.element.append(this.prograde, this.retrograde, this.maneuver, this.target, this.nose, svg('circle', { r: 56, class: 'attitude-rim' }));
  }

  /**
   * Angles are measured from local vertical, counter-clockwise positive, as
   * the sim reports them. `progradeRad` is null when the vessel is at rest,
   * `maneuverRad` when there is no maneuver node, and `targetRad` when
   * there is no target.
   */
  update(noseRad: number, progradeRad: number | null, maneuverRad: number | null = null, targetRad: number | null = null): void {
    this.target.setAttribute('visibility', targetRad === null ? 'hidden' : 'visible');
    if (targetRad !== null) this.target.setAttribute('transform', `rotate(${(-toDegrees(targetRad)).toFixed(2)})`);
    this.maneuver.setAttribute('visibility', maneuverRad === null ? 'hidden' : 'visible');
    if (maneuverRad !== null) this.maneuver.setAttribute('transform', `rotate(${(-toDegrees(maneuverRad)).toFixed(2)})`);
    // SVG rotation is clockwise, the sim's angles are counter-clockwise.
    this.nose.setAttribute('transform', `rotate(${(-toDegrees(noseRad)).toFixed(2)})`);
    if (progradeRad === null) {
      this.prograde.setAttribute('visibility', 'hidden');
      this.retrograde.setAttribute('visibility', 'hidden');
      return;
    }
    const degrees = -toDegrees(progradeRad);
    this.prograde.setAttribute('visibility', 'visible');
    this.retrograde.setAttribute('visibility', 'visible');
    this.prograde.setAttribute('transform', `rotate(${degrees.toFixed(2)})`);
    this.retrograde.setAttribute('transform', `rotate(${(degrees + 180).toFixed(2)})`);
  }
}
