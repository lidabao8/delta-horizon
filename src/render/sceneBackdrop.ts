import { Container, FillGradient, Graphics } from 'pixi.js';
import type { Assembly } from '../sim/vessel/assemble';
import { StarLayer } from './flightView/stars';
import { drawVessel } from './flightView/vesselGraphic';
import { drawPlume } from './flightView/plume';
import { OUTLINE_COLOR } from './flightView/shading';
import { PartLightingFilter, lightInDrawing, litShapes } from './partLighting';

/** The places at the space center, as the panorama draws them, left to right. */
export type CampusPlace = 'builder' | 'research' | 'mission' | 'launchpad' | 'tracking' | 'records';

export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Where the ground line is on the panorama, as a fraction of the screen's height. */
const GROUND = 0.74;

/**
 * Where each building of the space center stands on screen (Milestone LF, A5.2), so the interface can put a clickable,
 * labelled hotspot over it. Pure numbers: the same layout the panorama draws.
 */
export function campusLayout(width: number, height: number): Record<CampusPlace, ScreenRect> {
  const ground = height * GROUND;
  const unit = Math.min(width / 1600, height / 900);
  const at = (fx: number, w: number, h: number): ScreenRect => ({ x: width * fx - (w * unit) / 2, y: ground - h * unit, w: w * unit, h: h * unit });
  return {
    builder: at(0.13, 250, 380),
    research: at(0.33, 190, 160),
    mission: at(0.48, 170, 150),
    launchpad: at(0.66, 150, 330),
    tracking: at(0.81, 140, 190),
    records: at(0.93, 120, 120),
  };
}

/**
 * The backdrops behind the main menu and the space center (Milestone LF, A5.1 and A5.2), drawn by the game in its own
 * SFS-like style. The menu: a rocket burning over Cradle seen from space. The space center: a side-view campus at the
 * pad, each building a place to go. Both are lit like flight: the rocket by the part-lighting filter.
 */
export class SceneBackdrop {
  readonly container = new Container();
  private readonly stars = new StarLayer();
  private readonly scene = new Graphics();
  private readonly rocketHolder = new Container();
  private readonly rocket = new Graphics();
  private readonly plume = new Graphics();
  private readonly lighting = new PartLightingFilter();
  private mode: 'menu' | 'campus' = 'menu';
  private hovered: CampusPlace | null = null;

  constructor(private readonly assembly: Assembly) {
    drawVessel(this.rocket, assembly);
    this.lighting.setShapes(litShapes(assembly));
    this.rocket.filters = [this.lighting];
    this.rocketHolder.addChild(this.plume, this.rocket);
    this.container.addChild(this.stars.container, this.scene, this.rocketHolder);
    this.container.visible = false;
  }

  show(mode: 'menu' | 'campus' | null): void {
    this.container.visible = mode !== null;
    if (mode) this.mode = mode;
  }

  /** The building under the pointer, drawn highlighted. */
  setHovered(place: CampusPlace | null): void {
    this.hovered = place;
  }

