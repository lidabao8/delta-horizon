/**
 * Light sources other than the sun (2026-12-12, the user: "emissive lighting from engines … the parts near the exhaust light up …
 * realistic lighting"). Pure numbers, no PixiJS, so every rule can be tested.
 *
 * A burning engine's flame, an explosion's fireball and the plasma of a re-entry are each a point light: a position, a colour, a
 * strength and a reach. The part-lighting shader lights every pixel of a vessel from these as well as from the sun, by the real
 * direction of the surface there (so only the faces turned toward a flame catch its light), falling off with distance as
 * 1 / (1 + (d / reach)²): an inverse-square law that does not blow up right at the flame. An engine's own body shadows the
 * surfaces straight above its nozzle (the light comes out of the exit, not through the engine), so a stage's tank above its engine
 * stays dark while a booster beside the flame is lit. Emitted light is not dimmed by the planet's shadow: on the night side a
 * flame lights its rocket against the dark.
 */

/**
 * The most point lights one vessel's lighting takes; beyond these the nearest-together ones are merged. Six keeps the shader within
 * WebGL 2's smallest guaranteed set of fragment uniforms (224 vectors) beside its 96 part shapes.
 */
export const MAX_POINT_LIGHTS = 6;

/** One point light. Positions are metres, y up, z toward the viewer; the frame is whatever the caller works in. */
export interface PointLight {
  readonly x: number;
  readonly y: number;
  /** How far in front of the drawing's plane the light sits: a flame is round, so its near half lights faces turned to the viewer. */
  readonly z: number;
  /** Colour, each 0–1. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Brightness at the light itself, in the shader's terms (1 matches full sunlight on a face turned straight to it). */
  readonly intensity: number;
  /** The distance at which the light has fallen to half (m). */
  readonly reachM: number;
  /** The flame's direction (unit, x and y), for the engine's own shadow; (0, 0) for a light with none. */
  readonly dirX: number;
  readonly dirY: number;
  /** How far down the flame the light sits from the nozzle exit (m), and the exit's half-width (m); 0 for a light with no nozzle. */
  readonly offsetM: number;
  readonly halfWidthM: number;
}

/** What kind of exhaust: a chemical (or nuclear thermal) flame, a fusion plasma, or the faint beam of an electric thruster. */
export type ExhaustKind = 'chemical' | 'fusion' | 'electric' | 'beamCore';

/** The colour of the light an exhaust gives off: a hot orange-yellow flame, a blue-white fusion plasma (violet while it spools), xenon blue. */
export function exhaustLightColor(kind: ExhaustKind, spool = 1): [number, number, number] {
  if (kind === 'electric') return [0.45, 0.62, 1];
  if (kind === 'fusion') {
    const t = Math.sqrt(Math.min(1, Math.max(0, spool)));
    return [0.62 - 0.12 * t, 0.42 + 0.36 * t, 1];
  }
  // 2026-12-17: the beam-core drive's white exhaust gives a white light (violet while it spools, as the fusion drives do).
  if (kind === 'beamCore') {
    const t = Math.sqrt(Math.min(1, Math.max(0, spool)));
    return [0.62 + 0.38 * t, 0.42 + 0.58 * t, 1];
  }
  return [1, 0.66, 0.36];
}

/** How bright, at full output, each kind of exhaust is, and how far its light reaches in nozzle widths. */
const KIND_LIGHT: Readonly<Record<ExhaustKind, { readonly intensity: number; readonly reachWidths: number }>> = {
  // 2026-12-13 (the user: "make light from engines more noticeable"): about 1.75× brighter and 1.6× the reach.
  chemical: { intensity: 2.8, reachWidths: 3.9 },
  fusion: { intensity: 3.6, reachWidths: 5.2 },
  beamCore: { intensity: 3.6, reachWidths: 5.2 },
  electric: { intensity: 0.7, reachWidths: 2.4 },
};

