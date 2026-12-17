import { Container, Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { PALETTE } from '../palette';

/** Milestone LF: longer, with a smoke column that rises and lingers. */
const DURATION_S = 9;
/** Milestone A (A10): how long a trap's blast is drawn: a white flash, then a fading shell out to its reach. */
const BLAST_DURATION_S = 4;
/** How many scorch marks stay on the ground (the oldest go first). */
const MAX_SCORCH = 40;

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
  /** Scorch marks on the ground (Milestone LF, B2.7): body-fixed, kept for the session, drawing only. */
  private readonly scorchMarks: { readonly longitudeRad: number; readonly sizeM: number }[] = [];
  private readonly scorchLayer = new Graphics();
  /** Milestone A (A10): trap blasts, each where it happened relative to the body's center, out to its reach. */
  private blasts: { readonly at: Vec2; readonly startTimeS: number; readonly radiusM: number; readonly graphic: Graphics }[] = [];

  constructor() {
    this.container.addChild(this.scorchLayer);
  }

  /** Leaves a scorch mark on the ground at a body-fixed longitude (a crash, or an engine fired close to the ground). */
  scorch(longitudeRad: number, sizeM: number, bodyRadiusM = 6.4e5): void {
    const near = this.scorchMarks.find((mark) => Math.abs(mark.longitudeRad - longitudeRad) * bodyRadiusM < Math.max(sizeM, mark.sizeM) * 0.6);
    if (near) return;
    this.scorchMarks.push({ longitudeRad, sizeM });
    if (this.scorchMarks.length > MAX_SCORCH) this.scorchMarks.shift();
  }

  add(longitudeRad: number, startTimeS: number, sizeM: number, at?: Vec2): void {
    const graphic = new Graphics();
    this.container.addChild(graphic);
    this.explosions.push({ longitudeRad, startTimeS, sizeM, graphic, ...(at ? { at } : {}) });
    if (!at) this.scorch(longitudeRad, sizeM * 3);
  }

  /** Milestone A (A10): a trap letting its antimatter go at `at` (relative to the body's center), reaching `radiusM`. */
  blast(at: Vec2, startTimeS: number, radiusM: number): void {
    const graphic = new Graphics();
    this.container.addChild(graphic);
    this.blasts.push({ at, startTimeS, radiusM, graphic });
  }

  clear(): void {
    for (const explosion of this.explosions) explosion.graphic.destroy();
    this.explosions = [];
    for (const blast of this.blasts) blast.graphic.destroy();
    this.blasts = [];
    this.scorchMarks.length = 0;
    this.lit.length = 0;
  }

  /**
   * Where each explosion was drawn this frame (world metres relative to the camera's focus, a little above the ground for a crash),
   * how long ago it went off and its size: for the light it throws (2026-12-12).
   */
  readonly lit: { x: number; y: number; ageS: number; sizeM: number }[] = [];
  readonly durationS = DURATION_S;

  /** With reduced flashing the fireball is dimmer and has no bright core. */
  reducedFlashing = false;

  /** `surfacePoint` gives the position, relative to the camera focus, of the ground at a body-fixed longitude. */
  update(timeS: number, surfacePoint: (longitudeRad: number) => { position: Vec2; upRad: number }, centre?: Vec2): void {
    const marks = this.scorchLayer.clear();
    this.lit.length = 0;
    for (const mark of this.scorchMarks) {
      const { position, upRad } = surfacePoint(mark.longitudeRad);
      const ax = -Math.sin(upRad);
      const ay = Math.cos(upRad);
      const ux = Math.cos(upRad);
      const uy = Math.sin(upRad);
      const w = mark.sizeM;
      // A dark smear on the ground's top layer, darkest in the middle.
      marks.poly([position.x - ax * w, position.y - ay * w, position.x + ax * w, position.y + ay * w, position.x + ax * w * 0.7 - ux * 0.6, position.y + ay * w * 0.7 - uy * 0.6, position.x - ax * w * 0.7 - ux * 0.6, position.y - ay * w * 0.7 - uy * 0.6]).fill({ color: 0x1a1512, alpha: 0.45 });
      marks.poly([position.x - ax * w * 0.5, position.y - ay * w * 0.5, position.x + ax * w * 0.5, position.y + ay * w * 0.5, position.x + ax * w * 0.4 - ux * 0.4, position.y + ay * w * 0.4 - uy * 0.4, position.x - ax * w * 0.4 - ux * 0.4, position.y - ay * w * 0.4 - uy * 0.4]).fill({ color: 0x0d0b0a, alpha: 0.55 });
    }
    this.blasts = this.blasts.filter((blast) => {
      const age = timeS - blast.startTimeS;
      if (age > BLAST_DURATION_S) {
        blast.graphic.destroy();
        return false;
      }
      const g = blast.graphic.clear();
      if (age < 0 || !centre) return true;
      const x = centre.x + blast.at.x;
      const y = centre.y + blast.at.y;
      g.position.set(x, y);
      const progress = age / BLAST_DURATION_S;
      // The shell reaches its full size in the first second, then thins and fades.
      const reach = blast.radiusM * Math.min(1, 1 - Math.exp(-6 * age));
      const fade = 1 - progress;
      const flash = Math.max(0, 1 - age / 0.6);
      g.circle(0, 0, reach).fill({ color: 0xbfe6ff, alpha: (this.reducedFlashing ? 0.08 : 0.18) * fade });
      g.circle(0, 0, reach).stroke({ color: 0xe8f6ff, alpha: 0.7 * fade, width: Math.max(1, blast.radiusM * 0.02) });
      if (flash > 0 && !this.reducedFlashing) {
        g.circle(0, 0, blast.radiusM * 0.35).fill({ color: 0xffffff, alpha: 0.9 * flash });
        g.circle(0, 0, blast.radiusM * 0.12).fill({ color: 0xffffff, alpha: flash });
      }
      this.lit.push({ x, y, ageS: age * (DURATION_S / BLAST_DURATION_S), sizeM: blast.radiusM * 0.5 });
      return true;
    });
    this.explosions = this.explosions.filter((explosion) => {
      const age = timeS - explosion.startTimeS;
      if (age > DURATION_S) {
        explosion.graphic.destroy();
        return false;
      }
      // A frame drawn a moment before the impact (frames are interpolated between steps): not yet, but keep it.
      if (age < 0) {
        explosion.graphic.clear();
        return true;
      }
      // A collision in flight sits where it happened; a crash sits on the ground and turns with it.
      const { position, upRad } =
        explosion.at && centre
          ? { position: { x: centre.x + explosion.at.x, y: centre.y + explosion.at.y }, upRad: Math.atan2(explosion.at.y, explosion.at.x) }
          : surfacePoint(explosion.longitudeRad);
      const g = explosion.graphic;
      g.clear();
      // The fireball's light comes from its middle, about its own size above the ground.
      this.lit.push({ x: position.x + Math.cos(upRad) * explosion.sizeM * 0.8, y: position.y + Math.sin(upRad) * explosion.sizeM * 0.8, ageS: age, sizeM: explosion.sizeM });
      g.position.set(position.x, position.y);
      g.rotation = upRad - Math.PI / 2;

      const progress = age / DURATION_S;
      const fade = 1 - progress;
      // The fireball burns for the first quarter, then the smoke column carries on rising and spreading.
      const fire = Math.max(0, 1 - progress * 6);
      // After the fireball the wreck burns: low flickering flames that die down over the rest of the time.
      const burning = progress < 0.85 ? Math.min(1, progress * 8) * (1 - progress / 0.85) : 0;
      const size = explosion.sizeM;
      const radiusM = size * (0.6 + 1.6 * (1 - Math.exp(-10 * progress)));
      // Smoke: a column of dark puffs rising and widening, fading at the end.
      // Many soft, overlapping, see-through puffs of varied grey, so the column reads as smoke rather than discs.
      for (let i = 0; i < 18; i += 1) {
        const k = i / 17;
        const rise = size * (0.4 + k * 6) * Math.min(1, progress * 2.2) + size * 2.5 * progress * k;
        const r = size * (0.6 + 1.4 * k) * (0.6 + progress) * (0.8 + 0.4 * ((i * 37) % 7) / 7);
        const sway = Math.sin(i * 1.7 + progress * 2) * size * (0.3 + 0.6 * k);
        const grey = [0x2a2a2e, 0x3b3b40, 0x4a4a50, 0x55555b][i % 4]!;
        g.circle(sway, rise, r).fill({ color: grey, alpha: 0.2 * fade * Math.min(1, progress * 6) * (1 - 0.4 * k) });
      }
      if (fire > 0) {
        // The fireball: lumpy orange puffs round a hot core.
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2 + 0.4;
          g.circle(Math.cos(a) * radiusM * 0.45, radiusM * 0.6 + Math.sin(a) * radiusM * 0.4, radiusM * 0.55).fill({ color: i % 2 ? PALETTE.plumeOuter : 0xff5a1e, alpha: (this.reducedFlashing ? 0.35 : 0.8) * fire });
        }
        if (!this.reducedFlashing) {
          g.circle(0, radiusM * 0.55, radiusM * 0.55).fill({ color: PALETTE.plumeCore, alpha: 0.95 * fire });
          g.circle(0, radiusM * 0.55, radiusM * 0.25).fill({ color: 0xffffff, alpha: 0.9 * fire * fire });
        }
      }
      if (burning > 0 && !explosion.at) {
        for (let i = 0; i < 7; i += 1) {
          const x = (i - 3) * size * 0.35;
          const flick = this.reducedFlashing ? 1 : 0.75 + 0.25 * Math.sin(age * (9 + i * 2.3) + i);
          const h = size * (0.5 + 0.35 * ((i * 53) % 7) / 7) * burning * flick;
          g.poly([x - size * 0.18, 0, x, h, x + size * 0.18, 0]).fill({ color: 0xff7a1e, alpha: 0.75 * burning });
          g.poly([x - size * 0.09, 0, x, h * 0.6, x + size * 0.09, 0]).fill({ color: 0xffd27a, alpha: 0.85 * burning });
        }
      }
      // Fragments and sparks thrown outwards on arcs; the fragments tumble as small dark plates and come to rest.
      for (let i = 0; i < 22; i += 1) {
        const angle = Math.PI * (0.08 + (0.84 * i) / 11);
        const speedM = size * (3 + 1.6 * ((i * 37) % 5));
        const t = Math.min(progress * 4, 1);
        const x = Math.cos(angle) * speedM * t;
        const y = Math.sin(angle) * speedM * t - 5 * size * t * t;
        if (y < 0) continue;
        if (i % 3 === 0) g.circle(x, y, size * 0.05).fill({ color: 0xffd27a, alpha: fade * fade });
        else {
          const spin = progress * 12 + i;
          const s2 = size * 0.12;
          g.poly([x + Math.cos(spin) * s2, y + Math.sin(spin) * s2, x - Math.sin(spin) * s2 * 0.5, y + Math.cos(spin) * s2 * 0.5, x - Math.cos(spin) * s2, y - Math.sin(spin) * s2]).fill({ color: PALETTE.engineBell, alpha: fade });
        }
      }
      return true;
    });
  }
}
