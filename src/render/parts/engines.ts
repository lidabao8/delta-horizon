import type { PartDef } from '../../sim/data/partSchema';
import { PALETTE, shade } from '../palette';
import { band, box, crinkle, flange, hazard, led, lod, pipe, pipeRun, rivets, seam, stringers, sx, type Pen } from './kit';

/**
 * Engines (Milestone PA, family C). Every engine has its own form, so each reads at a glance by its silhouette alone:
 *
 * - **standard** (Engine A): an open thrust cone with its turbopump and gas-generator exhaust showing, over a tube-walled bell.
 * - **vacuum** (Vacuum Engine): a squat dark powerhead on a narrow mount, with a huge flared bell whose lower half is a silver
 *   nozzle extension (in the manner of KSP's Terrier: a small engine that is almost all bell).
 * - **lander**: a wide gold-foil drum over a short straight cone in pale ceramic: a box on a cone.
 * - **heavy**: two tall turbopumps standing out at the shoulders, and a big bell girdled by its exhaust manifold.
 * - **nuclear**: a tall white reactor column with radiator fins at their true angles, a shield disc on top, a small nozzle.
 * - **ion**: no bell; a narrow body and gold power core over a wide, flat gridded thruster face.
 * - **resisto** (Resistojet): a tiny copper heater coil under a white insulation cap, with a silver needle nozzle and a cable.
 * - **solid** (Solid Rocket Motor): a cream segmented casing with bolted joints, a flared aft skirt and a nozzle below it.
 * - **fusion** (Fusion Drive): a sleek white magnetic-confinement chamber ringed by copper coils over a slim magnetic nozzle.
 * - **torch** (Fusion Torch): a wide armored reaction drum with twin shoulder injector pods over a huge cyan-ringed bell.
 *
 * The form is in the part's own frame: `cx` its centre line, `y` its exit plane (base), `h` tall, `d` wide. The nozzle ("bell") of a
 * gimbal engine is drawn apart in flight so it can swing about its joint (`drawBell`); everything else is the body.
 */

export type EngineKind = 'standard' | 'vacuum' | 'lander' | 'heavy' | 'nuclear' | 'ion' | 'resisto' | 'solid' | 'fusion' | 'torch' | 'catalyzed' | 'beamCore';

/** Whether the engine's nozzle swings (a gimbal range, and not a solid motor): it is drawn apart from the hull in flight. */
export const swings = (def: PartDef): boolean => Boolean(def.engine?.gimbalDeg) && !def.engine?.solid;

/** The form an engine is drawn in: by its part where the game has one, else by what it does (so a new engine gets the nearest form). */
export function engineKind(def: PartDef): EngineKind {
  const engine = def.engine;
  if (!engine) return 'standard';
  if (engine.solid) return 'solid';
  if (def.id === 'engine-h') return 'heavy';
  if (def.id === 'engine-n') return 'nuclear';
  if (def.id === 'engine-ion') return 'ion';
  if (def.id === 'engine-rj') return 'resisto';
  if (def.id === 'fusion-drive') return 'fusion';
  if (def.id === 'fusion-torch') return 'torch';
  // Milestone A: the two antimatter drives.
  if (def.id === 'catalyzed-fusion-drive') return 'catalyzed';
  if (def.id === 'beam-core-drive') return 'beamCore';
  if (engine.antimatter) return engine.antimatter.share >= 0.1 ? 'beamCore' : 'catalyzed';
  if (engine.fusion) return engine.thrustVacN >= 30000 ? 'torch' : 'fusion';
  if (engine.ispVacS / engine.ispSlS > 1.8) return 'vacuum';
  if (engine.thrustVacN <= 60000) return 'lander';
  return 'standard';
}

/** The nozzle's shape: where it meets the body (fraction of the height), its half-widths there and at the exit (fractions of d), its flare. */
export interface BellGeometry {
  readonly joint: number;
  readonly topHalf: number;
  readonly exitHalf: number;
  /** How the width grows from the joint to the exit: 1 a straight cone, above 1 a bell that flares late. */
  readonly flare: number;
}

export const BELLS: Readonly<Record<EngineKind, BellGeometry>> = {
  standard: { joint: 0.56, topHalf: 0.15, exitHalf: 0.45, flare: 1.45 },
  vacuum: { joint: 0.72, topHalf: 0.1, exitHalf: 0.49, flare: 2.6 },
  lander: { joint: 0.36, topHalf: 0.15, exitHalf: 0.32, flare: 1 },
  heavy: { joint: 0.6, topHalf: 0.17, exitHalf: 0.47, flare: 1.5 },
  nuclear: { joint: 0.34, topHalf: 0.11, exitHalf: 0.3, flare: 1.7 },
  ion: { joint: 0.14, topHalf: 0.48, exitHalf: 0.48, flare: 1 },
  resisto: { joint: 0.4, topHalf: 0.09, exitHalf: 0.25, flare: 1.3 },
  solid: { joint: 0.12, topHalf: 0.17, exitHalf: 0.3, flare: 1.2 },
  fusion: { joint: 0.44, topHalf: 0.14, exitHalf: 0.38, flare: 1.35 },
  torch: { joint: 0.52, topHalf: 0.19, exitHalf: 0.48, flare: 1.9 },
  catalyzed: { joint: 0.48, topHalf: 0.16, exitHalf: 0.42, flare: 1.6 },
  beamCore: { joint: 0.6, topHalf: 0.12, exitHalf: 0.49, flare: 3.2 },
};

/** The half-width of the nozzle `t` of the way from its exit (0) to its joint (1), in metres, for a part of diameter `d`. */
export function bellHalfWidth(kind: EngineKind, d: number, t: number): number {
  const bell = BELLS[kind];
  return d * (bell.topHalf + (bell.exitHalf - bell.topHalf) * (1 - t) ** (1 / bell.flare));
}

