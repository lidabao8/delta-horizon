import { Container, Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { PALETTE } from '../palette';

const DURATION_S = 2.2;

interface Explosion {
  /** Body-fixed longitude of the crash. */
  readonly longitudeRad: number;
  /** For a collision in flight (Milestone 7b): where it happened, relative to the body's center; it stays there. */
  readonly at?: Vec2;
  readonly startTimeS: number;
  /** Rough size of what blew up (m). */
  readonly sizeM: number;
  readonly graphic: Graphics;
}

/** Short-lived explosions where vessels were destroyed. They sit on the ground and turn with the body. */
export class ExplosionLayer {
  readonly container = new Container();
  private explosions: Explosion[] = [];

  add(longitudeRad: number, startTimeS: number, sizeM: number, at?: Vec2): void {
    const graphic = new Graphics();
    this.container.addChild(graphic);
    this.explosions.push({ longitudeRad, startTimeS, sizeM, graphic, ...(at ? { at } : {}) });
  }

  clear(): void {
    for (const explosion of this.explosions) explosion.graphic.destroy();
    this.explosions = [];
  }

  /** With reduced flashing the fireball is dimmer and has no bright core. */
  reducedFlashing = false;

  /** `surfacePoint` gives the position, relative to the camera focus, of the ground at a body-fixed longitude. */
  update(timeS: number, surfacePoint: (longitudeRad: number) => { position: Vec2; upRad: number }, centre?: Vec2): void {
    this.explosions = this.explosions.filter((explosion) => {
      const age = timeS - explosion.startTimeS;
      if (age < 0 || age > DURATION_S) {
        explosion.graphic.destroy();
        return false;
      }
      // A collision in flight sits where it happened; a crash sits on the ground and turns with it.
      const { position, upRad } =
        explosion.at && centre
          ? { position: { x: centre.x + explosion.at.x, y: centre.y + explosion.at.y }, upRad: Math.atan2(explosion.at.y, explosion.at.x) }
          : surfacePoint(explosion.longitudeRad);
      const g = explosion.graphic;
      g.clear();
      g.position.set(position.x, position.y);
      g.rotation = upRad - Math.PI / 2;

      const progress = age / DURATION_S;
      const fade = 1 - progress;
      const radiusM = explosion.sizeM * (0.5 + 1.5 * (1 - Math.exp(-4 * progress)));
      // A fireball that swells and fades, with a brighter core, then smoke.
      g.circle(0, radiusM * 0.5, radiusM).fill({ color: PALETTE.plumeOuter, alpha: (this.reducedFlashing ? 0.35 : 0.75) * fade });
      if (!this.reducedFlashing) {
        g.circle(0, radiusM * 0.45, radiusM * 0.6).fill({ color: PALETTE.plumeCore, alpha: 0.9 * fade * fade });
      }
      g.circle(0, radiusM * (0.8 + progress), radiusM * (0.5 + 0.6 * progress)).fill({
        color: 0x30333a,
        alpha: 0.45 * fade,
      });
      // Fragments thrown outwards on simple arcs.
      for (let i = 0; i < 7; i += 1) {
        const angle = Math.PI * (0.12 + (0.76 * i) / 6);
        const speedM = explosion.sizeM * (3.2 + 1.3 * ((i * 37) % 5));
        const x = Math.cos(angle) * speedM * progress;
        const y = Math.sin(angle) * speedM * progress - 4.5 * explosion.sizeM * progress * progress;
        if (y < 0) continue;
        g.circle(x, y, explosion.sizeM * 0.09).fill({ color: PALETTE.engineBell, alpha: fade });
      }
      return true;
    });
  }
}
