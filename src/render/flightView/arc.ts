/**
 * Geometry for drawing only the part of a huge circle that is on screen.
 * Everything here is plain math on float64 numbers, with positions measured
 * from the camera focus.
 */

export interface ArcView {
  /** The body's centre, relative to the camera focus (metres). */
  readonly centreX: number;
  readonly centreY: number;
  /** Direction from the body's centre to the camera focus. */
  readonly focusAngleRad: number;
  /** Distance from the body's centre to the camera focus. */
  readonly focusDistanceM: number;
  /** Everything visible lies within this distance of the focus. */
  readonly viewRadiusM: number;
  /** Pixels per metre. */
  readonly zoom: number;
}

/**
 * Half the angle (seen from the body's centre) of the piece of the circle of
 * radius `radiusM` that can be on screen. Null when none of it can be; π when
 * all of it might be.
 */
export function visibleHalfAngle(view: ArcView, radiusM: number): number | null {
  const d = view.focusDistanceM;
  if (d < 1e-6) return view.viewRadiusM >= radiusM ? Math.PI : null;
  const cos = (radiusM * radiusM + d * d - view.viewRadiusM * view.viewRadiusM) / (2 * radiusM * d);
  if (cos >= 1) return null;
  if (cos <= -1) return Math.PI;
  return Math.acos(cos);
}

/** The largest step in angle that keeps a polyline within about 0.3 px of a circle of radius `radiusM`. */
export const maxArcStep = (radiusM: number, zoom: number): number =>
  Math.min(0.2, Math.sqrt(2.4 / (radiusM * zoom)));

/** Appends points along an arc of the body to `out` as x, y pairs relative to the camera focus. */
export function pushArc(
  out: number[],
  view: ArcView,
  radiusM: number,
  fromRad: number,
  toRad: number,
  segments: number,
): void {
  for (let i = 0; i <= segments; i += 1) {
    const angle = fromRad + ((toRad - fromRad) * i) / segments;
    out.push(view.centreX + radiusM * Math.cos(angle), view.centreY + radiusM * Math.sin(angle));
  }
}

/** How many segments an arc needs to look round, within sensible limits. */
export const arcSegments = (spanRad: number, radiusM: number, zoom: number, max = 256): number =>
  Math.min(max, Math.max(1, Math.ceil(Math.abs(spanRad) / maxArcStep(radiusM, zoom))));