/** A frustum of a part's lit profile: from height fraction `t0` (half-width `r0`, fraction of d) to `t1` (`r1`). */
export interface ProfilePiece {
  readonly t0: number;
  readonly t1: number;
  readonly r0: number;
  readonly r1: number;
}

/** Each form's body above the nozzle, as lit frusta (the nozzle's three are added from `BELLS`). Matches what `drawEngine` draws. */
export const ENGINE_BODIES: Readonly<Record<EngineKind, readonly ProfilePiece[]>> = {
  standard: [
    { t0: 0.56, t1: 0.94, r0: 0.17, r1: 0.4 },
    { t0: 0.94, t1: 1, r0: 0.46, r1: 0.46 },
  ],
  vacuum: [
    { t0: 0.72, t1: 0.8, r0: 0.1, r1: 0.26 },
    { t0: 0.8, t1: 0.95, r0: 0.26, r1: 0.26 },
    { t0: 0.95, t1: 1, r0: 0.34, r1: 0.34 },
  ],
  lander: [
    { t0: 0.36, t1: 0.42, r0: 0.2, r1: 0.2 },
    { t0: 0.42, t1: 0.94, r0: 0.47, r1: 0.47 },
    { t0: 0.94, t1: 1, r0: 0.44, r1: 0.44 },
  ],
  heavy: [
    { t0: 0.6, t1: 0.94, r0: 0.22, r1: 0.22 },
    { t0: 0.94, t1: 1, r0: 0.48, r1: 0.48 },
  ],
  nuclear: [
    { t0: 0.34, t1: 0.42, r0: 0.18, r1: 0.18 },
    { t0: 0.42, t1: 0.9, r0: 0.3, r1: 0.3 },
    { t0: 0.9, t1: 1, r0: 0.46, r1: 0.46 },
  ],
  ion: [
    { t0: 0.14, t1: 0.22, r0: 0.48, r1: 0.22 },
    { t0: 0.22, t1: 0.58, r0: 0.22, r1: 0.22 },
    { t0: 0.58, t1: 0.66, r0: 0.12, r1: 0.12 },
    { t0: 0.66, t1: 0.94, r0: 0.22, r1: 0.22 },
    { t0: 0.94, t1: 1, r0: 0.2, r1: 0.2 },
  ],
  resisto: [
    { t0: 0.4, t1: 0.46, r0: 0.14, r1: 0.14 },
    { t0: 0.46, t1: 0.78, r0: 0.22, r1: 0.22 },
    { t0: 0.78, t1: 0.92, r0: 0.3, r1: 0.3 },
    { t0: 0.92, t1: 1, r0: 0.4, r1: 0.4 },
  ],
  solid: [
    { t0: 0.12, t1: 0.3, r0: 0.5, r1: 0.46 },
    { t0: 0.3, t1: 0.95, r0: 0.46, r1: 0.46 },
    { t0: 0.95, t1: 1, r0: 0.44, r1: 0.44 },
  ],
  fusion: [
    { t0: 0.44, t1: 0.5, r0: 0.18, r1: 0.24 },
    { t0: 0.5, t1: 0.84, r0: 0.34, r1: 0.34 },
    { t0: 0.84, t1: 0.94, r0: 0.34, r1: 0.44 },
    { t0: 0.94, t1: 1, r0: 0.46, r1: 0.46 },
  ],
  torch: [
    { t0: 0.52, t1: 0.58, r0: 0.24, r1: 0.28 },
    { t0: 0.58, t1: 0.86, r0: 0.42, r1: 0.42 },
    { t0: 0.86, t1: 0.94, r0: 0.42, r1: 0.48 },
    { t0: 0.94, t1: 1, r0: 0.49, r1: 0.49 },
  ],
  catalyzed: [
    { t0: 0.48, t1: 0.54, r0: 0.2, r1: 0.26 },
    { t0: 0.54, t1: 0.86, r0: 0.38, r1: 0.38 },
    { t0: 0.86, t1: 0.94, r0: 0.38, r1: 0.46 },
    { t0: 0.94, t1: 1, r0: 0.47, r1: 0.47 },
  ],
  beamCore: [
    { t0: 0.6, t1: 0.66, r0: 0.14, r1: 0.2 },
    { t0: 0.66, t1: 0.9, r0: 0.3, r1: 0.3 },
    { t0: 0.9, t1: 0.95, r0: 0.3, r1: 0.44 },
    { t0: 0.95, t1: 1, r0: 0.45, r1: 0.45 },
  ],
};

/**
 * A solid motor's heights (Milestone PA: it can be resized like a tank), as fractions of its height `h` for a motor `d` wide: the
 * nozzle and the aft skirt are sized by the diameter and the forward ring is fixed, so a long motor gets a longer casing, not a longer
 * nozzle. At the catalog size (1 × 2 m) this is the same as `BELLS.solid` and `ENGINE_BODIES.solid`.
 */
export function solidHeights(d: number, h: number): { readonly joint: number; readonly skirtTop: number; readonly ringBottom: number } {
  const nozzle = Math.min(0.24 * d, 0.2 * h);
  const skirt = Math.min(0.36 * d, 0.22 * h);
  const ring = Math.min(0.1 * d, 0.06 * h);
  return { joint: nozzle / h, skirtTop: (nozzle + skirt) / h, ringBottom: 1 - ring / h };
}

/** The nozzle geometry of a form at a size: `BELLS`, with a solid motor's joint following its length. */
export function bellGeometry(kind: EngineKind, d = 1, h = 2): BellGeometry {
  return kind === 'solid' ? { ...BELLS.solid, joint: solidHeights(d, h).joint } : BELLS[kind];
}

