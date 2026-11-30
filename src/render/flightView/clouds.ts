import { Container, Sprite, Texture } from 'pixi.js';
import type { ArcView } from './arc';
import { hash01 } from './ground';

/** One cloud every this many metres along the ground (some places have none). */
const SPACING_M = 2600;
/** How fast the clouds drift with the wind, along the ground (m/s). */
const DRIFT_MS = 4;
/** Different cloud shapes, picked per cloud. */
const SHAPES = 6;

/**
 * Clouds (Milestone LF, B3.6): soft, irregular cumulus drifting at a few kilometres in a world's air, which a climbing rocket
 * passes through. Each is a sprite of a noise-shaped cloud (bright on top, shaded underneath, feathered edges), so they read
 * as clouds rather than circles. Drawing only. Placed by body-fixed longitude, so they turn with the world, plus a slow drift.
 */
export class CloudLayer {
  readonly container = new Container();
  private readonly pool: Sprite[] = [];

  update(view: ArcView, radiusM: number, rotationRad: number, timeS: number, color: number | null, topAltitudeM: number): void {
    let used = 0;
    const done = () => {
      for (let i = used; i < this.pool.length; i += 1) this.pool[i]!.visible = false;
    };
    if (color === null || topAltitudeM <= 0 || view.zoom * 300 < 2) {
      done();
      return;
    }
    const lowM = Math.min(1500, topAltitudeM * 0.03);
    const highM = Math.min(5000, topAltitudeM * 0.1);
    const driftRad = (timeS * DRIFT_MS) / radiusM;
    const stepRad = SPACING_M / radiusM;
    const reachRad = (view.viewRadiusM + 3000) / radiusM;
    const centre = view.focusAngleRad - rotationRad - driftRad;
    const first = Math.floor((centre - reachRad) / stepRad);
    const last = Math.ceil((centre + reachRad) / stepRad);
    if (last - first > 400) {
      done();
      return;
    }
    for (let k = first; k <= last; k += 1) {
      if (hash01(k * 3 + 1) > 0.55) continue;
      const altitudeM = lowM + (highM - lowM) * hash01(k * 3 + 2);
      const widthM = 700 + 1800 * hash01(k * 3 + 3);
      const a = rotationRad + driftRad + (k + hash01(k * 5)) * stepRad;
      const r = radiusM + altitudeM;
      const cx = view.centreX + r * Math.cos(a);
      const cy = view.centreY + r * Math.sin(a);
      if (Math.hypot(cx, cy) > view.viewRadiusM + widthM) continue;
      let sprite = this.pool[used];
      if (!sprite) {
        sprite = new Sprite();
        sprite.anchor.set(0.5, 0.4);
        this.pool.push(sprite);
        this.container.addChild(sprite);
      }
      used += 1;
      sprite.texture = cloudTexture(Math.floor(hash01(k * 7) * SHAPES));
      sprite.visible = true;
      sprite.tint = color;
      sprite.alpha = 0.92;
      sprite.position.set(cx, cy);
      // The drawing's y is up (the world container flips it), so the cloud stands upright on local "up".
      sprite.rotation = a - Math.PI / 2;
      sprite.width = widthM;
      sprite.height = -widthM * 0.42;
    }
    done();
  }
}

const textures: Texture[] = [];

/** A soft cumulus cloud on a canvas: noise-shaped, flat-bottomed, white on top and grey beneath, with feathered edges. */
function cloudTexture(shape: number): Texture {
  const known = textures[shape];
  if (known) return known;
  const w = 256;
  const h = 108;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w, h);
  const hash = (x: number, y: number) => {
    let v = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ (shape * 0x9e3779b1);
    v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
    v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const fbm = (x: number, y: number) => 0.5 * noise(x, y) + 0.25 * noise(x * 2.1, y * 2.1) + 0.125 * noise(x * 4.3, y * 4.3) + 0.0625 * noise(x * 8.7, y * 8.7);
  for (let py = 0; py < h; py += 1) {
    for (let px = 0; px < w; px += 1) {
      const u = (px / w) * 2 - 1;
      const v = 1 - py / h; // 0 at the bottom, 1 at the top
      // A dome: wide and flat at the base, rounded on top, with a lumpy outline from noise.
      const profile = Math.sqrt(Math.max(0, 1 - u * u)) * (0.75 + 0.5 * fbm(px / 40 + 3, 1.5));
      const lump = fbm(px / 26, py / 26);
      const inside = profile - v * 1.05 + (lump - 0.5) * 0.55;
      const base = Math.min(1, v / 0.12);
      const alpha = Math.max(0, Math.min(1, inside * 4.5)) * base;
      // Lit from above: bright tops, a soft grey underside.
      const light = 0.68 + 0.32 * Math.min(1, v * 1.4 + (lump - 0.5) * 0.4);
      const i = (py * w + px) * 4;
      const c = Math.round(255 * light);
      image.data[i] = c;
      image.data[i + 1] = c;
      image.data[i + 2] = Math.min(255, c + 6);
      image.data[i + 3] = Math.round(255 * alpha * 0.95);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = Texture.from(canvas);
  textures[shape] = texture;
  return texture;
}
