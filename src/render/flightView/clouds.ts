import { Container, Graphics } from 'pixi.js';
import type { ArcView } from './arc';
import { CloudRingView, cloudAt, cloudDriftRad, cloudPeriod, cloudTint, drawCloud, underColor } from '../cloudField';

/** Closer than this (pixels per metre) the clouds in sight are drawn each frame; farther out, the ring made once. */
const RING_BELOW_ZOOM = 0.05;

/**
 * Clouds in the flight view (Milestone LF, SFS style): flat low-poly cumulus at a few kilometres, the same at every zoom
 * (`cloudField`). Close up, the few in sight are drawn each frame (exact at any zoom); from farther out, the whole ring of
 * the world's clouds is drawn from geometry made once, shaded smoothly for dusk and night. Drawing only.
 */
export class CloudLayer {
  readonly container = new Container();
  private readonly near = new Graphics();
  private readonly ringHolder = new Container();
  private ring: CloudRingView | null = null;
  private ringKey = '';

  constructor() {
    this.container.addChild(this.near, this.ringHolder);
  }

  update(view: ArcView, radiusM: number, rotationRad: number, timeS: number, color: number | null, topAltitudeM: number, sunRad?: number, bodyId = ''): void {
    const g = this.near.clear();
    this.ringHolder.visible = false;
    if (color === null || topAltitudeM <= 0) return;
    const driftRad = cloudDriftRad(timeS, radiusM);
    if (view.zoom < RING_BELOW_ZOOM) {
      this.showRing(view, radiusM, rotationRad + driftRad, color, topAltitudeM, sunRad, bodyId);
      return;
    }
    const period = cloudPeriod(radiusM);
    const stepRad = (2 * Math.PI) / period;
    const reachRad = (view.viewRadiusM + 3000) / radiusM;
    const centre = view.focusAngleRad - rotationRad - driftRad;
    const first = Math.floor((centre - reachRad) / stepRad) - 1;
    const last = Math.ceil((centre + reachRad) / stepRad);
    if (last - first > 400) return;
    for (let k = first; k <= last; k += 1) {
      const cloud = cloudAt(k, radiusM, topAltitudeM);
      if (!cloud) continue;
      const a = rotationRad + driftRad + cloud.lonRad;
      const r = radiusM + cloud.altitudeM;
      const cx = view.centreX + r * Math.cos(a);
      const cy = view.centreY + r * Math.sin(a);
      if (Math.hypot(cx, cy) > view.viewRadiusM + cloud.widthM) continue;
      const top = cloudTint(color, a, sunRad);
      drawCloud(g, cloud, view.centreX, view.centreY, radiusM, a, top, underColor(top));
    }
  }

  private showRing(view: ArcView, radiusM: number, turnRad: number, color: number, topAltitudeM: number, sunRad: number | undefined, bodyId: string): void {
    const key = `${bodyId}:${radiusM}:${topAltitudeM}`;
    if (key !== this.ringKey || !this.ring) {
      this.ring?.destroy();
      this.ring = new CloudRingView(key, radiusM, topAltitudeM);
      this.ringHolder.addChild(this.ring.container);
      this.ringKey = key;
    }
    this.ringHolder.visible = true;
    this.ring.container.position.set(view.centreX, view.centreY);
    this.ring.container.rotation = turnRad;
    // Dusk and night change smoothly across the clouds (2026-12-13), not slice by slice.
    this.ring.tint(color, turnRad, sunRad);
  }
}
