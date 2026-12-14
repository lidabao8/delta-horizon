/**
 * Milestone N: what the map draws past the star systems. Behind everything, the Neighborhood's faint background stars and the
 * galactic disk; over the orbit lines, the stars one can fly to (blackbody-coloured dots, named, with their distance) and
 * the straight paths between them. Everything is drawn in screen pixels from float64 metres, as in the rest of the map.
 */
import { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';
import { blackbodyHue } from '../blackbody';
import { LIGHT_YEAR_M } from '../../sim/math/units';
import type { MapScale } from './mapScale';
import { galacticDisk, neighborhoodBackdrop, starDotColor, type BackdropStar, type DiskDot } from './starfield';

/** A star one can fly to, as the map knows it. */
export interface MapStar {
  readonly id: string;
  readonly name: string;
  /** Relative to Halcyon, as every map position. */
  readonly position: Vec2;
  readonly temperatureK: number;
  /** Its sphere: the edge of its system, drawn as a faint ring. */
  readonly soiRadiusM: number;
  readonly target?: boolean;
}

/** A straight stretch of the path between the stars, from a sphere's edge to the next (or on with no end). */
export interface MapStraightPath {
  readonly from: Vec2;
  readonly to: Vec2;
  readonly style: 'current' | 'later' | 'planned';
  /** The label of the entry marker at `to`, or null when the path runs on with no end. */
  readonly endLabel: string | null;
}

export interface StellarDraw {
  readonly scale: MapScale;
  readonly zoom: number;
  readonly size: { readonly width: number; readonly height: number };
  readonly toScreen: (point: Vec2) => Vec2;
  readonly stars: readonly MapStar[];
  /** The star distances are measured from (the one whose system the view is in, or the nearest): null for none. */
  readonly fromStar: MapStar | null;
  /** Milestone R: the flown vessel's distance to one star, home and as seen from the ship (above 1% of c); null otherwise. */
  readonly seenStar?: { readonly starId: string; readonly homeM: number; readonly seenM: number } | null;
  /** Where "You are here" is (the flown vessel, or the view's focus). */
  readonly here: Vec2;
  readonly label: (text: string, x: number, y: number, anchorX: number, key?: string) => void;
}

const STYLE_COLORS = { current: 0x4fd2f6, later: 0xff9a2e, planned: 0xffd24a } as const;
const TARGET_COLOR = 0xe58cff;
const HERE_COLOR = 0x9be36a;

/** A distance between stars in light-years, as the HUD's `formatDistance` writes it past 0.01 ly. */
export function lightYears(meters: number): string {
  const ly = meters / LIGHT_YEAR_M;
  const decimals = ly < 10 ? 2 : ly < 1000 ? 1 : 0;
  return `${ly.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })} ly`;
}

export class StellarLayer {
  /** Behind the orbit lines. */
  readonly backdrop = new Graphics();
  /** Over the orbit lines: star dots and straight paths. */
  readonly overlay = new Graphics();
  private backdropStars: BackdropStar[] | null = null;
  private disk: DiskDot[] | null = null;
  /** Where "You are here" was drawn this frame (galactic scale only), for clicking it. */
  private hereAt: Vec2 | null = null;

  /** Whether a screen point is on "You are here" (the galactic scale's way back to the Neighborhood). */
  hitsHere(x: number, y: number): boolean {
    return this.hereAt !== null && Math.hypot(this.hereAt.x - x, this.hereAt.y - y) <= 18;
  }

  update(draw: StellarDraw): void {
    this.backdrop.clear();
    this.overlay.clear();
    this.hereAt = null;
    if (draw.scale === 'neighborhood') this.drawBackdropStars(draw);
    if (draw.scale === 'galactic') this.drawDisk(draw);
    if (draw.scale !== 'system') this.drawStars(draw);
  }

  /** The straight paths (drawn at every scale, also while leaving a system). */
  drawPaths(paths: readonly MapStraightPath[], draw: Pick<StellarDraw, 'toScreen' | 'size'>, clip: (a: Vec2, b: Vec2) => [Vec2, Vec2] | null): void {
    for (const path of paths) {
      const segment = clip(draw.toScreen(path.from), draw.toScreen(path.to));
      if (!segment) continue;
      const [a, b] = segment;
      if (path.style === 'planned') {
        // Dashed, as the planned conics are.
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / Math.max(1e-9, length);
        const uy = (b.y - a.y) / Math.max(1e-9, length);
        for (let s = 0; s < length; s += 14) {
          const e = Math.min(length, s + 8);
          this.overlay.moveTo(a.x + ux * s, a.y + uy * s).lineTo(a.x + ux * e, a.y + uy * e);
        }
      } else {
        this.overlay.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      this.overlay.stroke({ width: 2, color: STYLE_COLORS[path.style], alpha: path.style === 'later' ? 0.8 : 1 });
    }
  }

  private drawBackdropStars(draw: StellarDraw): void {
    this.backdropStars ??= neighborhoodBackdrop(draw.stars.map((star) => star.position));
    const g = this.backdrop;
    for (const star of this.backdropStars) {
      const at = draw.toScreen(star.position);
      if (at.x < -4 || at.y < -4 || at.x > draw.size.width + 4 || at.y > draw.size.height + 4) continue;
      g.circle(at.x, at.y, 0.8 + 1.2 * star.brightness).fill({ color: starDotColor(blackbodyHue(star.temperatureK)), alpha: 0.25 + 0.45 * star.brightness });
    }
  }

  private drawDisk(draw: StellarDraw): void {
    this.disk ??= galacticDisk();
    const g = this.backdrop;
    // A dot's size grows a little as the disk fills more of the screen.
    const r = Math.max(0.7, Math.min(2.2, draw.zoom * 1.5e17));
    for (const dot of this.disk) {
      const at = draw.toScreen(dot.position);
      if (at.x < -4 || at.y < -4 || at.x > draw.size.width + 4 || at.y > draw.size.height + 4) continue;
      g.circle(at.x, at.y, r).fill({ color: dot.color, alpha: dot.brightness * 0.55 });
    }
    // "You are here": a ring and a label, which brings the view back to the Neighborhood when clicked.
    const here = draw.toScreen(draw.here);
    this.overlay.circle(here.x, here.y, 7).stroke({ width: 2, color: HERE_COLOR });
    this.overlay.circle(here.x, here.y, 2).fill(HERE_COLOR);
    draw.label('You are here', here.x + 11, here.y - 8, 0, 'stellar:here');
    this.hereAt = here;
  }

  private drawStars(draw: StellarDraw): void {
    if (draw.scale === 'galactic') return;
    const g = this.overlay;
    for (const star of draw.stars) {
      const at = draw.toScreen(star.position);
      if (at.x < -40 || at.y < -40 || at.x > draw.size.width + 40 || at.y > draw.size.height + 40) continue;
      const color = starDotColor(blackbodyHue(star.temperatureK));
      const ringPx = star.soiRadiusM * draw.zoom;
      if (ringPx >= 12 && ringPx < 4 * Math.max(draw.size.width, draw.size.height)) g.circle(at.x, at.y, ringPx).stroke({ width: 1, color, alpha: 0.3 });
      g.circle(at.x, at.y, 9).fill({ color, alpha: 0.12 });
      g.circle(at.x, at.y, 4.5).fill(color);
      if (star.target) g.circle(at.x, at.y, 12).stroke({ width: 2, color: TARGET_COLOR });
      const from = draw.fromStar;
      const distance = from && from.id !== star.id ? `  ${lightYears(Math.hypot(star.position.x - from.position.x, star.position.y - from.position.y))}` : '';
      const seen = draw.seenStar && draw.seenStar.starId === star.id ? draw.seenStar : null;
      // Milestone R: both distances from the ship to the star of its trip (the map itself stays in home measure).
      const text = seen ? `${star.name}  ${lightYears(seen.homeM)} · ${lightYears(seen.seenM)} seen from the ship` : `${star.name}${distance}`;
      draw.label(text, at.x, at.y + 12, 0.5, `body:${star.id}`);
    }
  }
}