/** A form's body pieces at a size: `ENGINE_BODIES`, with a solid motor's following its length. */
export function engineBodies(kind: EngineKind, d = 1, h = 2): readonly ProfilePiece[] {
  if (kind !== 'solid') return ENGINE_BODIES[kind];
  const { joint, skirtTop, ringBottom } = solidHeights(d, h);
  return [
    { t0: joint, t1: skirtTop, r0: 0.5, r1: 0.46 },
    { t0: skirtTop, t1: ringBottom, r0: 0.46, r1: 0.46 },
    { t0: ringBottom, t1: 1, r0: 0.44, r1: 0.44 },
  ];
}

/** The whole lit profile of an engine (nozzle then body), fractions of its height and diameter, for a part `d` wide and `h` tall. */
export function engineProfile(kind: EngineKind, d = 1, h = kind === 'solid' ? 2 : 1): ProfilePiece[] {
  const joint = bellGeometry(kind, d, h).joint;
  const r = (t: number): number => bellHalfWidth(kind, 1, t);
  return [
    { t0: 0, t1: joint / 3, r0: r(0), r1: r(1 / 3) },
    { t0: joint / 3, t1: (2 * joint) / 3, r0: r(1 / 3), r1: r(2 / 3) },
    { t0: (2 * joint) / 3, t1: joint, r0: r(2 / 3), r1: r(1) },
    ...engineBodies(kind, d, h),
  ];
}

/** The nozzle's exit width in metres (for the plume). */
export const nozzleExitWidthM = (def: PartDef, d: number): number => 2 * bellHalfWidth(engineKind(def), d, 0);

