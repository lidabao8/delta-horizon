import { Texture } from 'pixi.js';

/**
 * Planet textures (Milestone LF): one picture per world, made once from fractal noise on a canvas, for the map, the flight
 * view from space and the menu. Continents and seas, mountains, craters with lit rims, dunes, lava cracks and clouds,
 * with a darkened limb, all cut to the planet's circle (nothing reaches past its edge). Drawing only.
 */
export interface PlanetLook {
  readonly id: string;
  readonly surface?: 'grass' | 'rock' | 'sand' | 'regolith' | 'scorched';
  readonly groundColor: number;
  readonly seaColor?: number;
  readonly cloudColor?: number;
}

const SIZE = 512;
const cache = new Map<string, Texture>();

type Rgb = [number, number, number];
const rgb = (c: number): Rgb => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** 2D value noise with smooth interpolation, 0–1. */
function makeNoise(seed: number) {
  const hash = (x: number, y: number): number => {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  const fbm = (x: number, y: number, octaves = 5): number => {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i += 1) {
      sum += amp * noise(x * f, y * f);
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  };
  return { noise, fbm, hash };
}

/** The texture for a world (made once, then cached). */
export function planetTexture(look: PlanetLook): Texture {
  const key = `${look.id}:${look.surface ?? ''}:${look.groundColor}:${look.seaColor ?? ''}:${look.cloudColor ?? ''}`;
  const known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(SIZE, SIZE);
  const seed = seedOf(look.id);
  const { fbm, hash } = makeNoise(seed);
  const ground = rgb(look.groundColor);
  const sea = look.seaColor !== undefined ? rgb(look.seaColor) : null;
  const cloud = look.cloudColor !== undefined ? rgb(look.cloudColor) : null;
  const kind = look.surface ?? 'rock';

  // Craters for airless worlds: centre, radius (in disc units), depth.
  const craters: { x: number; y: number; r: number; d: number }[] = [];
  if (kind === 'regolith' || kind === 'rock' || kind === 'scorched') {
    const count = kind === 'scorched' ? 40 : 140;
    for (let i = 0; i < count; i += 1) {
      const r = 0.012 + 0.12 * hash(i, 7) ** 3;
      craters.push({ x: hash(i, 1) * 2 - 1, y: hash(i, 2) * 2 - 1, r, d: 0.5 + 0.5 * hash(i, 3) });
    }
  }

  const half = SIZE / 2;
  for (let py = 0; py < SIZE; py += 1) {
    for (let px = 0; px < SIZE; px += 1) {
      const u = (px + 0.5 - half) / half;
      const v = (py + 0.5 - half) / half;
      const rr = u * u + v * v;
      const i = (py * SIZE + px) * 4;
      if (rr > 1) {
        image.data[i + 3] = 0;
        continue;
      }
      // Domain-warped coordinates, so features are not grid-like.
      const wx = u * 2.6 + 1.7 * (fbm(u * 1.3 + 11, v * 1.3 + 3, 3) - 0.5);
      const wy = v * 2.6 + 1.7 * (fbm(u * 1.3 + 5, v * 1.3 + 17, 3) - 0.5);
      const h = fbm(wx, wy, 6);
      const detail = fbm(wx * 4, wy * 4, 4);
      let c: Rgb;
      if (kind === 'grass' && sea) {
        const shore = 0.5;
        if (h < shore) {
          const depth = smooth(shore, 0.25, h);
          c = mix(scale(sea, 1.15), scale(sea, 0.55), depth);
        } else {
          const land = smooth(shore, 0.75, h);
          const dry = smooth(0.45, 0.7, fbm(wx * 0.7 + 30, wy * 0.7, 4));
          const green = mix(scale(ground, 0.85), scale(ground, 0.6), detail);
          const desert: Rgb = [196, 168, 118];
          c = mix(green, desert, dry * 0.75);
          c = mix(c, [120, 108, 96], smooth(0.68, 0.85, h)); // mountains
          c = mix(c, [235, 238, 242], smooth(0.83, 0.9, h)); // snow on the highest
          c = scale(c, 0.92 + 0.16 * land);
          // Ice at the poles (top and bottom of the picture).
          c = mix(c, [236, 240, 245], smooth(0.82, 0.9, Math.abs(v) + 0.08 * (detail - 0.5)));
        }
      } else if (kind === 'sand') {
        const streak = fbm(wx * 0.6, wy * 3.2, 5);
        c = mix(scale(ground, 0.75), scale(ground, 1.15), streak);
        c = mix(c, scale(ground, 0.55), smooth(0.55, 0.75, h) * 0.6);
        c = mix(c, [238, 232, 226], smooth(0.86, 0.93, Math.abs(v) + 0.06 * (detail - 0.5)));
      } else if (kind === 'scorched') {
        c = mix([60, 48, 42], scale(ground, 0.9), h);
        const crack = smooth(0.48, 0.5, fbm(wx * 3, wy * 3, 4)) * (1 - smooth(0.5, 0.52, fbm(wx * 3, wy * 3, 4)));
        c = mix(c, [255, 120, 40], crack * 0.6);
      } else {
        // Regolith or rock: grey with dark seas of old lava and fine speckle.
        c = mix(scale(ground, 0.7), scale(ground, 1.12), h);
        c = mix(c, scale(ground, 0.5), smooth(0.58, 0.68, fbm(wx * 0.5 + 9, wy * 0.5, 4)) * 0.5);
        c = scale(c, 0.9 + 0.2 * detail);
      }
      // Craters: a darker floor and a rim lit from the upper left.
      for (const k of craters) {
        const dx = u - k.x;
        const dy = v - k.y;
        const d = Math.sqrt(dx * dx + dy * dy) / k.r;
        if (d > 1.25) continue;
        if (d < 1) c = scale(c, 1 - 0.18 * k.d * (1 - d * d));
        const rim = Math.exp(-((d - 1) ** 2) / 0.012);
        const lit = (-dx - dy) / (Math.sqrt(dx * dx + dy * dy) + 1e-6);
        c = scale(c, 1 + rim * 0.22 * lit * k.d);
      }
      // Clouds: swirled bands of soft white (or the world's own cloud colour).
      if (cloud) {
        const cl = fbm(wx * 1.6 + 40 + 0.6 * Math.sin(v * 5), wy * 2.2 + 20, 6);
        const amount = kind === 'sand' && look.id === 'vesper' ? smooth(0.25, 0.55, cl) : smooth(0.52, 0.72, cl) * 0.92;
        c = mix(c, cloud, amount);
      }
      // A darker limb, as a ball seen whole.
      const nz = Math.sqrt(1 - rr);
      c = scale(c, 0.55 + 0.45 * Math.pow(nz, 0.5));
      // A soft edge one pixel wide.
      const edge = clamp01((1 - Math.sqrt(rr)) * half);
      image.data[i] = Math.max(0, Math.min(255, c[0]));
      image.data[i + 1] = Math.max(0, Math.min(255, c[1]));
      image.data[i + 2] = Math.max(0, Math.min(255, c[2]));
      image.data[i + 3] = Math.round(255 * Math.min(1, edge));
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = Texture.from(canvas);
  texture.source.style.scaleMode = 'linear';
  texture.source.autoGenerateMipmaps = true;
  texture.source.style.mipmapFilter = 'linear';
  texture.source.updateMipmaps();
  cache.set(key, texture);
  return texture;
}
