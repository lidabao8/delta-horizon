import { Container } from 'pixi.js';
import type { Blueprint } from '../sim/data/blueprintSchema';
import type { SimContext } from '../sim/world/context';
import { StarLayer } from './flightView/stars';
import { SCENE_FADE_S, SCENE_HOLD_S, cycleAt } from './menuScenes/cycle';
import { reducedMotion, type MenuScene } from './menuScenes/sceneKit';
import { DownToLumen, LeavingCradle } from './menuScenes/homeScenes';
import { RingsOfTitanus, SkimmingTempest } from './menuScenes/giantScenes';
import { ArrivingAtGloam, BetweenTheStars, LanternPulsar, TheMaw, TheTwins } from './menuScenes/starScenes';

/** What the menu shows of the scene in view: its name and the stage of the game it is from. */
export interface SceneCaption {
  readonly title: string;
  readonly era: string;
  readonly index: number;
  readonly count: number;
}

/**
 * The backdrop behind the main menu. Milestone LF drew one rocket over Cradle; since 2026-12-18 (the user: "aesthetic looking
 * ships and environments from all stages of the game which cycle and fade between each other") it is nine scenes, from the
 * starter rocket leaving Cradle to the Maw, each drawn with flight's own ships and the map's own worlds. One holds, then
 * cross-fades into the next, while the camera drifts slowly. Each scene's still drawing is made once per screen size; a frame
 * only moves ships, redraws their flames and sets alphas, so the menu stays light.
 */
export class SceneBackdrop {
  readonly container = new Container();
  private readonly stars = new StarLayer();
  /** The sky seen from a ship above 1% of c (aberrated, Doppler shifted), shown only with the scene that moves that fast. */
  private readonly fastStars = new StarLayer();
  private readonly scenes: readonly MenuScene[];
  private startS: number | null = null;
  private captioned = -1;
  /** Called when the scene in view changes (at the middle of each fade), and whenever the menu is shown. */
  onScene: ((caption: SceneCaption) => void) | null = null;

  constructor(sim: SimContext, rocket: Blueprint) {
    this.scenes = [
      new LeavingCradle(sim, rocket),
      new DownToLumen(sim),
      new SkimmingTempest(sim),
      new RingsOfTitanus(sim),
      new BetweenTheStars(sim),
      new ArrivingAtGloam(sim),
      new TheTwins(sim),
      new LanternPulsar(sim),
      new TheMaw(sim),
    ];
    for (const scene of this.scenes) scene.container.visible = false;
    const motion = this.scenes.find((scene) => scene.motion)?.motion ?? null;
    this.fastStars.setMotion(motion);
    this.fastStars.container.visible = false;
    this.container.addChild(this.stars.container, this.fastStars.container, ...this.scenes.map((scene) => scene.container));
    this.container.visible = false;
  }

  show(mode: 'menu' | null): void {
    const showing = mode !== null;
    if (showing && !this.container.visible) this.captioned = -1;
    this.container.visible = showing;
  }

  update(width: number, height: number, timeS: number): void {
    if (!this.container.visible) return;
    if (this.startS === null) this.startS = timeS;
    const count = this.scenes.length;
    const still = reducedMotion();
    // With less motion asked for, each scene holds three times as long and the camera stays put.
    const hold = still ? SCENE_HOLD_S * 3 : SCENE_HOLD_S;
    const point = cycleAt(timeS - this.startS, count, hold, SCENE_FADE_S);
    const current = this.scenes[point.current]!;
    const next = this.scenes[point.next]!;
    const slot = hold + SCENE_FADE_S;

    for (const [index, scene] of this.scenes.entries()) {
      const shown = index === point.current || (point.mix > 0 && index === point.next);
      scene.container.visible = shown;
    }
    current.ensureLayout(width, height);
    // The next scene's still drawing is made while the current one holds, not in the first frame of the fade.
    if (point.sceneS > slot * 0.5) next.ensureLayout(width, height);

    this.place(current, point.current, point.sceneS, 1 - point.mix, width, height, timeS, slot, still);
    if (point.mix > 0) this.place(next, point.next, point.sceneS - hold - SCENE_FADE_S, point.mix, width, height, timeS, slot, still);

    // The sky: at rest, or (with the fast scene) aberrated, faded across with it.
    const fast = (current.motion ? 1 - point.mix : 0) + (point.mix > 0 && next.motion ? point.mix : 0);
    this.stars.container.alpha = 1 - fast;
    this.stars.container.visible = fast < 1;
    this.fastStars.container.visible = fast > 0;
    this.fastStars.container.alpha = fast;
    const turn = still ? 0 : timeS * 0.003;
    if (fast < 1) this.stars.update(width, height, turn);
    if (fast > 0) this.fastStars.update(width, height, turn);

    const inView = point.mix < 0.5 ? point.current : point.next;
    if (inView !== this.captioned) {
      this.captioned = inView;
      const scene = this.scenes[inView]!;
      this.onScene?.({ title: scene.title, era: scene.era, index: inView, count });
    }
  }

  /** Sets one scene's fade and the camera's slow drift, then moves its ships. */
  private place(scene: MenuScene, index: number, sceneS: number, alpha: number, width: number, height: number, timeS: number, slot: number, still: boolean): void {
    scene.container.alpha = alpha;
    const s = Math.max(0, sceneS);
    const t = still ? 0 : Math.min(1.2, s / slot);
    // Each scene drifts its own way: alternate scenes push in and pull back, and pan left or right.
    const zoom = index % 2 === 0 ? 1 + 0.045 * t : 1.045 - 0.045 * t;
    const pan = (index % 3 === 0 ? -1 : 1) * width * 0.012 * t;
    scene.container.pivot.set(width / 2, height / 2);
    scene.container.position.set(width / 2 + pan, height / 2);
    scene.container.scale.set(zoom);
    scene.frame(still ? 0 : s, timeS, width, height);
  }
}