/** One burning engine as the light needs it, in the vessel's drawing frame (metres, y toward the nose). */
export interface ExhaustSource {
  readonly x: number;
  readonly y: number;
  /** The flame's direction in the drawing (unit). */
  readonly dirX: number;
  readonly dirY: number;
  readonly nozzleWidthM: number;
  /** Throttle times thrust limit, 0–1. */
  readonly output: number;
  readonly kind: ExhaustKind;
  readonly spool?: number;
}

/**
 * The light of one engine's flame: just below the nozzle, where the white-hot throat is, in front of the drawing's plane by a
 * third of the nozzle's width (the flame's near half). Brighter and longer-reaching with output; a flame in thin air spreads
 * and fades a little (as its drawing does). `flicker` is the flame's own unsteadiness, 1 for a steady flame.
 */
export function exhaustLight(source: ExhaustSource, vacuum: number, flicker = 1): PointLight | null {
  const out = Math.min(1, Math.max(0, source.output));
  if (out <= 0 || source.nozzleWidthM <= 0) return null;
  const w = source.nozzleWidthM;
  const kind = KIND_LIGHT[source.kind];
  const [r, g, b] = exhaustLightColor(source.kind, source.spool);
  // A spooling fusion engine is dim at first.
  const spool = (source.kind === 'fusion' || source.kind === 'beamCore') && source.spool !== undefined ? 0.35 + 0.65 * Math.min(1, Math.max(0, source.spool)) : 1;
  const thin = 1 - 0.3 * Math.min(1, Math.max(0, vacuum));
  const offsetM = w * (0.35 + 0.5 * out);
  return {
    x: source.x + source.dirX * offsetM,
    y: source.y + source.dirY * offsetM,
    z: w * 0.33,
    r,
    g,
    b,
    // 2026-12-12: falls off with throttle as steeply as the flame does (same at full output).
    // 2026-12-13: and more clearly with throttle: bright at full, dim at low (a tenth of full near 17% output).
    intensity: kind.intensity * out ** 1.3 * spool * thin * flicker,
    reachM: w * kind.reachWidths * (0.4 + 0.6 * out ** 1.2) * (1 + 0.25 * vacuum),
    dirX: source.dirX,
    dirY: source.dirY,
    offsetM,
    halfWidthM: w / 2,
  };
}

/** The same unsteadiness the flame's drawing has (`drawPlume`), so the light flickers with the flame. */
export function flameFlicker(timeS: number, enabled: boolean): number {
  if (!enabled) return 1;
  return 1 + 0.05 * Math.sin(timeS * 71) + 0.04 * Math.sin(timeS * 113 + 1.3) + 0.03 * Math.sin(timeS * 37 + 4);
}

/**
 * An explosion's light: a blinding flash that fades over about a second and a half, then the flicker of the burning wreck until it
 * goes out. `ageS` since it went off, `sizeM` the size of what blew up. Null once it is dark.
 */
export function explosionLight(x: number, y: number, ageS: number, sizeM: number, durationS: number, flicker = true): PointLight | null {
  if (ageS < 0 || ageS > durationS) return null;
  const flash = 3.2 * Math.exp(-ageS / 0.45);
  const fire = ageS < durationS * 0.85 ? 0.45 * (1 - ageS / durationS) * (flicker ? 0.85 + 0.15 * Math.sin(ageS * 23) * Math.sin(ageS * 7.3) : 1) : 0;
  const intensity = flash + fire;
  if (intensity < 0.02) return null;
  const hot = Math.min(1, flash / 2);
  return { x, y, z: sizeM * 0.4, r: 1, g: 0.55 + 0.35 * hot, b: 0.25 + 0.55 * hot, intensity, reachM: Math.max(6, sizeM * 2.2) * (1 + 0.6 * hot), dirX: 0, dirY: 0, offsetM: 0, halfWidthM: 0 };
}

/**
 * The glow of a re-entry's plasma, lighting the vessel's leading side: just ahead of its nose into the oncoming air, orange-pink,
 * `strength` 0–1 from the heating. `sizeM` is the vessel's length.
 */
