import { Container, Graphics, GraphicsContext, Sprite, Texture } from 'pixi.js';
import { PALETTE } from '../palette';
import type { FarStar } from './farStars';

/** Side of the square the stars are scattered over (px). Larger than any screen's diagonal. */
const FIELD_PX = 4096;
const STAR_COUNT = 2600;
/** How far each batch shifts per metre the camera moves, in px: the far batch is fixed, the nearer two slide a little. */
export const PARALLAX_PX_PER_M = [0, 3e-5, 7e-5] as const;

/** A shift in px reduced to 0 to the field's size, so the tiled copies always cover the screen. */
export function wrapShift(shiftPx: number): number {
  return ((shiftPx % FIELD_PX) + FIELD_PX) % FIELD_PX;
}

/** A small deterministic generator, so the sky is the same every time. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The star field. Stars are infinitely far away, so they never shift as the
 * camera moves or zooms; they only turn when the camera turns. That makes
 * them a fixed reference for the vessel's rotation and for the planet's.
 */
export class StarLayer {
  readonly container = new Container();

  /** The stars in three batches, so lower graphics settings can show fewer of them, and each can slide at its own rate. */
  private readonly tiers: Container[] = [];
  /** The four tiled copies of each batch (one for the fixed far batch). */
  private readonly copies: Graphics[][] = [];

  constructor() {
    const random = mulberry32(20261111);
    for (let tier = 0; tier < 3; tier += 1) {
      const context = new GraphicsContext();
      for (let i = 0; i < STAR_COUNT / 3; i += 1) {
        const x = (random() - 0.5) * FIELD_PX;
        const y = (random() - 0.5) * FIELD_PX;
        const brightness = random() ** 2.2; // mostly faint, a few bright
        const size = 0.9 + brightness * 1.3;
        context.rect(x - size / 2, y - size / 2, size, size).fill({ color: PALETTE.star, alpha: 0.25 + 0.75 * brightness });
      }
      const holder = new Container();
      const copies = Array.from({ length: PARALLAX_PX_PER_M[tier]! === 0 ? 1 : 4 }, () => new Graphics(context));
      for (const copy of copies) holder.addChild(copy);
      this.copies.push(copies);
      this.tiers.push(holder);
      this.container.addChild(holder);
    }
    // Milestone LF (B4.3): a faint galaxy band across the far stars, a soft glow and a dense run of faint dots.
    const band = new GraphicsContext();
    const bandRandom = mulberry32(777);
    const tilt = 0.45;
    for (let i = 0; i < 90; i += 1) {
      const along = (bandRandom() - 0.5) * FIELD_PX * 0.95;
      const across = (bandRandom() - 0.5) * 120;
      const cx = Math.cos(tilt) * along - Math.sin(tilt) * across;
      const cy = Math.sin(tilt) * along + Math.cos(tilt) * across;
      band.ellipse(cx, cy, 200 + bandRandom() * 260, 50 + bandRandom() * 70).fill({ color: bandRandom() < 0.7 ? 0x9fb4ff : 0xffe2c8, alpha: 0.006 });
    }
    for (let i = 0; i < 900; i += 1) {
      const along = (bandRandom() - 0.5) * FIELD_PX * 0.9;
      const across = (bandRandom() + bandRandom() + bandRandom() - 1.5) * 110;
      const x = Math.cos(tilt) * along - Math.sin(tilt) * across;
      const y = Math.sin(tilt) * along + Math.cos(tilt) * across;
      band.rect(x, y, 0.9, 0.9).fill({ color: 0xdfe6f5, alpha: 0.18 + bandRandom() * 0.25 });
    }
    this.container.addChildAt(new Graphics(band), 0);
    // The star (B4.4): a glow from its direction, kept toward the edge of the view, with a faint flare.
    this.sun = new Sprite(sunGlowTexture());
    this.sun.anchor.set(0.5);
    this.sun.blendMode = 'add';
    this.sun.visible = false;
    this.container.addChild(this.farStars, this.sun);
    // Sky coordinates are y-up like the world.
    this.container.scale.set(1, -1);
  }

  private readonly sun: Sprite;
  /** Milestone N: the other stars, as points in their own direction. */
  private readonly farStars = new Graphics();

