import { Container, Graphics } from 'pixi.js';
import type { ArcView } from './arc';
import { hash01 } from './ground';

/** One cloud every this many metres along the ground (some places have none). */
const SPACING_M = 2600;
/** How fast the clouds drift with the wind, along the ground (m/s). */
const DRIFT_MS = 4;

/**
 * Clouds (Milestone LF, B3.6): soft clusters of puffs drifting at a few kilometres in a world's air, which a climbing
 * rocket passes through. Drawing only: they do not touch the sim. Placed by body-fixed longitude, so they turn with the
 * world, plus a slow drift.
 */
export class CloudLayer {
  readonly container = new Container();
  private readonly g = new Graphics();

  constructor() {
    this.container.addChild(this.g);
  }

  update(view: ArcView, radiusM: number, rotationRad: number, timeS: number, color: number | null, topAltitudeM: number): void {
    const g = this.g.clear();
    if (color === null || topAltitudeM <= 0) return;
    // Clouds are hundreds of metres wide: below a pixel each they are not worth drawing; above 40 km of view they are a haze.
    if (view.zoom * 300 < 2) return;
    const lowM = Math.min(1500, topAltitudeM * 0.03);
    const highM = Math.min(5000, topAltitudeM * 0.1);
    const driftRad = (timeS * DRIFT_MS) / radiusM;
    const stepRad = SPACING_M / radiusM;
    const reachRad = (view.viewRadiusM + 3000) / radiusM;
    const centre = view.focusAngleRad - rotationRad - driftRad;
    const first = Math.floor((centre - reachRad) / stepRad);
    const last = Math.ceil((centre + reachRad) / stepRad);
    if (last - first > 400) return;
    for (let k = first; k <= last; k += 1) {
      const presence = hash01(k * 3 + 1);
      if (presence > 0.55) continue;
      const altitudeM = lowM + (highM - lowM) * hash01(k * 3 + 2);
      const widthM = 500 + 1400 * hash01(k * 3 + 3);
      const a = rotationRad + driftRad + (k + hash01(k * 5)) * stepRad;
      const r = radiusM + altitudeM;
      const cx = view.centreX + r * Math.cos(a);
      const cy = view.centreY + r * Math.sin(a);
      if (Math.hypot(cx, cy) > view.viewRadiusM + widthM) continue;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const sx = -uy;
      const sy = ux;
      const puffs = 5 + Math.floor(hash01(k * 7) * 5);
      // A flat-bottomed cluster: a shaded underside, then the bright puffs.
      g.ellipse(cx, cy, widthM * 0.5, widthM * 0.08).fill({ color: shadeTo(color, 0.82), alpha: 0.55 });
      for (let i = 0; i < puffs; i += 1) {
        const t = (i / (puffs - 1) - 0.5) * 0.9;
        const pr = widthM * (0.12 + 0.12 * hash01(k * 11 + i)) * (1 - Math.abs(t) * 0.8);
        const lift = pr * (0.4 + 0.5 * hash01(k * 13 + i));
        const px = cx + sx * t * widthM + ux * lift;
        const py = cy + sy * t * widthM + uy * lift;
        g.circle(px, py, pr).fill({ color, alpha: 0.72 });
      }
    }
  }
}

/** Darkens a colour by a factor. */
function shadeTo(color: number, factor: number): number {
  const ch = (shift: number) => Math.round(((color >> shift) & 255) * factor);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