export function plasmaLight(x: number, y: number, strength: number, sizeM: number): PointLight | null {
  if (strength <= 0.02) return null;
  return { x, y, z: sizeM * 0.15, r: 1, g: 0.5, b: 0.32, intensity: 1.4 * strength, reachM: Math.max(2, sizeM * 0.7), dirX: 0, dirY: 0, offsetM: 0, halfWidthM: 0 };
}

/**
 * At most `max` lights: while there are too many, the two nearest each other (relative to their reach) become one at their
 * brightness-weighted middle with their summed brightness, so a cluster of nine engines lights its rocket as one bright source.
 */
export function mergeLights(lights: readonly PointLight[], max = MAX_POINT_LIGHTS): PointLight[] {
  const list = [...lights];
  while (list.length > max) {
    let best = [0, 1];
    let bestD = Infinity;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i]!;
        const b = list[j]!;
        const d = Math.hypot(a.x - b.x, a.y - b.y) / (a.reachM + b.reachM);
        if (d < bestD) {
          bestD = d;
          best = [i, j];
        }
      }
    }
    const a = list[best[0]!]!;
    const b = list[best[1]!]!;
    const sum = a.intensity + b.intensity;
    const wa = sum > 0 ? a.intensity / sum : 0.5;
    const wb = 1 - wa;
    const span = Math.hypot(a.x - b.x, a.y - b.y);
    const merged: PointLight = {
      x: a.x * wa + b.x * wb,
      y: a.y * wa + b.y * wb,
      z: a.z * wa + b.z * wb,
      r: a.r * wa + b.r * wb,
      g: a.g * wa + b.g * wb,
      b: a.b * wa + b.b * wb,
      intensity: sum,
      reachM: Math.max(a.reachM, b.reachM) + span / 2,
      // The shadow of one nozzle does not fit a merged light; keep a direction only if both point the same way.
      ...(Math.abs(a.dirX - b.dirX) + Math.abs(a.dirY - b.dirY) < 1e-6
        ? { dirX: a.dirX, dirY: a.dirY, offsetM: a.offsetM * wa + b.offsetM * wb, halfWidthM: Math.max(a.halfWidthM, b.halfWidthM) + span / 2 }
        : { dirX: 0, dirY: 0, offsetM: 0, halfWidthM: 0 }),
    };
    list.splice(best[1]!, 1);
    list.splice(best[0]!, 1, merged);
  }
  return list;
}

/** A vessel's placement: where its drawing's origin is in the world (metres, y up) and how far the drawing is turned (rad). */
export interface DrawingPlace {
  readonly originX: number;
  readonly originY: number;
  readonly rotationRad: number;
}

/** A point of a vessel's drawing in the world. */
export function drawingToWorld(place: DrawingPlace, x: number, y: number): { x: number; y: number } {
  const c = Math.cos(place.rotationRad);
  const s = Math.sin(place.rotationRad);
  return { x: place.originX + x * c - y * s, y: place.originY + x * s + y * c };
}

/** A light in a vessel's drawing frame into the world, or back (`inverse`): position and flame direction turn, the rest is kept. */
export function moveLight(light: PointLight, place: DrawingPlace, inverse = false): PointLight {
  const c = Math.cos(place.rotationRad);
  const s = inverse ? -Math.sin(place.rotationRad) : Math.sin(place.rotationRad);
  const turn = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const [px, py] = inverse ? turn(light.x - place.originX, light.y - place.originY) : turn(light.x, light.y);
  const [dx, dy] = turn(light.dirX, light.dirY);
  return { ...light, x: inverse ? px : px + place.originX, y: inverse ? py : py + place.originY, dirX: dx, dirY: dy };
}

/**
 * The lights (in world metres) that reach a vessel, in its drawing frame: those within a few reaches of its middle, brightest
 * first, merged down to the shader's limit. `radiusM` is about half the vessel's length.
 */
export function lightsForVessel(world: readonly PointLight[], place: DrawingPlace, centre: { x: number; y: number }, radiusM: number): PointLight[] {
  const near = world.filter((light) => Math.hypot(light.x - centre.x, light.y - centre.y) - radiusM < light.reachM * 6 * Math.sqrt(Math.max(1, light.intensity)));
  return mergeLights(near.map((light) => moveLight(light, place, true)));
}

