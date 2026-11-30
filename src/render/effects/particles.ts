import { Container, Sprite, Texture } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';

/** A soft white dot, drawn once in code and tinted per particle. */
function softDotTexture(): Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create a 2D canvas for the particle texture.');
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

/** One particle to make. Positions are metres in the body-fixed frame (so smoke stays over the ground as the body turns). */
export interface ParticleSpec {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly lifeS: number;
  readonly startSizeM: number;
  readonly endSizeM: number;
  readonly startColor: number;
  readonly endColor: number;
  readonly alpha: number;
  /**
   * Set for a jet that rides with a vessel (an RCS puff): then x, y, vx and vy are in that vessel's drawing frame, not the
   * body-fixed one, so the jet stays at its nozzle however fast the vessel moves.
   */
  readonly vesselId?: string;
  /** How old it already is (s): a puff made part-way through the frame, so a fast vessel leaves an even trail. */
  readonly ageS?: number;
}

interface Particle extends ParticleSpec {
  ageS: number;
  px: number;
  py: number;
}

const lerpColor = (a: number, b: number, t: number): number => {
  const ch = (shift: number): number => Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

/**
 * The one particle layer: every exhaust puff and RCS jet in the game is here, so one hard cap bounds the cost. A pool of
 * sprites is made once; a particle only moves a sprite. Over the cap, new particles are refused (never old ones dropped
 * mid-life), so a busy scene thins out instead of flickering.
 */
export class ParticleLayer {
  readonly container = new Container();
  private readonly texture = softDotTexture();
  private readonly sprites: Sprite[] = [];
  private live: Particle[] = [];
  private cap = 0;

  /** The most particles alive at once since the last reset: the measure of the cap in use. */
  peak = 0;

  setCap(cap: number): void {
    this.cap = cap;
    if (cap === 0) this.clear();
    else if (this.live.length > cap) this.live.length = cap;
  }

  get count(): number {
    return this.live.length;
  }

  get capacity(): number {
    return this.cap;
  }

  /** Makes a particle if there is room under the cap. Returns whether it did. */
  emit(spec: ParticleSpec): boolean {
    if (this.live.length >= this.cap) return false;
    this.live.push({ ...spec, ageS: spec.ageS ?? 0, px: spec.x, py: spec.y });
    return true;
  }

  clear(): void {
    this.live = [];
    for (const sprite of this.sprites) sprite.visible = false;
  }

  /**
   * Ages every particle by `dtS` of game time and places the sprites. `toWorld` turns a body-fixed position into the
   * drawing's world position (relative to the camera focus), and `fromVessel` does the same for a jet riding with a vessel (null when that vessel is not drawn); sprites farther than `zoomLimitM` from the focus are hidden.
   */
  update(dtS: number, toWorld: (x: number, y: number) => Vec2, zoomLimitM: number, fromVessel: (vesselId: string, x: number, y: number) => Vec2 | null = () => null): void {
    const survivors: Particle[] = [];
    for (const p of this.live) {
      p.ageS += dtS;
      if (p.ageS >= p.lifeS) continue;
      // A vessel-borne jet whose vessel is gone is dropped.
      if (p.vesselId !== undefined && fromVessel(p.vesselId, p.px, p.py) === null) continue;
      const slow = Math.exp(-2.5 * dtS);
      const vx = p.vx * slow;
      const vy = p.vy * slow;
      (p as { vx: number }).vx = vx;
      (p as { vy: number }).vy = vy;
      p.px += vx * dtS;
      p.py += vy * dtS;
      survivors.push(p);
    }
    this.live = survivors;
    this.peak = Math.max(this.peak, this.live.length);
    while (this.sprites.length < this.live.length) {
      const sprite = new Sprite(this.texture);
      sprite.anchor.set(0.5);
      this.sprites.push(sprite);
      this.container.addChild(sprite);
    }
    for (let i = 0; i < this.sprites.length; i += 1) {
      const sprite = this.sprites[i]!;
      const p = this.live[i];
      if (!p) {
        sprite.visible = false;
        continue;
      }
      const t = p.ageS / p.lifeS;
      const at = (p.vesselId !== undefined ? fromVessel(p.vesselId, p.px, p.py) : null) ?? toWorld(p.px, p.py);
      const sizeM = p.startSizeM + (p.endSizeM - p.startSizeM) * t;
      sprite.visible = Math.abs(at.x) < zoomLimitM && Math.abs(at.y) < zoomLimitM;
      sprite.position.set(at.x, at.y);
      // The texture is 64 px across: scale it to the size in metres.
      sprite.scale.set(sizeM / 64);
      sprite.tint = lerpColor(p.startColor, p.endColor, Math.min(1, t * 1.5));
      sprite.alpha = p.alpha * (1 - t) * Math.min(1, t * 8 + 0.15);
    }
  }
}
