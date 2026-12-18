import { Graphics, type Sprite } from 'pixi.js';
import type { SimContext } from '../../sim/world/context';
import type { SkyMotion } from '../flightView/aberration';
import { MenuShip } from './menuShip';
import { MenuScene, drawWorld } from './sceneKit';
import { beam, glow, ring, ringTexture } from './textures';
import { allOut, beamCore, catalyzedShip, magSailShip, ramjetShip } from './ships';

/** The nose's direction (y up) of the beam-core ship between the stars. */
const CRUISE_RAD = 0.5;

/** Scene 5: the beam-core ship at half the speed of light, the stars ahead crowded together and bluer. */
export class BetweenTheStars extends MenuScene {
  private readonly ship: MenuShip;
  // The sky's frame is y up, like the sim's.
  override readonly motion: SkyMotion = { directionRad: CRUISE_RAD, beta: 0.5 };

  constructor(sim: SimContext) {
    super('Between the stars', 'Antimatter, at half the speed of light');
    const design = beamCore();
    this.ship = new MenuShip(sim.catalog, design, { burning: { engine: 1 }, panels: allOut(design, 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    // Home, far behind: a small warm glow down and to the left. Ahead, the crowded stars glow a little blue.
    this.art.addChild(glow(0x6f8cff, w * 1.0, h * 0.05, h * 0.9, 0.22), glow(0xff9a60, w * 0.36, h * 0.95, h * 0.18, 0.5), glow(0xfff0d0, w * 0.36, h * 0.95, h * 0.03, 0.9));
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    this.ship.place(w * 0.67 + s * 1.2, h * 0.5 - s * 0.7, h * 0.66, CRUISE_RAD, CRUISE_RAD + Math.PI * 0.92, 0.55, timeS);
  }
}

/** Scene 6: braking toward Gloam under Cinder, the red dwarf. */
export class ArrivingAtGloam extends MenuScene {
  private readonly ship: MenuShip;
  private sunFromShip = 0;
  private sunFromGloam = 0;

  constructor(private readonly sim: SimContext) {
    super('Arriving at Gloam', 'A world of another star');
    const design = catalyzedShip();
    this.ship = new MenuShip(sim.catalog, design, { burning: { engine: 1 }, panels: allOut(design, 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    const star = { x: w * 1.02, y: h * 0.1 };
    const gloam = { x: w * 0.7, y: h * 0.78 };
    this.sunFromGloam = Math.atan2(gloam.y - star.y, star.x - gloam.x);
    this.sunFromShip = Math.atan2(h * 0.36 - star.y, star.x - w * 0.52);
    const disc = new Graphics().circle(star.x, star.y, h * 0.19).fill(0xff7a48).circle(star.x, star.y, h * 0.16).fill(0xffa070);
    this.art.addChild(glow(0xff4a1a, star.x, star.y, h * 1.2, 0.55), disc, glow(0xffd0a0, star.x, star.y, h * 0.32, 0.6));
    const g = new Graphics();
    drawWorld(g, this.sim, 'gloam', { cx: gloam.x, cy: gloam.y, radiusPx: h * 0.3, sunRad: this.sunFromGloam, turnRad: 2 });
    this.art.addChild(g);
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    // Turned round (flip and burn): the nose back up and to the left, the flame toward Gloam.
    this.ship.place(w * 0.52 + s * 1.6, h * 0.34 + s * 1.2, h * 0.36, 2.55, this.sunFromShip, 1, timeS);
  }
}

/** Scene 7: a ramjet ship coasting past the Twins, white Kindle and orange Spark, over Tinder. */
export class TheTwins extends MenuScene {
  private readonly ship: MenuShip;
  private readonly field = new Graphics();
  private sunFromShip = 0;

  constructor(private readonly sim: SimContext) {
    super('The Twins', 'Kindle and Spark');
    const design = ramjetShip();
    this.ship = new MenuShip(sim.catalog, design, { panels: allOut(design, 'radiator') });
    this.front.addChild(this.field, this.ship.container);
  }

  protected layout(w: number, h: number): void {
    const kindle = { x: w * 0.82, y: h * 0.25 };
    const spark = { x: w * 0.57, y: h * 0.13 };
    this.sunFromShip = Math.atan2(h * 0.6 - kindle.y, kindle.x - w * 0.57);
    this.art.addChild(
      glow(0x9fb8ff, kindle.x, kindle.y, h * 0.95, 0.45),
      glow(0xe8f0ff, kindle.x, kindle.y, h * 0.2, 0.9),
      glow(0xffffff, kindle.x, kindle.y, h * 0.05, 1),
      glow(0xe07a2a, spark.x, spark.y, h * 0.45, 0.45),
      glow(0xffb45a, spark.x, spark.y, h * 0.1, 0.9),
      glow(0xfff0d0, spark.x, spark.y, h * 0.025, 1),
    );
    const g = new Graphics();
    drawWorld(g, this.sim, 'tinder', { cx: w * 0.96, cy: h * 1.2, radiusPx: h * 0.52, sunRad: Math.atan2(h * 1.2 - kindle.y, kindle.x - w * 0.96), turnRad: 0.7 });
    this.art.addChild(g);
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    const angle = 0.32;
    const x = w * 0.55 + s * 3;
    const y = h * 0.62 - s * 1;
    const length = h * 0.34;
    this.ship.place(x, y, length, angle, this.sunFromShip, 1, timeS);
    // The ramjet's magnetic funnel ahead of the nose: faint arcs that pulse outward.
    const g = this.field.clear();
    const nose = { x: x + Math.cos(angle) * length * 0.5, y: y - Math.sin(angle) * length * 0.5 };
    for (let i = 0; i < 4; i += 1) {
      const t = (timeS * 0.35 + i / 4) % 1;
      const reach = length * (0.15 + t * 0.9);
      const spread = length * (0.12 + t * 0.55);
      const cx = nose.x + Math.cos(angle) * reach;
      const cy = nose.y - Math.sin(angle) * reach;
      const px = Math.sin(angle) * spread;
      const py = Math.cos(angle) * spread;
      g.moveTo(cx - px, cy - py).quadraticCurveTo(cx + Math.cos(angle) * spread * 0.35, cy - Math.sin(angle) * spread * 0.35, cx + px, cy + py);
      g.stroke({ color: 0x8fd8ff, alpha: 0.22 * (1 - t), width: 1.5 });
    }
  }
}

/** Scene 8: Lantern, the neutron star, its two beams sweeping round, a magnetic-sail ship in their light. */
export class LanternPulsar extends MenuScene {
  private readonly ship: MenuShip;
  private beams: Sprite[] = [];
  private sunFromShip = 0;

  constructor(sim: SimContext) {
    super('Lantern', 'The pulsar');
    const design = magSailShip();
    this.ship = new MenuShip(sim.catalog, design, { panels: allOut(design, 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    const star = { x: w * 0.7, y: h * 0.42 };
    this.sunFromShip = Math.atan2(h * 0.74 - star.y, star.x - w * 0.5);
    // What is left of the star that made it: faint clouds of glowing gas round it.
    this.art.addChild(
      glow(0x2ab0a0, star.x - h * 0.35, star.y - h * 0.2, h * 0.7, 0.16),
      glow(0xb050c0, star.x + h * 0.3, star.y + h * 0.25, h * 0.75, 0.14),
      glow(0x4060d0, star.x + h * 0.1, star.y - h * 0.3, h * 0.6, 0.14),
      glow(0x7a8cff, star.x, star.y, h * 0.6, 0.3),
    );
    const reach = Math.hypot(w, h) * 1.1;
    this.beams = [0, Math.PI].map(() => beam(star.x, star.y, reach, h * 0.12, 0, 0xcfe0ff, 0.55));
    this.art.addChild(...this.beams, glow(0xcfe0ff, star.x, star.y, h * 0.12, 1), glow(0xffffff, star.x, star.y, h * 0.03, 1));
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    // Far slower than its real once a second, which would only flash.
    const axis = 0.6 + timeS * 0.11;
    this.beams.forEach((sprite, index) => (sprite.rotation = axis + index * Math.PI));
    this.ship.place(w * 0.5 + s * 1.6, h * 0.74 - s * 0.8, h * 0.26, 0.55, this.sunFromShip, 0.9, timeS);
  }
}

/** Scene 9: the Maw, a black hole with its glowing disk, a ship keeping its distance. */
export class TheMaw extends MenuScene {
  private readonly ship: MenuShip;
  private sunFromShip = 0;

  constructor(sim: SimContext) {
    super('The Maw', 'The black hole');
    this.ship = new MenuShip(sim.catalog, catalyzedShip(), { panels: allOut(catalyzedShip(), 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    const cx = w * 0.69;
    const cy = h * 0.45;
    const shadow = h * 0.085;
    const diskOuter = h * 0.62;
    const tilt = -0.09;
    const squash = 0.17;
    this.sunFromShip = Math.atan2(h * 0.78 - cy, cx - w * 0.47);
    const disk = [
      { at: 0, color: 0xfff6e0, alpha: 0 },
      { at: 0.03, color: 0xfff6e0, alpha: 1 },
      { at: 0.16, color: 0xffd080, alpha: 0.9 },
      { at: 0.38, color: 0xff8a30, alpha: 0.6 },
      { at: 0.7, color: 0xb03a10, alpha: 0.25 },
      { at: 1, color: 0x501008, alpha: 0 },
    ];
    const inner = 0.2;
    this.art.addChild(
      glow(0xff7020, cx, cy, h * 0.9, 0.22),
      ring(ringTexture('maw-disk', inner, 1, disk, 'top'), cx, cy, diskOuter, squash, tilt, true),
      // The far side of the disk, its light bent up over the top of the hole and under it: a ring round the shadow.
      ring(ringTexture('maw-lens', 0.62, 1, [
        { at: 0, color: 0xfff0d0, alpha: 0 },
        { at: 0.12, color: 0xfff0d0, alpha: 0.95 },
        { at: 0.45, color: 0xffa040, alpha: 0.45 },
        { at: 1, color: 0x802008, alpha: 0 },
      ], 'whole'), cx, cy, shadow * 1.75, 0.92, tilt, true),
      new Graphics().circle(cx, cy, shadow).fill(0x000000),
      new Graphics().circle(cx, cy, shadow * 1.04).stroke({ color: 0xfff4dc, alpha: 0.85, width: Math.max(1, h * 0.0025) }),
      ring(ringTexture('maw-disk', inner, 1, disk, 'bottom'), cx, cy, diskOuter, squash, tilt, true),
    );
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    this.ship.place(w * 0.47 + s * 2, h * 0.79 - s * 0.6, h * 0.2, 0.15, this.sunFromShip, 0.8, timeS);
  }
}