/** Draws one engine: its body and (unless `bell` is false, for a nozzle drawn apart to swing) its nozzle turned by `swingRad`. */
export function drawEngine(g: Pen, def: PartDef, cx: number, y: number, h: number, d: number, swingRad = 0, bell = true): void {
  const kind = engineKind(def);
  const at = (t: number): number => y + h * t;
  const W = (f: number): number => f * d;
  // A body piece from `ENGINE_BODIES`, filled flat.
  const piece = (t0: number, t1: number, r0: number, r1: number, color: number): void => band(g, cx, at(t0), at(t1), W(r0), W(r1), color);

  switch (kind) {
    case 'standard': {
      // The open thrust cone: a dark frame with light truss members in a V each side and a ring, under a bolted mount plate.
      piece(0.56, 0.94, 0.17, 0.4, PALETTE.metalDark);
      const strut = (x0: number, t0: number, x1: number, t1: number): void => pipeRun(g, cx + W(x0), at(t0), cx + W(x1), at(t1), W(0.018), PALETTE.metalMid, 1);
      for (const k of [-1, 1]) {
        strut(k * 0.37, 0.93, k * 0.16, 0.6);
        strut(k * 0.12, 0.93, k * 0.16, 0.6);
        strut(k * 0.12, 0.93, k * 0.3, 0.77);
      }
      if (lod(1)) g.rect(cx - W(0.3), at(0.765), W(0.6), h * 0.018).fill(PALETTE.metalMid);
      flange(g, cx, at(0.94), W(0.46), h * 0.06, PALETTE.metalMid, true);
      // The turbopump in the cone's middle, with its orange band, and its feed lines to the nozzle.
      g.roundRect(cx - W(0.08), at(0.64), W(0.16), h * 0.22, W(0.03)).fill(PALETTE.metalLight);
      g.rect(cx - W(0.08), at(0.73), W(0.16), h * 0.045).fill(PALETTE.accentOrange);
      g.rect(cx - W(0.08), at(0.83), W(0.16), h * 0.02).fill(PALETTE.metalDark);
      box(g, cx + W(0.13), at(0.8), W(0.07), h * 0.05, PALETTE.accentAmber, 2);
      // The gas-generator exhaust: a duct down the left, outside the nozzle, ending in a flared stub.
      pipeRun(g, cx - W(0.1), at(0.7), cx - W(0.4), at(0.6), W(0.025), PALETTE.metalBlack, 0);
      pipe(g, cx - W(0.4), at(0.22), at(0.6), W(0.025), PALETTE.metalBlack, 0);
      g.poly([cx - W(0.43), at(0.22), cx - W(0.37), at(0.22), cx - W(0.36), at(0.17), cx - W(0.44), at(0.17)]).fill(PALETTE.bellDark);
      break;
    }
    case 'vacuum': {
      // A short charcoal powerhead on a narrow mount ring, with a cowl tapering into the throat.
      piece(0.72, 0.8, 0.1, 0.26, PALETTE.metalDark);
      piece(0.8, 0.95, 0.26, 0.26, PALETTE.metalBlack);
      g.rect(cx - W(0.26), at(0.86), W(0.52), h * 0.025).fill(PALETTE.metalMid);
      stringers(g, cx, at(0.8), at(0.95), W(0.26), W(0.26), 6, shade(PALETTE.metalBlack, 1.4), W(0.012));
      flange(g, cx, at(0.95), W(0.34), h * 0.05, PALETTE.metalMid, true);
      // Two side valves with orange caps.
      for (const k of [-1, 1]) {
        g.rect(cx + k * W(0.26) - (k < 0 ? W(0.07) : 0), at(0.83), W(0.07), h * 0.05).fill(PALETTE.metalMid);
        g.rect(cx + k * W(0.33) - (k < 0 ? W(0.03) : 0), at(0.825), W(0.03), h * 0.06).fill(PALETTE.accentOrange);
      }
      led(g, cx, at(0.9), W(0.012), PALETTE.accentAmber);
      break;
    }
    case 'lander': {
      // A wide gold-foil drum: dark top plate, two straps, a gimbal ring underneath.
      piece(0.36, 0.42, 0.2, 0.2, PALETTE.metalBlack);
      piece(0.42, 0.94, 0.47, 0.47, PALETTE.foilGold);
      crinkle(g, cx - W(0.47), at(0.42), W(0.94), h * 0.52, 3);
      g.rect(cx - W(0.47), at(0.42), W(0.94), h * 0.04).fill(PALETTE.foilGoldDark);
      for (const t of [0.58, 0.76]) g.rect(cx - W(0.47), at(t), W(0.94), h * 0.035).fill(PALETTE.metalBlack);
      stringers(g, cx, at(0.42), at(0.94), W(0.47), W(0.47), 4, PALETTE.foilGoldDark, W(0.012), 1, 0.5);
      flange(g, cx, at(0.94), W(0.44), h * 0.06, PALETTE.metalMid, true);
      // A thruster quad stub on each side.
      for (const k of [-1, 1]) g.rect(cx + k * W(0.47) - (k < 0 ? W(0.03) : 0), at(0.62), W(0.03), h * 0.1).fill(PALETTE.metalDark);
      break;
    }
    case 'heavy': {
      // The central thrust frame, a hazard-striped heat exchanger, and two tall turbopumps at the shoulders.
      piece(0.6, 0.94, 0.22, 0.22, PALETTE.metalMid);
      stringers(g, cx, at(0.6), at(0.94), W(0.22), W(0.22), 5, PALETTE.metalDark, W(0.012));
      if (lod(1)) hazard(g, cx - W(0.12), at(0.8), W(0.24), h * 0.04);
      for (const k of [-1, 1]) {
        const px = cx + k * W(0.33);
        pipeRun(g, px - k * W(0.08), at(0.66), cx + k * W(0.1), at(0.6), W(0.03), PALETTE.metalBlack);
        g.roundRect(px - W(0.12), at(0.5), W(0.24), h * 0.42, W(0.04)).fill(PALETTE.metalLight);
        g.rect(px - W(0.12), at(0.62), W(0.24), h * 0.05).fill(PALETTE.accentRed);
        g.rect(px - W(0.12), at(0.5), W(0.24), h * 0.04).fill(PALETTE.metalDark);
        g.rect(px - W(0.12), at(0.84), W(0.24), h * 0.03).fill(PALETTE.metalDark);
        stringers(g, px, at(0.5), at(0.92), W(0.12), W(0.12), 3, PALETTE.hullSeam, W(0.008), 2);
        rivets(g, px, at(0.88), W(0.12), W(0.008), PALETTE.metalDark, W(0.05));
      }
      flange(g, cx, at(0.94), W(0.48), h * 0.06, PALETTE.metalDark, true);
      break;
    }
    case 'nuclear': {
      // The pump housing, then the reactor column with its fins, then the shield disc and the mount.
      piece(0.34, 0.42, 0.18, 0.18, PALETTE.metalMid);
      const fins = (back: boolean): void => {
        for (const theta of [-1.25, -0.5, 0.5, 1.25]) {
          const front = Math.abs(theta) < 1;
          if (front === back) continue;
          const x0 = sx(cx, W(0.3), theta);
          const x1 = sx(cx, W(0.47), theta);
          const half = W(0.012) * Math.max(0.4, Math.cos(theta));
          g.poly([x0 - half, at(0.46), x1 - half, at(0.48), x1 + half, at(0.84), x0 + half, at(0.86)]).fill(back ? PALETTE.metalBlack : PALETTE.metalDark);
          if (!back && lod(1)) g.poly([x1 - half, at(0.48), x1 + half, at(0.48), x1 + half, at(0.84), x1 - half, at(0.84)]).fill(PALETTE.metalLight);
        }
      };
      fins(true);
      piece(0.42, 0.9, 0.3, 0.3, PALETTE.hullWhite);
      for (const t of [0.5, 0.7, 0.82]) seam(g, cx, at(t), W(0.3));
      g.rect(cx - W(0.3), at(0.62), W(0.6), h * 0.03).fill(PALETTE.accentCyan);
      trefoil(g, cx, at(0.74), W(0.09));
      fins(false);
      for (const k of [-1, 1]) pipe(g, cx + k * W(0.15), at(0.36), at(0.46), W(0.02), PALETTE.metalBlack);
      g.rect(cx - W(0.45), at(0.9), W(0.9), h * 0.06).fill(PALETTE.metalBlack);
      g.rect(cx - W(0.45), at(0.9), W(0.9), h * 0.012).fill(PALETTE.accentAmber);
      flange(g, cx, at(0.96), W(0.46), h * 0.04, PALETTE.metalMid, true);
      break;
    }
    case 'ion': {
      // Short backing flare above the wide gridded face, narrow discharge column, slim neck, and compact gold power core.
      piece(0.14, 0.22, 0.48, 0.22, PALETTE.metalMid);
      rivets(g, cx, at(0.16), W(0.44), W(0.01), PALETTE.bolt, W(0.08));
      piece(0.22, 0.58, 0.22, 0.22, PALETTE.metalDark);
      for (const t of [0.3, 0.44]) g.rect(cx - W(0.23), at(t), W(0.46), h * 0.045).fill(PALETTE.copper);
      g.rect(cx - W(0.22), at(0.53), W(0.44), h * 0.05).fill(PALETTE.metalMid);
      stringers(g, cx, at(0.22), at(0.53), W(0.22), W(0.22), 5, shade(PALETTE.metalDark, 1.3), W(0.008));
      piece(0.58, 0.66, 0.12, 0.12, PALETTE.metalBlack);
      for (const k of [-1, 1]) pipeRun(g, cx + k * W(0.07), at(0.66), cx + k * W(0.19), at(0.56), W(0.012), PALETTE.copper);
      piece(0.66, 0.94, 0.22, 0.22, PALETTE.foilGold);
      crinkle(g, cx - W(0.22), at(0.66), W(0.44), h * 0.28, 7);
      g.rect(cx - W(0.22), at(0.66), W(0.44), h * 0.03).fill(PALETTE.foilGoldDark);
      led(g, cx - W(0.11), at(0.86), W(0.012), PALETTE.accentCyan);
      led(g, cx - W(0.05), at(0.86), W(0.012), PALETTE.accentGreen);
      piece(0.94, 1, 0.2, 0.2, PALETTE.metalMid);
      break;
    }
    case 'resisto': {
      // A glowing throat band, the copper heater coil, a white insulation cap, and the mount; a power cable to the side.
      piece(0.4, 0.46, 0.14, 0.14, PALETTE.accentOrange);
      piece(0.46, 0.78, 0.22, 0.22, PALETTE.copper);
      if (lod(1)) for (let k = 0; k < 6; k += 1) g.rect(cx - W(0.22), at(0.49 + k * 0.05), W(0.44), h * 0.018).fill(shade(PALETTE.copper, 0.65));
      piece(0.78, 0.92, 0.3, 0.3, PALETTE.hullWhite);
      seam(g, cx, at(0.85), W(0.3));
      flange(g, cx, at(0.92), W(0.4), h * 0.08, PALETTE.metalMid, true);
      pipeRun(g, cx + W(0.3), at(0.86), cx + W(0.4), at(0.7), W(0.02), PALETTE.metalBlack, 0);
      g.rect(cx + W(0.36), at(0.6), W(0.1), h * 0.1).fill(PALETTE.metalDark);
      break;
    }
    case 'solid': {
      // The aft skirt, the casing in bolted segments (one about every 0.8 diameters), an orange band, a roll pattern up top, the
      // forward ring. Heights follow the motor's length (`solidHeights`).
      const { joint, skirtTop, ringBottom } = solidHeights(d, h);
      piece(joint, skirtTop, 0.5, 0.46, PALETTE.metalMid);
      stringers(g, cx, at(joint), at(skirtTop), W(0.5), W(0.46), 7, PALETTE.metalDark, W(0.014));
      g.rect(cx - W(0.48), at(joint) + d * 0.02, W(0.96), d * 0.024).fill(PALETTE.metalDark);
      piece(skirtTop, ringBottom, 0.46, 0.46, PALETTE.engineSolid);
      const casingM = (ringBottom - skirtTop) * h;
      const segments = Math.max(2, Math.round(casingM / (0.8 * d)));
      const segmentM = casingM / segments;
      const casingY = at(skirtTop);
      g.rect(cx - W(0.46), casingY + segmentM * 0.35, W(0.92), Math.min(segmentM * 0.22, d * 0.14)).fill(PALETTE.accentOrange);
      if (lod(1)) {
        // The roll pattern on the top segment: a black quarter over a black band on the other side.
        const top = casingY + casingM - segmentM;
        g.rect(cx, top + segmentM * 0.55, W(0.46), segmentM * 0.3).fill(PALETTE.hazardBlack);
        g.rect(cx - W(0.46), top + segmentM * 0.2, W(0.46), segmentM * 0.3).fill(PALETTE.hazardBlack);
      }
      for (let k = 1; k < segments; k += 1) flange(g, cx, casingY + segmentM * k - d * 0.025, W(0.46), d * 0.05, PALETTE.metalMid);
      flange(g, cx, casingY, W(0.46), d * 0.04, PALETTE.metalDark);
      flange(g, cx, at(ringBottom), W(0.44), h * (1 - ringBottom), PALETTE.metalDark, true);
      break;
    }
    case 'fusion': {
      // Linear magnetic-confinement drive: narrow plasma pinch, white ceramic chamber ringed by copper coils, cryo feed lines.
      piece(0.44, 0.5, 0.18, 0.24, PALETTE.metalBlack);
      g.rect(cx - W(0.19), at(0.465), W(0.38), h * 0.016).fill(PALETTE.accentCyan);
      piece(0.5, 0.84, 0.34, 0.34, PALETTE.hullWhite);
      stringers(g, cx, at(0.5), at(0.84), W(0.34), W(0.34), 6, PALETTE.hullSeam, W(0.01), 1);
      // Three copper superconducting confinement coils with dark collars.
      for (const t of [0.55, 0.66, 0.77]) {
        g.rect(cx - W(0.39), at(t - 0.022), W(0.78), h * 0.044).fill(PALETTE.metalDark);
        g.rect(cx - W(0.38), at(t - 0.012), W(0.76), h * 0.024).fill(PALETTE.copper);
      }
      // Glowing plasma view slots between the coils.
      for (const t of [0.605, 0.715]) {
        g.rect(cx - W(0.12), at(t - 0.008), W(0.24), h * 0.016).fill(PALETTE.metalBlack);
        g.rect(cx - W(0.09), at(t - 0.005), W(0.18), h * 0.01).fill(PALETTE.accentCyan);
      }
      // Side cryogenic feed lines and compact capacitor housings.
      for (const k of [-1, 1]) {
        pipe(g, cx + k * W(0.43), at(0.52), at(0.86), W(0.022), PALETTE.metalMid, 1);
        pipeRun(g, cx + k * W(0.43), at(0.52), cx + k * W(0.22), at(0.47), W(0.02), PALETTE.metalDark, 1);
        box(g, cx + k * W(0.43) - W(0.03), at(0.64), W(0.06), h * 0.08, PALETTE.metalDark, 2);
      }
      piece(0.84, 0.94, 0.34, 0.44, PALETTE.metalDark);
      stringers(g, cx, at(0.84), at(0.94), W(0.34), W(0.44), 6, PALETTE.metalMid, W(0.012));
      g.rect(cx - W(0.38), at(0.88), W(0.76), h * 0.018).fill(PALETTE.accentCyan);
      led(g, cx - W(0.16), at(0.915), W(0.012), PALETTE.accentCyan);
      led(g, cx - W(0.1), at(0.915), W(0.012), PALETTE.accentGreen);
      flange(g, cx, at(0.94), W(0.46), h * 0.06, PALETTE.metalMid, true);
      break;
    }
    case 'torch': {
      // Heavy fusion torch: dark armored reaction chamber, twin shoulder injector/capacitor pods, glowing core slit, thrust truss.
      piece(0.52, 0.58, 0.24, 0.28, PALETTE.metalBlack);
      g.rect(cx - W(0.26), at(0.542), W(0.52), h * 0.018).fill(PALETTE.copper);
      piece(0.58, 0.86, 0.42, 0.42, PALETTE.metalDark);
      stringers(g, cx, at(0.58), at(0.86), W(0.42), W(0.42), 8, shade(PALETTE.metalDark, 1.35), W(0.012));
      for (const t of [0.64, 0.8]) flange(g, cx, at(t), W(0.43), h * 0.026, PALETTE.metalMid);
      // Central magnetic pinch window and warning band.
      g.rect(cx - W(0.22), at(0.705), W(0.44), h * 0.042).fill(PALETTE.metalBlack);
      g.rect(cx - W(0.18), at(0.716), W(0.36), h * 0.02).fill(PALETTE.accentCyan);
      if (lod(1)) hazard(g, cx - W(0.18), at(0.602), W(0.36), h * 0.026);
      // Twin armored injector/capacitor pods standing out at the shoulders.
      for (const k of [-1, 1]) {
        const px = cx + k * W(0.41);
        pipeRun(g, px - k * W(0.04), at(0.58), cx + k * W(0.22), at(0.53), W(0.026), PALETTE.copper, 0);
        g.roundRect(px - W(0.08), at(0.57), W(0.16), h * 0.29, W(0.025)).fill(PALETTE.metalMid);
        g.rect(px - W(0.08), at(0.62), W(0.16), h * 0.08).fill(PALETTE.foilGold);
        crinkle(g, px - W(0.08), at(0.62), W(0.16), h * 0.08, k > 0 ? 5 : 9);
        g.rect(px - W(0.08), at(0.76), W(0.16), h * 0.025).fill(PALETTE.accentCyan);
        g.rect(px - W(0.08), at(0.57), W(0.16), h * 0.03).fill(PALETTE.metalBlack);
        rivets(g, px, at(0.83), W(0.08), W(0.007), PALETTE.metalDark, W(0.04));
      }
      piece(0.86, 0.94, 0.42, 0.48, PALETTE.metalMid);
      for (const k of [-1, 1]) {
        pipeRun(g, cx + k * W(0.45), at(0.935), cx + k * W(0.26), at(0.86), W(0.02), PALETTE.metalDark, 1);
        pipeRun(g, cx + k * W(0.16), at(0.935), cx + k * W(0.26), at(0.86), W(0.02), PALETTE.metalDark, 1);
      }
      led(g, cx - W(0.08), at(0.9), W(0.012), PALETTE.accentCyan);
      led(g, cx + W(0.08), at(0.9), W(0.012), PALETTE.accentAmber);
      flange(g, cx, at(0.94), W(0.49), h * 0.06, PALETTE.metalDark, true);
      break;
    }
    case 'catalyzed': {
      // Milestone A: a fusion chamber sparked by a whiff of antimatter. White chamber with copper coils, a small banded trap pod each
      // side feeding the injector, amber warning band.
      piece(0.48, 0.54, 0.2, 0.26, PALETTE.metalBlack);
      g.rect(cx - W(0.22), at(0.505), W(0.44), h * 0.016).fill(PALETTE.accentAmber);
      piece(0.54, 0.86, 0.38, 0.38, PALETTE.hullWhite);
      stringers(g, cx, at(0.54), at(0.86), W(0.38), W(0.38), 6, PALETTE.hullSeam, W(0.01), 1);
      for (const t of [0.6, 0.7, 0.8]) {
        g.rect(cx - W(0.41), at(t - 0.02), W(0.82), h * 0.04).fill(PALETTE.metalDark);
        g.rect(cx - W(0.4), at(t - 0.011), W(0.8), h * 0.022).fill(PALETTE.copper);
      }
      g.rect(cx - W(0.1), at(0.645), W(0.2), h * 0.012).fill(PALETTE.accentCyan);
      if (lod(1)) hazard(g, cx - W(0.16), at(0.742), W(0.32), h * 0.02);
      // The injector's trap pods: short banded cylinders with a cyan coil glow.
      for (const k of [-1, 1]) {
        const px = cx + k * W(0.43);
        g.roundRect(px - W(0.05), at(0.6), W(0.1), h * 0.2, W(0.02)).fill(PALETTE.metalMid);
        for (const t of [0.63, 0.69, 0.75]) g.rect(px - W(0.05), at(t), W(0.1), h * 0.012).fill(PALETTE.accentCyan);
        pipeRun(g, px, at(0.6), cx + k * W(0.2), at(0.52), W(0.018), PALETTE.metalDark, 1);
      }
      piece(0.86, 0.94, 0.38, 0.46, PALETTE.metalDark);
      stringers(g, cx, at(0.86), at(0.94), W(0.38), W(0.46), 6, PALETTE.metalMid, W(0.012));
      led(g, cx - W(0.1), at(0.9), W(0.012), PALETTE.accentAmber);
      led(g, cx + W(0.1), at(0.9), W(0.012), PALETTE.accentCyan);
      flange(g, cx, at(0.94), W(0.47), h * 0.06, PALETTE.metalMid, true);
      break;
    }
    case 'beamCore': {
      // Milestone A: the beam-core drive. A slim annihilation chamber (the antimatter and matter meet in it) on a long open magnetic
      // nozzle; a black body with blue field coils and twin feed lines, the trap and fuel lines coming in from above.
      piece(0.6, 0.66, 0.14, 0.2, PALETTE.metalBlack);
      g.rect(cx - W(0.18), at(0.625), W(0.36), h * 0.014).fill(PALETTE.accentBlue);
      piece(0.66, 0.9, 0.3, 0.3, PALETTE.metalBlack);
      stringers(g, cx, at(0.66), at(0.9), W(0.3), W(0.3), 6, PALETTE.metalDark, W(0.01), 1);
      for (const t of [0.7, 0.78, 0.86]) {
        g.rect(cx - W(0.34), at(t - 0.016), W(0.68), h * 0.032).fill(PALETTE.metalDark);
        g.rect(cx - W(0.33), at(t - 0.008), W(0.66), h * 0.016).fill(PALETTE.accentBlue);
      }
      // The chamber's window: the white of annihilation light.
      g.rect(cx - W(0.08), at(0.735), W(0.16), h * 0.02).fill(PALETTE.lipLight);
      for (const k of [-1, 1]) {
        pipe(g, cx + k * W(0.38), at(0.66), at(0.94), W(0.02), PALETTE.metalMid, 1);
        pipeRun(g, cx + k * W(0.38), at(0.66), cx + k * W(0.16), at(0.62), W(0.018), PALETTE.metalMid, 1);
      }
      piece(0.9, 0.95, 0.3, 0.44, PALETTE.metalDark);
      led(g, cx, at(0.925), W(0.012), PALETTE.accentBlue);
      flange(g, cx, at(0.95), W(0.45), h * 0.05, PALETTE.metalMid, true);
      break;
    }
  }
  if (bell) drawBell(g, kind, cx, y, h, d, swingRad);
}

