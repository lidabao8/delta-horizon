import { Container, Graphics, Sprite } from 'pixi.js';
import { planetTexture } from './planetTexture';
import type { Assembly } from '../sim/vessel/assemble';
import { StarLayer } from './flightView/stars';
import { drawVessel } from './flightView/vesselGraphic';
import { drawPlume } from './flightView/plume';
import { PartLightingFilter, lightInDrawing, litShapes } from './partLighting';

/**
 * The backdrop behind the main menu (Milestone LF, A5.1): a rocket burning over Cradle seen from space, lit like flight by
 * the part-lighting filter. (The space center shows the live launch site instead.)
 */
export class SceneBackdrop {
  readonly container = new Container();
  private readonly stars = new StarLayer();
  private readonly scene = new Graphics();
  private readonly planet = new Sprite();
  private readonly shade = new Graphics();
  private readonly rocketHolder = new Container();
  private readonly rocket = new Graphics();
  private readonly plume = new Graphics();
  private readonly lighting = new PartLightingFilter();

  constructor(private readonly assembly: Assembly) {
    drawVessel(this.rocket, assembly);
    this.lighting.setShapes(litShapes(assembly));
    this.rocket.filters = [this.lighting];
    this.rocketHolder.addChild(this.plume, this.rocket);
    this.planet.anchor.set(0.5);
    this.container.addChild(this.stars.container, this.scene, this.planet, this.shade, this.rocketHolder);
    this.container.visible = false;
  }

  show(mode: 'menu' | null): void {
    this.container.visible = mode !== null;
  }



  update(width: number, height: number, timeS: number): void {
    if (!this.container.visible) return;
    this.drawMenu(width, height, timeS);
  }

  private drawMenu(width: number, height: number, timeS: number): void {
    this.stars.container.visible = true;
    this.stars.update(width, height, 0.15);
    this.stars.setSun(Math.PI * 0.82, 0.9, width, height);
    const g = this.scene.clear();
    // Cradle, large, low on the right: atmosphere rings, the ground, seas, clouds, and its night side away from the sun.
    const r = height * 0.85;
    const cx = width * 0.78;
    const cy = height * 1.38;
    for (let i = 6; i >= 1; i -= 1) g.circle(cx, cy, r * (1 + i * 0.012)).fill({ color: 0x62b2f2, alpha: 0.07 });
    // Cradle's own texture, turning slowly; its night side toward the lower right (the sun is up and to the left).
    this.planet.visible = true;
    this.planet.texture = planetTexture({ id: 'cradle', surface: 'grass', groundColor: 0x567f3f, seaColor: 0x2a5f93, cloudColor: 0xffffff });
    this.planet.position.set(cx, cy);
    this.planet.width = this.planet.height = r * 2;
    this.planet.rotation = timeS * 0.004;
    const shade = this.shade.clear();
    const away = Math.atan2(0.6, 0.8);
    for (const [spread, alpha] of [[Math.PI / 2 + 0.3, 0.1], [Math.PI / 2 + 0.18, 0.1], [Math.PI / 2 + 0.06, 0.1], [Math.PI / 2 - 0.06, 0.12], [Math.PI / 2 - 0.18, 0.12], [Math.PI / 2 - 0.3, 0.12]] as const) {
      const points: number[] = [];
      for (let i = 0; i <= 64; i += 1) {
        const a = away - spread + (2 * spread * i) / 64;
        points.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      shade.poly(points).fill({ color: 0x02040a, alpha });
    }

    // The rocket, burning, drifting a little.
    const zoom = height / 70;
    const angle = 0.95 + Math.sin(timeS * 0.25) * 0.04;
    this.rocketHolder.position.set(width * 0.56 + Math.sin(timeS * 0.2) * 8, height * 0.44 + Math.cos(timeS * 0.17) * 6);
    this.rocketHolder.scale.set(zoom, -zoom);
    this.rocketHolder.rotation = -(angle - Math.PI / 2);
    this.rocketHolder.visible = true;
    // The sun's direction in the drawing's frame: up and to the left on screen.
    this.lighting.setLight(this.rocket, lightInDrawing(Math.PI * 0.82, angle), 1);
    const engines = this.assembly.allParts.filter((part) => part.def.engine);
    const lowest = engines.reduce<(typeof engines)[number] | null>((low, part) => (!low || part.bottomM < low.bottomM ? part : low), null);
    this.plume.clear();
    if (lowest) {
      this.plume.position.set(-lowest.acrossM, lowest.bottomM);
      drawPlume(this.plume, { output: 1, vacuum: 1, nozzleWidthM: lowest.diameterM * 0.8, timeS, clearanceM: Infinity, flicker: true });
    }
  }
}
