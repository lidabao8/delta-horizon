import type { PlumeAir } from '../../render3d/effects';

/**
 * The 3D part gallery's scenarios (the user, 2026-12-21: "show each part as it would look in game in various scenarios"): the
 * light, sky, ground and effects of a moment in flight, applied to every model at once. Colors come from `data/bodies.json`
 * (Cradle's sky and grass, Lumen's regolith) and the 2D game's palette. Drawing only.
 */
export interface GalleryScenario {
  readonly id: string;
  readonly name: string;
  /** Sky gradient, top color then horizon color; null is black space with stars. */
  readonly sky: readonly [string, string] | null;
  /** The ground under the models, or none (in flight). */
  readonly ground: string | null;
  readonly sun: { readonly color: number; readonly intensity: number; readonly elevationDeg: number };
  /** Sky light from above and bounce light from below. */
  readonly ambient: { readonly sky: number; readonly ground: number; readonly intensity: number };
  readonly exposure: number;
  /** Engines burn, in thick air or in vacuum. */
  readonly plume: PlumeAir | null;
  /** Engine flames light the parts near them. */
  readonly engineLight: boolean;
  /** Re-entry heat, 0 to 1: the glow on faces turned into the air, and the trail of hot gas behind. */
  readonly heat: number;
  /** The white vapor cone of flight near Mach 1. */
  readonly vapor: boolean;
  /** Light parts are switched on. */
  readonly lightsOn: boolean;
}

export const GALLERY_SCENARIOS: readonly GalleryScenario[] = [
  {
    id: 'studio',
    name: 'Plain view',
    sky: ['#0b0f1a', '#141b2b'],
    ground: '#1b2130',
    sun: { color: 0xfff4e0, intensity: 2.6, elevationDeg: 50 },
    ambient: { sky: 0x9cc4ff, ground: 0x3a2f28, intensity: 0.55 },
    exposure: 1,
    plume: null,
    engineLight: false,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'pad',
    name: 'On the launch pad, daytime',
    sky: ['#1f4f9c', '#7ab6e6'],
    ground: '#6c7074',
    sun: { color: 0xfff1d6, intensity: 2.8, elevationDeg: 55 },
    ambient: { sky: 0x9cc8f0, ground: 0x567f3f, intensity: 0.7 },
    exposure: 1,
    plume: null,
    engineLight: false,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'liftoff',
    name: 'Liftoff, engines at full thrust',
    sky: ['#1f4f9c', '#7ab6e6'],
    ground: '#6c7074',
    sun: { color: 0xfff1d6, intensity: 2.6, elevationDeg: 50 },
    ambient: { sky: 0x9cc8f0, ground: 0x567f3f, intensity: 0.65 },
    exposure: 1,
    plume: 'sea',
    engineLight: true,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'mach',
    name: 'Climbing through Mach 1',
    sky: ['#0d2350', '#3f7cc8'],
    ground: null,
    sun: { color: 0xfff4e6, intensity: 2.8, elevationDeg: 40 },
    ambient: { sky: 0x7fa8e0, ground: 0x2a3f60, intensity: 0.5 },
    exposure: 1,
    plume: 'sea',
    engineLight: true,
    heat: 0,
    vapor: true,
    lightsOn: false,
  },
  {
    id: 'reentry',
    name: 'Re-entry, tail first',
    sky: ['#04060d', '#1a2c55'],
    ground: null,
    sun: { color: 0xffffff, intensity: 1.6, elevationDeg: 25 },
    ambient: { sky: 0x2a3a66, ground: 0x6b2a10, intensity: 0.35 },
    exposure: 1.05,
    plume: null,
    engineLight: false,
    heat: 1,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'orbit',
    name: 'In orbit, in sunlight',
    sky: null,
    ground: null,
    sun: { color: 0xffffff, intensity: 3.4, elevationDeg: 20 },
    ambient: { sky: 0x1c2438, ground: 0x2a4f7a, intensity: 0.18 },
    exposure: 1,
    plume: null,
    engineLight: false,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'burn',
    name: 'Burn in vacuum',
    sky: null,
    ground: null,
    sun: { color: 0xffffff, intensity: 3.2, elevationDeg: 20 },
    ambient: { sky: 0x1c2438, ground: 0x2a4f7a, intensity: 0.15 },
    exposure: 1,
    plume: 'vacuum',
    engineLight: true,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
  {
    id: 'night',
    name: "In the planet's shadow, engines and lights on",
    sky: null,
    ground: null,
    sun: { color: 0xffffff, intensity: 0, elevationDeg: 20 },
    ambient: { sky: 0x101830, ground: 0x0a1020, intensity: 0.08 },
    exposure: 1.15,
    plume: 'vacuum',
    engineLight: true,
    heat: 0,
    vapor: false,
    lightsOn: true,
  },
  {
    id: 'moon',
    name: 'Landed on Lumen, low sun',
    sky: null,
    ground: '#a9a7a0',
    sun: { color: 0xffffff, intensity: 3.2, elevationDeg: 12 },
    ambient: { sky: 0x111522, ground: 0x6f6d68, intensity: 0.12 },
    exposure: 1,
    plume: null,
    engineLight: false,
    heat: 0,
    vapor: false,
    lightsOn: false,
  },
];

export const scenarioById = (id: string | null): GalleryScenario => GALLERY_SCENARIOS.find((s) => s.id === id) ?? GALLERY_SCENARIOS[0]!;
