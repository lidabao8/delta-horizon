import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { PALETTE } from '../palette';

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
    // Sky coordinates are y-up like the world.
    this.container.scale.set(1, -1);
  }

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