/** A trefoil (the radiation mark) centred at (`x`, `y`), radius `r`. Tier 1. */
export function trefoil(g: Pen, x: number, y: number, r: number): void {
  if (!lod(1)) return;
  g.circle(x, y, r).fill(PALETTE.accentAmber);
  for (let k = 0; k < 3; k += 1) {
    const a = (k * 2 * Math.PI) / 3 + Math.PI / 2;
    const pts: number[] = [x, y];
    for (let i = 0; i <= 4; i += 1) {
      const b = a - 0.5 + (i / 4);
      pts.push(x + Math.cos(b) * r * 0.9, y + Math.sin(b) * r * 0.9);
    }
    g.poly(pts).fill(PALETTE.hazardBlack);
  }
  g.circle(x, y, r * 0.26).fill(PALETTE.accentAmber);
  g.circle(x, y, r * 0.16).fill(PALETTE.hazardBlack);
}

/** The nozzle, turned by `swingRad` about its joint (positive is counter-clockwise on screen). */
export function drawBell(g: Pen, kind: EngineKind, cx: number, y: number, h: number, d: number, swingRad = 0): void {
  const geometry = bellGeometry(kind, d, h);
  const jointY = y + h * geometry.joint;
  const length = jointY - y;
  const cos = Math.cos(swingRad);
  const sin = Math.sin(swingRad);
  const turn = (px: number, py: number): [number, number] => [cx + (px - cx) * cos - (py - jointY) * sin, jointY + (px - cx) * sin + (py - jointY) * cos];
  const poly = (points: number[]): Pen => {
    const out: number[] = [];
    for (let i = 0; i < points.length; i += 2) out.push(...turn(points[i]!, points[i + 1]!));
    return g.poly(out);
  };
  const hw = (t: number): number => bellHalfWidth(kind, d, t);
  const yAt = (t: number): number => y + length * t;
  /** The nozzle between `t0` and `t1` (t from the exit, 0, to the joint, 1), following its curve. */
  const section = (t0: number, t1: number, color: number | { color: number; alpha: number }, scale = 1): void => {
    const steps = Math.max(2, Math.ceil((t1 - t0) * 10));
    const pts: number[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = t0 + ((t1 - t0) * i) / steps;
      pts.push(cx - hw(t) * scale, yAt(t));
    }
    for (let i = steps; i >= 0; i -= 1) {
      const t = t0 + ((t1 - t0) * i) / steps;
      pts.push(cx + hw(t) * scale, yAt(t));
    }
    poly(pts).fill(color);
  };
  /** Lines down the nozzle at angles round its front (cooling tubes), following its curve. */
  const tubes = (n: number, color: number, widthFraction: number, t0 = 0, t1 = 1): void => {
    if (!lod(1)) return;
    for (let k = 0; k < n; k += 1) {
      const theta = -Math.PI / 2 + (Math.PI * (k + 0.5)) / n;
      const s = Math.sin(theta);
      const w = d * widthFraction * Math.max(0.3, Math.cos(theta));
      const pts: number[] = [];
      const steps = 6;
      for (let i = 0; i <= steps; i += 1) {
        const t = t0 + ((t1 - t0) * i) / steps;
        pts.push(cx + hw(t) * s - w / 2, yAt(t));
      }
      for (let i = steps; i >= 0; i -= 1) {
        const t = t0 + ((t1 - t0) * i) / steps;
        pts.push(cx + hw(t) * s + w / 2, yAt(t));
      }
      poly(pts).fill(color);
    }
  };
  /** A ring round the nozzle at `t`, `thick` (fraction of its length) tall; `bulge` widens it (a manifold). */
  const ring = (t: number, thick: number, color: number, bulge = 0): void => {
    const half = thick / 2;
    const a = hw(Math.min(1, t + half)) + bulge * d;
    const b = hw(Math.max(0, t - half)) + bulge * d;
    poly([cx - b, yAt(t - half), cx + b, yAt(t - half), cx + a, yAt(t + half), cx - a, yAt(t + half)]).fill(color);
  };
  const lip = (color: number, thick = 0.06): void => ring(thick / 2, thick, color);

  switch (kind) {
    case 'standard':
      section(0, 1, PALETTE.bellDark);
      tubes(11, PALETTE.bellTube, 0.012);
      ring(0.32, 0.04, PALETTE.bellRing);
      ring(0.66, 0.05, PALETTE.bellRing);
      ring(0.95, 0.1, PALETTE.metalMid);
      lip(PALETTE.lipHot);
      break;
    case 'vacuum':
      // Dark regeneratively cooled upper part, a bolted joint, and a silver radiatively cooled extension below.
      section(0.58, 1, PALETTE.bellDark);
      tubes(9, PALETTE.bellTube, 0.008, 0.58, 1);
      section(0, 0.58, PALETTE.nozzleSilver);
      if (lod(2)) for (const t of [0.12, 0.24, 0.36, 0.48]) ring(t, 0.008, shade(PALETTE.nozzleSilver, 0.82));
      ring(0.58, 0.035, PALETTE.metalMid, 0.006);
      ring(0.8, 0.03, PALETTE.bellRing);
      lip(PALETTE.lipLight, 0.025);
      break;
    case 'lander':
      // A straight ceramic cone with a dark throat collar.
      section(0, 1, PALETTE.nozzleCeramic);
      ring(0.88, 0.24, PALETTE.metalBlack);
      ring(0.5, 0.05, shade(PALETTE.nozzleCeramic, 0.78));
      if (lod(2)) ring(0.25, 0.03, shade(PALETTE.nozzleCeramic, 0.86));
      lip(shade(PALETTE.nozzleCeramic, 0.72), 0.07);
      break;
    case 'heavy':
      section(0, 1, PALETTE.bellDark);
      tubes(15, PALETTE.bellTube, 0.008);
      ring(0.22, 0.03, PALETTE.bellRing);
      // The turbine exhaust manifold girdling the nozzle.
      ring(0.55, 0.1, PALETTE.metalDark, 0.03);
      ring(0.55, 0.03, PALETTE.metalMid, 0.032);
      ring(0.84, 0.03, PALETTE.bellRing);
      ring(0.96, 0.08, PALETTE.metalMid);
      lip(PALETTE.lipHot, 0.04);
      break;
    case 'nuclear':
      section(0, 1, PALETTE.bellDark);
      tubes(7, PALETTE.bellTube, 0.012);
      for (const t of [0.3, 0.55, 0.8]) ring(t, 0.04, PALETTE.copper);
      lip(PALETTE.lipHot, 0.07);
      break;
    case 'ion': {
      // The grid face: a silver plate, a darker grid of holes, a cyan rim at the exit.
      section(0, 1, PALETTE.nozzleSilver);
      ring(0.85, 0.3, PALETTE.metalMid);
      if (lod(1)) {
        const rows = 3;
        for (let r = 0; r < rows; r += 1) {
          const ty = yAt(0.15 + r * 0.2);
          const n = 9;
          for (let k = 0; k < n; k += 1) {
            const theta = -Math.PI / 2 + (Math.PI * (k + 0.5 + (r % 2) * 0.5)) / (n + 0.5);
            const c = Math.cos(theta);
            if (c < 0.15) continue;
            const [px, py] = turn(cx + hw(0.5) * 0.96 * Math.sin(theta), ty);
            g.ellipse(px, py, d * 0.018 * c, length * 0.06).fill(PALETTE.metalDark);
          }
        }
      }
      lip(PALETTE.accentCyan, 0.08);
      break;
    }
    case 'resisto':
      section(0, 1, PALETTE.nozzleSilver);
      ring(0.5, 0.08, shade(PALETTE.nozzleSilver, 0.75));
      lip(PALETTE.copper, 0.1);
      break;
    case 'solid':
      section(0, 1, PALETTE.bellDark);
      ring(0.5, 0.06, PALETTE.bellRing);
      // The ablative liner shows as a pale lip.
      lip(PALETTE.nozzleCeramic, 0.12);
      break;
    case 'fusion':
      // Open magnetic nozzle: charcoal flux shroud, structural tie-bars, copper field coils and a cyan plasma lip.
      section(0, 1, PALETTE.metalDark);
      tubes(9, PALETTE.metalMid, 0.01);
      for (const t of [0.24, 0.56, 0.84]) {
        ring(t, 0.08, PALETTE.metalBlack, 0.014);
        ring(t, 0.038, PALETTE.copper, 0.016);
      }
      ring(0.4, 0.022, PALETTE.accentCyan, 0.004);
      ring(0.96, 0.08, PALETTE.metalMid);
      lip(PALETTE.accentCyan, 0.055);
      break;
    case 'torch':
      // Massive heavy magnetic torch bell: dark upper choke, silver-ribbed lower shroud, wide field rings with cyan glow.
      section(0.62, 1, PALETTE.metalBlack);
      section(0, 0.62, PALETTE.bellDark);
      tubes(15, PALETTE.nozzleSilver, 0.008);
      for (const t of [0.22, 0.52, 0.8]) {
        ring(t, 0.09, PALETTE.metalDark, 0.018);
        ring(t, 0.032, PALETTE.accentCyan, 0.02);
      }
      ring(0.62, 0.05, PALETTE.copper, 0.012);
      ring(0.96, 0.08, PALETTE.metalMid);
      lip(PALETTE.lipLight, 0.045);
      break;
    case 'catalyzed':
      // A fusion bell with an amber injector ring near its throat.
      section(0, 1, PALETTE.metalDark);
      tubes(11, PALETTE.metalMid, 0.009);
      for (const t of [0.3, 0.62]) {
        ring(t, 0.07, PALETTE.metalBlack, 0.012);
        ring(t, 0.034, PALETTE.copper, 0.014);
      }
      ring(0.86, 0.05, PALETTE.accentAmber, 0.01);
      ring(0.96, 0.08, PALETTE.metalMid);
      lip(PALETTE.accentCyan, 0.05);
      break;
    case 'beamCore':
      // The open magnetic nozzle: a spare frame of tie-bars between blue field coils, mostly empty (the field does the work).
      section(0.75, 1, PALETTE.metalBlack);
      section(0, 0.75, { color: PALETTE.metalBlack, alpha: 0.35 });
      tubes(7, PALETTE.metalMid, 0.007);
      for (const t of [0.12, 0.36, 0.6, 0.8]) {
        ring(t, 0.05, PALETTE.metalDark, 0.016);
        ring(t, 0.022, PALETTE.accentBlue, 0.018);
      }
      ring(0.96, 0.08, PALETTE.metalMid);
      lip(PALETTE.accentBlue, 0.03);
      break;
  }
}
