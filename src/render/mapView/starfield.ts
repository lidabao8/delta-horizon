/**
 * Milestone N: the map's backdrop past the star systems, made from fixed seeds so it never changes between visits: the
 * Neighborhood's faint background stars (decoration only, not places to fly to) and the dots of the galactic disk.
 * Positions are metres relative to Halcyon, like everything else on the map.
 */
import type { Vec2 } from '../../sim/math/vec2';
import { LIGHT_YEAR_M } from '../../sim/math/units';

export interface BackdropStar {
  readonly position: Vec2;
  readonly temperatureK: number;
  /** 0 to 1: how bright its dot is drawn. */
  readonly brightness: number;
}

export interface DiskDot {
  readonly position: Vec2;
  /** 0 to 1: how bright its dot is drawn. */
  readonly brightness: number;
  readonly color: number;
}

/** The galaxy's centre, as seen from Halcyon (m): about 2,700 light-years away, a tenth of the real distance. */
export const GALACTIC_CENTRE_M: Vec2 = { x: -2_400 * LIGHT_YEAR_M, y: -1_250 * LIGHT_YEAR_M };
/** The disk's radius (m): about 5,000 light-years. */
export const GALACTIC_RADIUS_M = 5_000 * LIGHT_YEAR_M;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A few hundred faint stars around Halcyon, out to `reachM`, none within a light-year of Halcyon or `avoid`. */
export function neighborhoodBackdrop(avoid: readonly Vec2[], count = 320, reachM = 40 * LIGHT_YEAR_M, seed = 0x4e1b): BackdropStar[] {
  const random = mulberry32(seed);
  const stars: BackdropStar[] = [];
  const keepOut = [{ x: 0, y: 0 }, ...avoid];
  while (stars.length < count) {
    const position = { x: (random() * 2 - 1) * reachM, y: (random() * 2 - 1) * reachM };
    const temperatureK = 2_800 + random() ** 2 * 9_000;
    const brightness = 0.25 + 0.75 * random() ** 3;
    if (keepOut.some((star) => Math.hypot(star.x - position.x, star.y - position.y) < LIGHT_YEAR_M)) continue;
    stars.push({ position, temperatureK, brightness });
  }
  return stars;
}

/** The galactic disk: a bright bar-shaped core and two spiral arms, as dots. */
export function galacticDisk(count = 2_600, seed = 0x6a1a): DiskDot[] {
  const random = mulberry32(seed);
  const dots: DiskDot[] = [];
  const normal = (): number => (random() + random() + random() - 1.5) / 0.5;
  for (let i = 0; i < count; i += 1) {
    const roll = random();
    let x: number;
    let y: number;
    let color: number;
    if (roll < 0.22) {
      // The core: an old, yellow bulge.
      const r = Math.abs(normal()) * 0.12 * GALACTIC_RADIUS_M;
      const a = random() * 2 * Math.PI;
      x = r * Math.cos(a) * 1.4;
      y = r * Math.sin(a);
      color = 0xffe2a8;
    } else {
      // An arm: a logarithmic spiral, spread more toward the rim.
      const arm = roll < 0.61 ? 0 : Math.PI;
      const along = 0.15 + 0.85 * random() ** 0.8;
      const angle = arm + Math.log(along / 0.15) / 0.32;
      const spread = (0.04 + 0.08 * along) * GALACTIC_RADIUS_M;
      const r = along * GALACTIC_RADIUS_M;
      x = r * Math.cos(angle) + normal() * spread;
      y = r * Math.sin(angle) + normal() * spread;
      color = random() < 0.3 ? 0xc6d8ff : 0xf1ecff;
    }
    dots.push({ position: { x: GALACTIC_CENTRE_M.x + x, y: GALACTIC_CENTRE_M.y + y }, brightness: 0.25 + 0.6 * random(), color });
  }
  return dots;
}

/** A star's dot colour on the map: its blackbody hue, lightened toward white as a bright star looks to the eye. */
export function starDotColor(hue: readonly [number, number, number]): number {
  const mix = (v: number): number => Math.round(v + (255 - v) * 0.35);
  return (mix(hue[0]) << 16) | (mix(hue[1]) << 8) | mix(hue[2]);
}