  /** Milestone N: draws the other stars (directions in the sky's y-up frame), and tints the star's glow with its own color. */
  setFarStars(stars: readonly FarStar[], screenWidth: number, screenHeight: number, sunTint = 0xffffff): void {
    this.farStars.clear();
    const reach = Math.hypot(screenWidth, screenHeight) * 0.36;
    for (const star of stars) {
      const x = Math.cos(star.directionRad) * reach;
      const y = Math.sin(star.directionRad) * reach;
      this.farStars.circle(x, y, star.radiusPx * 2.6).fill({ color: star.color, alpha: star.alpha * 0.12 });
      this.farStars.circle(x, y, star.radiusPx).fill({ color: star.color, alpha: star.alpha });
    }
    this.sun.tint = sunTint;
  }

  /**
   * Where the star is (direction in the body's frame, rad) and how strongly it shows (0 hidden, e.g. behind a planet or
   * washed out by the day sky, 1 in open space). Its glow sits toward the edge of the screen in that direction.
   */
  setSun(directionRad: number | null, strength: number, screenWidth: number, screenHeight: number, fade = 1): void {
    // Eased in real time (Milestone LF): passing into or out of a planet's shadow fades the glow over about a second
    // rather than switching it, which read as the view jumping.
    const nowMs = performance.now();
    const dtS = this.lastSunMs === null ? 1 : Math.min(0.5, (nowMs - this.lastSunMs) / 1000);
    this.lastSunMs = nowMs;
    const target = directionRad === null ? 0 : strength;
    this.sunShown += (target - this.sunShown) * Math.min(1, dtS * 2.2);
    if (directionRad !== null) this.sunDirectionRad = directionRad;
    this.sun.visible = this.sunShown * fade > 0.01 && this.sunDirectionRad !== null;
    if (!this.sun.visible || this.sunDirectionRad === null) return;
    const reach = Math.hypot(screenWidth, screenHeight) * 0.42;
    this.sun.position.set(Math.cos(this.sunDirectionRad) * reach, Math.sin(this.sunDirectionRad) * reach);
    this.sun.alpha = this.sunShown * fade;
    const size = Math.max(screenWidth, screenHeight) * 0.55;
    this.sun.width = size;
    this.sun.height = size;
  }

  private sunShown = 0;
  private sunDirectionRad: number | null = null;
  private lastSunMs: number | null = null;

  /** Shows a third, two thirds or all of the stars. */
  setDensity(quality: 'low' | 'medium' | 'high'): void {
    const shown = quality === 'low' ? 1 : quality === 'medium' ? 2 : 3;
    this.tiers.forEach((tier, index) => {
      tier.visible = index < shown;
    });
  }

  /** `focusX`, `focusY`: where the camera is, in metres from the body's centre, so the nearer batches can slide against the far one. */
  update(screenWidth: number, screenHeight: number, cameraRotationRad: number, focusX = 0, focusY = 0): void {
    this.container.position.set(screenWidth / 2, screenHeight / 2);
    this.container.rotation = cameraRotationRad;
    this.copies.forEach((copies, tier) => {
      if (copies.length < 4) return;
      const rate = PARALLAX_PX_PER_M[tier]!;
      const ox = wrapShift(-focusX * rate);
      const oy = wrapShift(-focusY * rate);
      // Four tiles side by side, so the shifted field always covers the screen with no seam.
      copies[0]!.position.set(ox - FIELD_PX, oy - FIELD_PX);
      copies[1]!.position.set(ox, oy - FIELD_PX);
      copies[2]!.position.set(ox - FIELD_PX, oy);
      copies[3]!.position.set(ox, oy);
    });
  }
}

let glow: Texture | null = null;

/** A soft white-gold glow with a bright core, made once on a canvas. */
function sunGlowTexture(): Texture {
  if (glow) return glow;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,250,1)');
  gradient.addColorStop(0.035, 'rgba(255,250,230,1)');
  gradient.addColorStop(0.07, 'rgba(255,230,170,0.55)');
  gradient.addColorStop(0.25, 'rgba(255,200,120,0.12)');
  gradient.addColorStop(1, 'rgba(255,180,100,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  // A thin horizontal flare streak.
  const streak = g.createLinearGradient(0, 0, size, 0);
  streak.addColorStop(0, 'rgba(255,240,210,0)');
  streak.addColorStop(0.5, 'rgba(255,240,210,0.35)');
  streak.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = streak;
  g.fillRect(0, size / 2 - 1.5, size, 3);
  glow = Texture.from(canvas);
  return glow;
}