  update(width: number, height: number, timeS: number): void {
    if (!this.container.visible) return;
    if (this.mode === 'menu') this.drawMenu(width, height, timeS);
    else this.drawCampus(width, height, timeS);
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
    g.circle(cx, cy, r).fill(0x5c9e3c);
    let seed = 11;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const spin = timeS * 0.004;
    for (let i = 0; i < 18; i += 1) {
      const a = spin + rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.85;
      const s = r * (0.06 + 0.16 * rand());
      g.ellipse(cx + d * Math.cos(a), cy + d * Math.sin(a), s * 1.4, s).fill({ color: 0x2f7fc8, alpha: 0.9 });
    }
    for (let i = 0; i < 16; i += 1) {
      const a = spin * 1.4 + rand() * Math.PI * 2;
      const d = r * Math.sqrt(rand()) * 0.9;
      const s = r * (0.04 + 0.08 * rand());
      g.ellipse(cx + d * Math.cos(a), cy + d * Math.sin(a), s * 2.2, s * 0.5).fill({ color: 0xffffff, alpha: 0.5 });
    }
    // The night side, toward the lower right (the sun is up and to the left).
    g.circle(cx + r * 0.42, cy + r * 0.32, r * 0.98).fill({ color: 0x02040a, alpha: 0.55 });
    g.circle(cx, cy, r).stroke({ width: 3, color: 0x9fd2ff, alpha: 0.35 });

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

  private drawCampus(width: number, height: number, timeS: number): void {
    this.stars.container.visible = false;
    this.stars.setSun(null, 0, width, height);
    const g = this.scene.clear();
    const ground = height * GROUND;
    const unit = Math.min(width / 1600, height / 900);
    // Sky: a bright SFS blue down to a pale horizon.
    g.rect(0, 0, width, ground).fill(
      new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, colorStops: [{ offset: 0, color: 0x3d8fe0 }, { offset: 1, color: 0xa8d8ff }], textureSpace: 'local' }),
    );
    // The sun and clouds.
    g.circle(width * 0.12, height * 0.14, 46 * unit).fill({ color: 0xfff6d8, alpha: 0.35 });
    g.circle(width * 0.12, height * 0.14, 26 * unit).fill(0xfffbea);
    for (let i = 0; i < 6; i += 1) {
      const x = ((i * 0.21 + timeS * 0.004) % 1.2) * width - 0.1 * width;
      const y = height * (0.12 + 0.08 * ((i * 7) % 3));
      for (let p = 0; p < 5; p += 1) g.circle(x + (p - 2) * 34 * unit, y - (p % 2) * 16 * unit, (26 + (p % 3) * 10) * unit).fill({ color: 0xffffff, alpha: 0.85 });
    }
    // Hills in two hazy layers, then the ground.
    const hills = (base: number, amp: number, freq: number, color: number) => {
      const pts: number[] = [0, ground];
      for (let x = 0; x <= width; x += 20) pts.push(x, base - amp * (0.5 + 0.5 * Math.sin(x * freq + 1.3) * Math.cos(x * freq * 0.37)));
      pts.push(width, ground);
      g.poly(pts).fill(color);
    };
    hills(ground - 40 * unit, 110 * unit, 0.004, 0x8fb8d8);
    hills(ground, 60 * unit, 0.007, 0x6e9e6a);
    g.rect(0, ground, width, height - ground).fill(0x6b4b2e);
    g.rect(0, ground, width, 14 * unit).fill(0x5c9e3c);
    g.rect(0, ground, width, 4 * unit).fill(0x78c04e);
    // A road along the campus.
    g.rect(0, ground + 14 * unit, width, 10 * unit).fill(0x55585e);

    const L = campusLayout(width, height);
    const outline = { width: Math.max(1.5, 2 * unit), color: OUTLINE_COLOR };
    const glow = (place: CampusPlace, r: ScreenRect) => {
      if (this.hovered === place) g.rect(r.x - 6, r.y - 6, r.w + 12, r.h + 12).fill({ color: 0xffffff, alpha: 0.18 });
    };

    // The assembly hangar: tall, with big doors and a flag stripe.
    let r = L.builder;
    glow('builder', r);
    g.rect(r.x, r.y, r.w, r.h).fill(0xd4d8de).stroke(outline);
    g.rect(r.x + r.w * 0.2, r.y + r.h * 0.18, r.w * 0.6, r.h * 0.82).fill(0x8b9099).stroke(outline);
    for (let i = 1; i < 12; i += 1) g.rect(r.x + r.w * 0.2, r.y + r.h * 0.18 + (r.h * 0.82 * i) / 12, r.w * 0.6, 1.5).fill(0x6b7079);
    g.rect(r.x, r.y, r.w, r.h * 0.06).fill(0x2f6fb4);
    g.rect(r.x + r.w * 0.05, r.y + r.h * 0.08, r.w * 0.1, r.h * 0.05).fill(0xd94a3a);

    // The research lab: a low block with a dome.
    r = L.research;
    glow('research', r);
    g.rect(r.x, r.y + r.h * 0.4, r.w, r.h * 0.6).fill(0xe6e8ec).stroke(outline);
    g.ellipse(r.x + r.w * 0.5, r.y + r.h * 0.4, r.w * 0.32, r.h * 0.4).fill(0xb9c4d2).stroke(outline);
    g.rect(r.x, r.y + r.h * 0.4, r.w, r.h * 0.6).fill({ color: 0xe6e8ec, alpha: 0 });
    for (let i = 0; i < 4; i += 1) g.rect(r.x + r.w * (0.1 + i * 0.22), r.y + r.h * 0.62, r.w * 0.12, r.h * 0.16).fill(0x5a8cc0);

