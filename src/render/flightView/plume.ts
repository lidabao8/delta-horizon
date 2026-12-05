import type { Graphics } from 'pixi.js';
import { PALETTE } from '../palette';
import { plumeShape, shockDiamonds } from '../effects/exhaust';

export interface PlumeState {
  /** Throttle times thrust limit, 0–1. */
  readonly output: number;
  /** 0 at sea-level pressure, 1 in vacuum. The plume spreads as the air thins. */
  readonly vacuum: number;
  /** Width of the nozzle exit (m). */
  readonly nozzleWidthM: number;
  /** Seconds, for the flicker. */
  readonly timeS: number;
  /** Distance from the nozzle to the ground along the plume (m). Infinity when the ground is far away. */
  readonly clearanceM: number;
  /** False holds the flame steady, for players who asked for less flashing. */
  readonly flicker: boolean;
  /** Bright shock diamonds in a strong plume in thick air (high quality only). */
  readonly diamonds?: boolean;
  /** Fusion exhaust: draws a blue-white plasma plume instead of a chemical flame. */
  readonly fusion?: boolean;
}

export interface PlumeColors {
  readonly outer: number;
  readonly core: number;
  readonly throat: number;
}

/** Exhaust palette for chemical (orange-yellow) vs. fusion (blue-white) engines. */
export function plumeColors(fusion = false): PlumeColors {
  return fusion
    ? { outer: 0x4da6ff, core: 0xd8f3ff, throat: 0xffffff }
    : { outer: PALETTE.plumeOuter, core: PALETTE.plumeCore, throat: 0xffffff };
}

/**
 * Draws the exhaust plume below the nozzle, which is at the origin with the
 * flame running down −y. It grows with engine output and widens in thin air.
 */
export function drawPlume(g: Graphics, plume: PlumeState): void {
  g.clear();
  if (plume.output <= 0 || plume.nozzleWidthM <= 0) return;

  const flicker = !plume.flicker
    ? 1
    : 1 + 0.05 * Math.sin(plume.timeS * 71) + 0.04 * Math.sin(plume.timeS * 113 + 1.3) + 0.03 * Math.sin(plume.timeS * 37 + 4);
  const w = plume.nozzleWidthM;
  const shape = plumeShape(plume.output, plume.vacuum, w);
  const fullLengthM = shape.lengthM * flicker;
  // The flame stops at the ground and spreads out along it instead.
  const lengthM = Math.min(fullLengthM, Math.max(0.15, plume.clearanceM));
  const blocked = 1 - lengthM / fullLengthM;
  const bulgeM = shape.bulgeM * (1 + 1.2 * blocked);

  const flame = (length: number, exit: number, bulge: number): number[] => [
    -exit / 2,
    0,
    -bulge / 2,
    -length * 0.22,
    -bulge * 0.28,
    -length * 0.62,
    0,
    -length,
    bulge * 0.28,
    -length * 0.62,
    bulge / 2,
    -length * 0.22,
    exit / 2,
    0,
  ];

  const colors = plumeColors(plume.fusion);

  g.poly(flame(lengthM, w, bulgeM)).fill({ color: colors.outer, alpha: shape.outerAlpha });
  g.poly(flame(lengthM * 0.62, w * 0.7, bulgeM * 0.55)).fill({ color: colors.outer, alpha: 0.75 });
  g.poly(flame(lengthM * 0.34, w * 0.45, bulgeM * 0.3)).fill({ color: colors.core, alpha: 0.95 });
  // Milestone LF: a white-hot throat just below the nozzle.
  g.poly(flame(lengthM * 0.14, w * 0.6, bulgeM * 0.22)).fill({ color: colors.throat, alpha: 0.9 });

  if (plume.diamonds && blocked === 0) {
    for (const diamond of shockDiamonds(plume.output, plume.vacuum, w, lengthM)) {
      g.poly([0, -diamond.y + w * 0.3, diamond.widthM, -diamond.y, 0, -diamond.y - w * 0.3, -diamond.widthM, -diamond.y]).fill({ color: colors.core, alpha: 0.55 });
    }
  }

  if (blocked > 0) {
    const spreadM = w * (1.2 + 5 * blocked) * flicker;
    g.ellipse(0, -lengthM, spreadM, w * 0.3).fill({ color: colors.outer, alpha: 0.45 });
    g.ellipse(0, -lengthM, spreadM * 0.5, w * 0.16).fill({ color: colors.core, alpha: 0.7 });
  }
}
