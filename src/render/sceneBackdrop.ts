import { Container, Graphics } from 'pixi.js';
import { drawAtmosphereBands, drawNight, drawPlanet, facetCount, type PlanetFrame } from './planetShape';
import { atmosphereRings } from './skyColour';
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
  private readonly rocketHolder = new Container();
  private readonly rocket = new Graphics();
  private readonly plume = new Graphics();
  private readonly lighting = new PartLightingFilter();

  constructor(private readonly assembly: Assembly) {
    drawVessel(this.rocket, assembly);
    this.lighting.setShapes(litShapes(assembly));
    this.rocket.filters = [this.lighting];
    this.rocketHolder.addChild(this.plume, this.rocket);
    this.container.addChild(this.stars.container, this.scene, this.rocketHolder);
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
    // Cradle, large, low on the right: the same faceted world as flight and the map, turning slowly, its night side toward
    // the lower right (the sun is up and to the left).
    const r = height * 0.85;
    const radiusM = 640_000;
    const k = r / radiusM;
    const shape: PlanetFrame = { cx: width * 0.78, cy: height * 1.38, k, flip: true, rotationRad: timeS * 0.004, radiusM, n: facetCount(radiusM, k) };
    drawAtmosphereBands(g, shape, atmosphereRings(70_000, 5_600, 0x7ab6e6, 0x1f4f9c));
    drawPlanet(g, shape, { groundColor: 0x567f3f, soilColor: 0x5a4632, surface: 'grass', seaColor: 0x2a5f93, padLongitudeRad: null }, k, null);
    drawNight(g, shape, Math.PI - Math.atan2(0.6, 0.8));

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
