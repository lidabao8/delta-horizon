import { Container, Sprite, Texture } from 'pixi.js';
import type { PointLight } from '../sceneLights';

/**
 * Light from engines and explosions falling on the ground and the air around them (2026-12-12, the user: engine light that lights
 * up the surroundings, "realistic lighting"): a pool of the light's colour on the ground below a flame close to it, brightest
 * where the flame points, wider and fainter the higher the flame is (1 / (1 + (h / reach)²), as the parts get it), and in air a
 * faint halo where the flame's light scatters. Added on top of the ground's night shading, so it shows most in the dark and only a
 * little in daylight. Drawn from one soft round texture, a few sprites a frame.
 */

/** A ground point under a light: where it is (world metres, relative to the camera's focus), its up direction, and the light's height above it. */
export interface GroundUnder {
  readonly x: number;
  readonly y: number;
  readonly upRad: number;
  readonly heightM: number;
}

/** How bright a light's pool on the ground is (0–1 as the sprite's alpha before the day/night factor), and its half-width (m). */
export function groundPool(light: PointLight, heightM: number): { alpha: number; radiusM: number } {
  const h = Math.max(0, heightM);
  const fall = 1 / (1 + (h / light.reachM) ** 2);
  return { alpha: Math.min(0.9, 0.42 * light.intensity * fall), radiusM: light.reachM * 1.2 + h * 0.7 };
}

let soft: Texture | null = null;

/** A white disc fading smoothly to nothing at its edge (made once). */
function softTexture(): Texture {
  if (soft) return soft;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  // A falloff like the light's own, 1 / (1 + (2r)²), brought to nothing at the edge.
  for (let k = 0; k <= 8; k += 1) {
    const r = k / 8;
    const a = (1 / (1 + (r * 3) ** 2) - 0.1) / 0.9;
    gradient.addColorStop(r, `rgba(255,255,255,${Math.max(0, a).toFixed(3)})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  soft = Texture.from(canvas);
  return soft;
}

export class GroundGlowLayer {
  readonly container = new Container();
  private readonly pool: Sprite[] = [];
  private used = 0;

  private sprite(): Sprite {
    let s = this.pool[this.used];
    if (!s) {
      s = new Sprite(softTexture());
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.pool.push(s);
      this.container.addChild(s);
    }
    this.used += 1;
    s.visible = true;
    return s;
  }

  /**
   * Draws this frame's pools and halos. `under` finds the ground below a light (null where there is no ground near), `dark` is how
   * dark it is here (0 broad day, 1 night), `air` the air's pressure fraction at the lights.
   */
  update(lights: readonly PointLight[], under: (light: PointLight) => GroundUnder | null, dark: number, air: number): void {
    this.used = 0;
    // Added light shows against the dark; in daylight only a hint of it.
    const night = 0.22 + 0.78 * Math.min(1, Math.max(0, dark));
    for (const light of lights) {
      const color = (Math.round(light.r * 255) << 16) | (Math.round(light.g * 255) << 8) | Math.round(light.b * 255);
      const ground = under(light);
      if (ground) {
        const { alpha, radiusM } = groundPool(light, ground.heightM);
        if (alpha * night > 0.01) {
          // Where the flame points, along the ground: the pool leans that way.
          const ax = -Math.sin(ground.upRad);
          const ay = Math.cos(ground.upRad);
          const lean = (light.dirX * ax + light.dirY * ay) * Math.min(ground.heightM, radiusM) * 0.6;
          const s = this.sprite();
          s.tint = color;
          s.alpha = alpha * night;
          // Flattened along the ground (seen from the side, the lit ground is a thin strip). With no air to light above
          // it, the strip's middle sinks into the ground so no glow floats over airless ground.
          const height = Math.max(radiusM * 0.32, 0.6);
          const sink = height * 0.3 * (1 - Math.min(1, Math.max(0, air)));
          s.position.set(ground.x + ax * lean - Math.cos(ground.upRad) * sink, ground.y + ay * lean - Math.sin(ground.upRad) * sink);
          s.rotation = ground.upRad - Math.PI / 2;
          s.width = radiusM * 2.4;
          s.height = height;
        }
      }
      // Air scatters the flame's light into a soft halo; none in a vacuum.
      const haze = Math.min(1, Math.sqrt(Math.max(0, air))) * Math.min(0.5, 0.12 * light.intensity) * night;
      if (haze > 0.01) {
        const s = this.sprite();
        s.tint = color;
        s.alpha = haze;
        s.position.set(light.x, light.y);
        s.rotation = 0;
        s.width = light.reachM * 6;
        s.height = light.reachM * 6;
      }
    }
    for (let i = this.used; i < this.pool.length; i += 1) this.pool[i]!.visible = false;
  }

  clear(): void {
    this.used = 0;
    for (const s of this.pool) s.visible = false;
  }
}
