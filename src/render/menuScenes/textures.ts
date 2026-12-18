import { Sprite, Texture } from 'pixi.js';

/**
 * Soft shapes for the main menu's scenes (2026-12-18), each painted once on a canvas and kept: glows, glowing rings and
 * beams. A sprite of one costs one quad a frame however smooth its gradient is. Drawing only; the browser makes the canvas.
 */

const cache = new Map<string, Texture>();

function painted(key: string, width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): Texture {
  const known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const texture = Texture.from(canvas);
  cache.set(key, texture);
  return texture;
}

/** `rgba()` of a 0xRRGGBB color. */
export const rgba = (color: number, alpha: number): string => `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`;

/** A round white glow, bright in the middle and fading smoothly to nothing at its edge; tint it. */
export function glowTexture(): Texture {
  return painted('glow', 256, 256, (g) => {
    const gradient = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.08, 'rgba(255,255,255,0.75)');
    gradient.addColorStop(0.25, 'rgba(255,255,255,0.28)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.07)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 256, 256);
  });
}

/** A round glow centred at (`x`, `y`), `radiusPx` to where it fades out. Added, so glows brighten what is under them. */
export function glow(color: number, x: number, y: number, radiusPx: number, alpha = 1): Sprite {
  const sprite = new Sprite(glowTexture());
  sprite.anchor.set(0.5);
  sprite.tint = color;
  sprite.alpha = alpha;
  sprite.blendMode = 'add';
  sprite.position.set(x, y);
  sprite.width = radiusPx * 2;
  sprite.height = radiusPx * 2;
  return sprite;
}

/** One ring of a glowing disk: from `inner` to `outer` (shares of the texture's radius), each stop an offset (0 inner, 1 outer). */
export interface RingStop {
  readonly at: number;
  readonly color: number;
  readonly alpha: number;
}

/**
 * A flat ring seen face on, as a texture 512 px across: the stops laid from `inner` to `outer` of its radius. `half` keeps only
 * the far (top) or near (bottom) half, so a squashed ring can pass behind a world and in front of it.
 */
export function ringTexture(key: string, inner: number, outer: number, stops: readonly RingStop[], half: 'top' | 'bottom' | 'whole'): Texture {
  const size = 512;
  return painted(`ring:${key}:${half}`, size, size, (g) => {
    const c = size / 2;
    const gradient = g.createRadialGradient(c, c, inner * c, c, c, outer * c);
    for (const stop of stops) gradient.addColorStop(Math.min(1, Math.max(0, stop.at)), rgba(stop.color, stop.alpha));
    g.fillStyle = gradient;
    g.beginPath();
    g.arc(c, c, outer * c, 0, 2 * Math.PI);
    g.arc(c, c, inner * c, 0, 2 * Math.PI, true);
    g.fill();
    if (half !== 'whole') g.clearRect(0, half === 'top' ? c : 0, size, c);
  });
}

/** A ring sprite centred at (`x`, `y`): `radiusPx` to the texture's edge, squashed to `squash` of its height, turned by `tiltRad`. */
export function ring(texture: Texture, x: number, y: number, radiusPx: number, squash: number, tiltRad: number, add = false): Sprite {
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5);
  sprite.position.set(x, y);
  sprite.width = radiusPx * 2;
  sprite.height = radiusPx * 2 * squash;
  sprite.rotation = tiltRad;
  if (add) sprite.blendMode = 'add';
  return sprite;
}

/** A beam of light leaving its source at the left edge, brightest along its middle and fading to its far end. */
export function beamTexture(): Texture {
  return painted('beam', 512, 64, (g) => {
    for (let y = 0; y < 64; y += 1) {
      const across = Math.abs(y - 31.5) / 32;
      const a = Math.exp(-across * across * 9);
      const gradient = g.createLinearGradient(0, 0, 512, 0);
      gradient.addColorStop(0, `rgba(255,255,255,${a})`);
      gradient.addColorStop(0.15, `rgba(255,255,255,${a * 0.7})`);
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gradient;
      g.fillRect(0, y, 512, 1);
    }
  });
}

/** A beam sprite from (`x`, `y`) toward `angleRad` (screen, y down), `lengthPx` long and `widthPx` wide where it starts. */
export function beam(x: number, y: number, lengthPx: number, widthPx: number, angleRad: number, color: number, alpha: number): Sprite {
  const sprite = new Sprite(beamTexture());
  sprite.anchor.set(0, 0.5);
  sprite.position.set(x, y);
  sprite.width = lengthPx;
  sprite.height = widthPx;
  sprite.rotation = angleRad;
  sprite.tint = color;
  sprite.alpha = alpha;
  sprite.blendMode = 'add';
  return sprite;
}

/** A soft vertical fade from `top` to `bottom` colors, 1 px wide: stretch it over the screen for a sky wash. */
export function washTexture(key: string, stops: readonly RingStop[]): Texture {
  return painted(`wash:${key}`, 1, 256, (g) => {
    const gradient = g.createLinearGradient(0, 0, 0, 256);
    for (const stop of stops) gradient.addColorStop(stop.at, rgba(stop.color, stop.alpha));
    g.fillStyle = gradient;
    g.fillRect(0, 0, 1, 256);
  });
}
