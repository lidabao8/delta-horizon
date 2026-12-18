import { Graphics } from 'pixi.js';
import type { Blueprint } from '../../sim/data/blueprintSchema';
import type { SimContext } from '../../sim/world/context';
import { assemble } from '../../sim/vessel/assemble';
import { MenuShip } from './menuShip';
import { MenuScene, drawWorld } from './sceneKit';
import { glow } from './textures';
import { allOut, lander } from './ships';

/** Up and to the left (y up), where the star stands in the first scenes. */
const UPPER_LEFT = Math.PI * 0.8;

/** Scene 1: the starter rocket burning out of Cradle's air, Lumen beyond. */
export class LeavingCradle extends MenuScene {
  private readonly ship: MenuShip;
  private readonly engineId: string | null;

  constructor(private readonly sim: SimContext, rocket: Blueprint) {
    super('Leaving Cradle', 'Chemical rockets');
    // The lowest engine burns: the first stage's.
    const lowest = assemble(rocket, sim.catalog).allParts.filter((part) => part.def.engine).sort((a, b) => a.bottomM - b.bottomM)[0];
    this.engineId = lowest?.instanceId ?? null;
    this.ship = new MenuShip(sim.catalog, rocket, this.engineId ? { burning: { [this.engineId]: 1 } } : {});
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    this.art.addChild(glow(0xfff0d0, w * 0.1, -h * 0.05, h * 0.75, 0.45));
    const g = new Graphics();
    drawWorld(g, this.sim, 'lumen', { cx: w * 0.9, cy: h * 0.17, radiusPx: h * 0.035, sunRad: UPPER_LEFT, turnRad: 1.2 });
    drawWorld(g, this.sim, 'cradle', { cx: w * 0.8, cy: h * 1.42, radiusPx: h * 0.92, sunRad: UPPER_LEFT, turnRad: 0.4 });
    this.art.addChild(g);
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    const angle = 0.95 + Math.sin(timeS * 0.25) * 0.03;
    this.ship.place(w * 0.6 + s * 3, h * 0.45 - s * 2.2, h * 0.34, angle, UPPER_LEFT, 1, timeS);
  }
}

/** Scene 2: a lander braking down toward Lumen, Cradle half lit in its sky. */
export class DownToLumen extends MenuScene {
  private readonly ship: MenuShip;
  private readonly sunRad = 0.12;

  constructor(private readonly sim: SimContext) {
    super('Down to Lumen', 'The first moon');
    const design = lander();
    this.ship = new MenuShip(sim.catalog, design, { legsOut: 1, burning: { engine: 0.55 }, panels: allOut(design) });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    this.art.addChild(glow(0xfff4e0, w * 1.05, h * 0.38, h * 0.6, 0.35));
    const g = new Graphics();
    drawWorld(g, this.sim, 'cradle', { cx: w * 0.84, cy: h * 0.22, radiusPx: h * 0.1, sunRad: this.sunRad, turnRad: 2.4 });
    drawWorld(g, this.sim, 'lumen', { cx: w * 0.62, cy: h * 1.62, radiusPx: h * 1.0, sunRad: this.sunRad, turnRad: 0.9 });
    this.art.addChild(g);
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    const angle = Math.PI / 2 + 0.12 + Math.sin(timeS * 0.4) * 0.02;
    this.ship.place(w * 0.62 - s * 0.6, h * 0.42 + s * 1.8, h * 0.2, angle, this.sunRad, 1, timeS);
  }
}