/**
 * The light one point light adds at a surface point (`p`, z included) with unit normal `n`: the CPU twin of the shader's sum, for
 * tests. Wrapped Lambert (a flame is a volume, not a point, so faces a little past side-on still catch some), the 1/(1+(d/reach)²)
 * falloff, and the engine's own shadow over its nozzle.
 */
export function pointLightAt(light: PointLight, p: readonly [number, number, number], n: readonly [number, number, number]): number {
  const lx = light.x - p[0];
  const ly = light.y - p[1];
  const lz = light.z - p[2];
  const d2 = lx * lx + ly * ly + lz * lz;
  const d = Math.sqrt(d2) || 1e-6;
  const lambert = Math.max(0, ((n[0] * lx + n[1] * ly + n[2] * lz) / d + WRAP) / (1 + WRAP));
  const fall = 1 / (1 + d2 / (light.reachM * light.reachM));
  return light.intensity * lambert * fall * nozzleShadow(light, p[0], p[1]);
}

/** Light a little past side-on still lit by the flame's volume. */
export const WRAP = 0.35;

/** 0 where the engine's body hides its own flame (straight above the nozzle exit), 1 in the open. */
export function nozzleShadow(light: PointLight, x: number, y: number): number {
  if (light.halfWidthM <= 0) return 1;
  const nx = light.x - light.dirX * light.offsetM;
  const ny = light.y - light.dirY * light.offsetM;
  const along = (x - nx) * light.dirX + (y - ny) * light.dirY;
  const across = Math.abs((x - nx) * -light.dirY + (y - ny) * light.dirX);
  const h = light.halfWidthM;
  const behind = smoothstep(0, 0.3 * h, -along);
  const inside = 1 - smoothstep(h * 0.85, h * 1.3, across);
  // 2026-12-13: the flame's glow spills round the nozzle onto the part above, so the shadow keeps 45% of the light.
  return 1 - 0.55 * behind * inside;
}

/**
 * The sun's colour where a vessel is (2026-12-12, realistic lighting): white in space and with the sun high, warming to orange and red
 * as its light crosses more air, low over the horizon. `sinElevation` is the sine of the sun's height above the local horizon,
 * `pressureFraction` 1 at the surface.
 */
export function sunColor(sinElevation: number, pressureFraction: number): [number, number, number] {
  const p = Math.min(1, Math.max(0, pressureFraction));
  if (p <= 0) return [1, 1, 1];
  // Air mass relative to the sun overhead (a curved atmosphere caps it near the horizon).
  const airMass = Math.max(0, 1 / Math.max(0.045, sinElevation + 0.025) - 1);
  const k = [0.018, 0.055, 0.13];
  const t = k.map((kc) => Math.exp(-kc * airMass * p)) as [number, number, number];
  return t;
}

/**
 * The ambient light's two colours (2026-12-12): faces turned up toward the sky take a little of the sky's colour, faces turned down
 * toward a sunlit planet a little of the light it bounces back. Both keep the old brightness (`ambient`), so a vessel reads exactly as
 * well as before; only the hue shifts, and only in daylight near a world. `daylight` 0–1, `near` 0–1 how much of the view below
 * the planet fills, colours as 0xrrggbb.
 */
export function ambientColors(ambient: number, sky: number, ground: number, daylight: number, pressureFraction: number, near: number): { up: [number, number, number]; down: [number, number, number] } {
  const tint = (color: number, amount: number): [number, number, number] => {
    const c = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map((v) => v / 255);
    const lum = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    // The hue of the colour at the ambient's own brightness.
    const hue = c.map((v) => (lum > 0 ? v / lum : 1));
    return hue.map((h) => ambient * (1 - amount + amount * Math.min(2.2, h))) as [number, number, number];
  };
  const dl = Math.min(1, Math.max(0, daylight));
  return {
    up: tint(sky, 0.35 * dl * Math.min(1, pressureFraction * 3)),
    down: tint(ground, 0.3 * dl * Math.min(1, Math.max(0, near))),
  };
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