    // Mission control: offices with a mast.
    r = L.mission;
    glow('mission', r);
    g.rect(r.x, r.y + r.h * 0.25, r.w, r.h * 0.75).fill(0xc9ccd2).stroke(outline);
    for (let row = 0; row < 3; row += 1) for (let i = 0; i < 4; i += 1) g.rect(r.x + r.w * (0.08 + i * 0.23), r.y + r.h * (0.35 + row * 0.2), r.w * 0.14, r.h * 0.1).fill(0x5a8cc0);
    g.rect(r.x + r.w * 0.78, r.y, r.w * 0.04, r.h * 0.25).fill(0x5d626b);
    g.circle(r.x + r.w * 0.8, r.y, r.w * 0.05).fill(0xd94a3a);

    // The launchpad: the slab, a lattice tower, and the starter rocket standing on it, lit.
    r = L.launchpad;
    glow('launchpad', r);
    g.rect(r.x - r.w * 0.2, ground - 10 * unit, r.w * 1.4, 10 * unit).fill(0x8f949c).stroke(outline);
    const towerX = r.x + r.w * 0.78;
    g.rect(towerX, r.y, r.w * 0.06, r.h).fill(0x6c727c);
    g.rect(towerX + r.w * 0.14, r.y, r.w * 0.06, r.h).fill(0x6c727c);
    for (let y = r.y; y < ground; y += 18 * unit) g.moveTo(towerX, y).lineTo(towerX + r.w * 0.2, y + 18 * unit).stroke({ width: 1.5, color: 0x6c727c });
    g.circle(towerX + r.w * 0.1, r.y - 4, 4 * unit).fill(0xf2c14e);

    // The tracking station: a big dish on a pedestal.
    r = L.tracking;
    glow('tracking', r);
    g.rect(r.x + r.w * 0.4, r.y + r.h * 0.45, r.w * 0.2, r.h * 0.55).fill(0xb7bbc2).stroke(outline);
    g.poly([r.x, r.y + r.h * 0.05, r.x + r.w, r.y + r.h * 0.05, r.x + r.w * 0.75, r.y + r.h * 0.5, r.x + r.w * 0.25, r.y + r.h * 0.5]).fill(0xeef0f3).stroke(outline);
    g.moveTo(r.x + r.w * 0.5, r.y + r.h * 0.45).lineTo(r.x + r.w * 0.5, r.y - r.h * 0.05).stroke({ width: 2, color: 0x5d626b });

    // The records hall: a small building with a flag.
    r = L.records;
    glow('records', r);
    g.rect(r.x, r.y + r.h * 0.35, r.w, r.h * 0.65).fill(0xd9cfa8).stroke(outline);
    g.poly([r.x - 4, r.y + r.h * 0.35, r.x + r.w / 2, r.y + r.h * 0.12, r.x + r.w + 4, r.y + r.h * 0.35]).fill(0xb8433a).stroke(outline);
    g.rect(r.x + r.w * 0.85, r.y - r.h * 0.2, 2, r.h * 0.4).fill(0x5d626b);
    g.poly([r.x + r.w * 0.85 + 2, r.y - r.h * 0.2, r.x + r.w * 0.85 + 26 * unit, r.y - r.h * 0.13, r.x + r.w * 0.85 + 2, r.y - r.h * 0.06]).fill(0xd9743a);

    // The rocket on the pad, lit from the sun at the upper left.
    const pad = L.launchpad;
    const zoom = (pad.h * 0.92) / Math.max(1, this.assembly.heightM - this.assembly.lowestM);
    this.rocketHolder.visible = true;
    this.rocketHolder.rotation = 0;
    this.rocketHolder.scale.set(zoom, -zoom);
    this.rocketHolder.position.set(pad.x + pad.w * 0.35, ground - 10 * unit + this.assembly.lowestM * zoom);
    this.plume.clear();
    this.lighting.setLight(this.rocket, lightInDrawing(Math.PI * 0.75, Math.PI / 2), 1);
  }
}
