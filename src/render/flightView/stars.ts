import { Container, Graphics } from 'pixi.js';
import { PALETTE } from '../palette';

/** Side of the square the stars are scattered over (px). Larger than any screen's diagonal. */
const FIELD_PX = 4096;
const STAR_COUNT = 2600;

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

  /** The stars in three batches, so lower graphics settings can show fewer of them. */
  private readonly tiers: Graphics[] = [];

  constructor() {
    const random = mulberry32(20261111);
    for (let tier = 0; tier < 3; tier += 1) {
      const stars = new Graphics();
      for (let i = 0; i < STAR_COUNT / 3; i += 1) {
        const x = (random() - 0.5) * FIELD_PX;
        const y = (random() - 0.5) * FIELD_PX;
        const brightness = random() ** 2.2; // mostly faint, a few bright
        const size = 0.9 + brightness * 1.3;
        stars.rect(x - size / 2, y - size / 2, size, size).fill({ color: PALETTE.star, alpha: 0.25 + 0.75 * brightness });
      }
      this.tiers.push(stars);
      this.container.addChild(stars);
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

  update(screenWidth: number, screenHeight: number, cameraRotationRad: number): void {
    this.container.position.set(screenWidth / 2, screenHeight / 2);
    this.container.rotation = cameraRotationRad;
  }
}
