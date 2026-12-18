import { Graphics } from 'pixi.js';
import type { SimContext } from '../../sim/world/context';
import { TITANUS_RINGS } from '../mapView/gasGiantMap';
import { MenuShip } from './menuShip';
import { MenuScene, drawWorld } from './sceneKit';
import { glow, ring, ringTexture, type RingStop } from './textures';
import { allOut, fusionSkimmer, torchRunner } from './ships';

/** Scene 3: the fusion skimmer running along Tempest's cloud tops, Squall beyond. */
export class SkimmingTempest extends MenuScene {
  private readonly ship: MenuShip;
  private readonly sunRad = Math.PI * 0.85;

  constructor(private readonly sim: SimContext) {
    super('Skimming Tempest', 'Fusion');
    const design = fusionSkimmer();
    this.ship = new MenuShip(sim.catalog, design, { burning: { engine: 1 }, panels: allOut(design, 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    this.art.addChild(glow(0xfff0d0, -w * 0.02, h * 0.1, h * 0.7, 0.35));
    const g = new Graphics();
    drawWorld(g, this.sim, 'squall', { cx: w * 0.5, cy: h * 0.18, radiusPx: h * 0.028, sunRad: this.sunRad, turnRad: 0.5 });
    drawWorld(g, this.sim, 'tempest', { cx: w * 0.9, cy: h * 0.66, radiusPx: h * 0.62, sunRad: this.sunRad, turnRad: 0.3 });
    this.art.addChild(g);
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    this.ship.place(w * 0.47 + s * 5, h * 0.62 - s * 1.4, h * 0.2, 0.22, this.sunRad, 1, timeS);
  }
}

/** Titanus's ring bands as stops of one glowing ring, from its inner edge (0) to its outer (1). */
function titanusStops(): RingStop[] {
  const span = TITANUS_RINGS.outerRatio - TITANUS_RINGS.innerRatio;
  const at = (ratio: number): number => (ratio - TITANUS_RINGS.innerRatio) / span;
  const stops: RingStop[] = [];
  for (const band of TITANUS_RINGS.bands) {
    const a = at(band.innerRatio);
    const b = at(band.outerRatio);
    stops.push({ at: a + 0.002, color: band.color, alpha: 0 }, { at: a + 0.012, color: band.color, alpha: band.alpha * 1.4 });
    stops.push({ at: b - 0.012, color: band.color, alpha: band.alpha * 1.4 }, { at: b - 0.002, color: band.color, alpha: 0 });
  }
  return stops.sort((p, q) => p.at - q.at);
}

/** Scene 4: Titanus and its rings, a torch ship crossing in front. */
export class RingsOfTitanus extends MenuScene {
  private readonly ship: MenuShip;
  private readonly sunRad = Math.PI * 0.93;

  constructor(private readonly sim: SimContext) {
    super('The rings of Titanus', 'Fusion');
    const design = torchRunner();
    this.ship = new MenuShip(sim.catalog, design, { burning: { engine: 1 }, panels: allOut(design, 'radiator') });
    this.front.addChild(this.ship.container);
  }

  protected layout(w: number, h: number): void {
    const cx = w * 0.7;
    const cy = h * 0.47;
    const r = h * 0.24;
    const outer = r * TITANUS_RINGS.outerRatio;
    const inner = TITANUS_RINGS.innerRatio / TITANUS_RINGS.outerRatio;
    const stops = titanusStops();
    const tilt = -0.26;
    const squash = 0.24;
    this.art.addChild(glow(0xfff0d0, -w * 0.05, h * 0.45, h * 0.6, 0.3));
    const moons = new Graphics();
    drawWorld(moons, this.sim, 'rime', { cx: w * 0.95, cy: h * 0.14, radiusPx: h * 0.022, sunRad: this.sunRad, turnRad: 1 });
    this.art.addChild(moons);
    this.art.addChild(ring(ringTexture('titanus', inner, 1, stops, 'top'), cx, cy, outer, squash, tilt));
    const g = new Graphics();
    drawWorld(g, this.sim, 'titanus', { cx, cy, radiusPx: r, sunRad: this.sunRad, turnRad: 0.8 });
    this.art.addChild(g);
    this.art.addChild(ring(ringTexture('titanus', inner, 1, stops, 'bottom'), cx, cy, outer, squash, tilt));
  }

  frame(s: number, timeS: number, w: number, h: number): void {
    this.ship.place(w * 0.48 + s * 4.5, h * 0.8 - s * 1.6, h * 0.22, 0.3, this.sunRad, 1, timeS);
  }
}
