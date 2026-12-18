import { Container, Graphics } from 'pixi.js';
import type { SimContext } from '../../sim/world/context';
import { getBody } from '../../sim/bodies/system';
import { terrainHeightM } from '../../sim/bodies/terrain';
import { hexToNumber } from '../palette';
import { drawAtmosphereBands, drawNight, drawPlanet, facetCount, type PlanetFrame, type PlanetLook } from '../planetShape';
import { drawGasGiant } from '../gasGiant';
import { atmosphereRings } from '../skyColour';
import { biomeArcsOf } from '../biomeSurface';
import type { SkyMotion } from '../flightView/aberration';

/**
 * One scene of the main menu's background (2026-12-18). Its still drawing (worlds, glows) is made in `layout` once per screen
 * size, in `art`; its ships are made once and only moved in `frame`. The backdrop fades scenes in and out and drifts the camera.
 */
export abstract class MenuScene {
  readonly container = new Container();
  /** The still drawing, remade by `layout`. */
  protected readonly art = new Container();
  /** Things in front of the art that live as long as the scene (ships). */
  protected readonly front = new Container();
  /** Above 1% of c the stars behind are seen aberrated: the backdrop shows its moving sky while this scene is up. */
  readonly motion: SkyMotion | null = null;
  private laidOut = '';

  constructor(
    readonly title: string,
    readonly era: string,
  ) {
    this.container.addChild(this.art, this.front);
  }

  /** Remakes the still drawing if the screen changed size since it was last made. */
  ensureLayout(width: number, height: number): void {
    const key = `${Math.round(width)}x${Math.round(height)}`;
    if (key === this.laidOut) return;
    this.laidOut = key;
    for (const child of this.art.removeChildren()) child.destroy({ children: true });
    this.layout(width, height);
  }

  /** Whether the still drawing is ready for this size. */
  isLaidOut(width: number, height: number): boolean {
    return this.laidOut === `${Math.round(width)}x${Math.round(height)}`;
  }

  protected abstract layout(width: number, height: number): void;

  /** Moves what moves. `sceneS`: seconds since this scene began to show; `timeS`: the clock, for flames. */
  abstract frame(sceneS: number, timeS: number, width: number, height: number): void;
}

/** A world's look as flight and the map draw it, from the data files. */
export function worldLook(sim: SimContext, id: string): PlanetLook & { readonly sky: number; readonly skyHigh: number } {
  const appearance = sim.catalog.bodies[id]!.appearance;
  const body = getBody(sim.bodies, id);
  return {
    planetId: id,
    groundColor: hexToNumber(appearance.groundColor),
    soilColor: hexToNumber(appearance.soilColor),
    surface: appearance.surface,
    ...(appearance.seaColor ? { seaColor: hexToNumber(appearance.seaColor) } : {}),
    ...(appearance.clouds ? { cloudColor: hexToNumber(appearance.clouds) } : {}),
    padLongitudeRad: body.launchSite?.longitudeRad ?? null,
    biomes: biomeArcsOf(sim.catalog.career.science.bodies[id]?.regions),
    ...(body.gasGiant ? { gasGiant: true, floorDepthM: body.gasGiant.floorDepthM, hazeColor: hexToNumber(appearance.skyLowColor ?? appearance.groundColor) } : {}),
    sky: hexToNumber(appearance.skyLowColor ?? appearance.groundColor),
    skyHigh: hexToNumber(appearance.skyHighColor ?? appearance.skyLowColor ?? appearance.groundColor),
  };
}

export interface WorldPlacement {
  readonly cx: number;
  readonly cy: number;
  readonly radiusPx: number;
  /** Direction of its star, y up (rad): its night side faces away. Null: no night side. */
  readonly sunRad: number | null;
  /** How far it has turned (rad), to show another face. */
  readonly turnRad?: number;
  /** Leave out the air glow (a world seen against its own bright star looks better without). */
  readonly noAir?: boolean;
}

/** Draws a whole world into `g` as the map does: its air, its ground or cloud bands (no rings), and its night side. */
export function drawWorld(g: Graphics, sim: SimContext, id: string, at: WorldPlacement): void {
  const body = getBody(sim.bodies, id);
  const look = worldLook(sim, id);
  const k = at.radiusPx / body.radiusM;
  const frame: PlanetFrame = {
    cx: at.cx,
    cy: at.cy,
    k,
    flip: true,
    rotationRad: at.turnRad ?? 0,
    radiusM: body.radiusM,
    n: facetCount(body.radiusM, k, 4096),
    ...(body.terrain ? { heightAt: (lon: number) => terrainHeightM(body, lon) } : {}),
  };
  if (body.atmosphere && !at.noAir) {
    drawAtmosphereBands(g, frame, atmosphereRings(body.atmosphere.topAltitudeM, body.atmosphere.scaleHeightM, look.sky, look.skyHigh));
  }
  if (body.gasGiant) drawGasGiant(g, g, frame, look, k, null);
  else drawPlanet(g, frame, look, k, null);
  if (at.sunRad !== null) drawNight(g, frame, at.sunRad);
}

/** Smoothstep. */
export const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Whether the player asked for less motion: the camera then holds still. */
export const reducedMotion = (): boolean => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
