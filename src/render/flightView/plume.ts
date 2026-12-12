import type { Graphics } from 'pixi.js';
import { PALETTE, mixColor } from '../palette';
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
  /**
   * How far a fusion engine has spooled up, 0 to 1 (absent: fully spooled). While below 1 the plume starts violet and unsteady,
   * with bright confinement rings pulsing at the nozzle, and turns blue-white as it reaches full power (2026-12-12).
   */
  readonly spool?: number;
}

export interface PlumeColors {
  readonly outer: number;
  readonly core: number;
  readonly throat: number;
}

/** A fusion plume at the very start of its spool-up: a dim violet plasma. */
const SPOOL_START: PlumeColors = { outer: 0x7a4dff, core: 0xe6c8ff, throat: 0xf4e8ff };
const FUSION_FULL: PlumeColors = { outer: 0x4da6ff, core: 0xd8f3ff, throat: 0xffffff };

/**
 * Exhaust palette for chemical (orange-yellow) vs. fusion (blue-white) engines. A fusion engine still spooling up (`spool` below 1)
 * shifts from violet toward its blue-white.
 */
export function plumeColors(fusion = false, spool = 1): PlumeColors {
  if (!fusion) return { outer: PALETTE.plumeOuter, core: PALETTE.plumeCore, throat: 0xffffff };
  if (spool >= 1) return FUSION_FULL;
  const t = Math.sqrt(Math.max(0, spool));
  return { outer: mixColor(SPOOL_START.outer, FUSION_FULL.outer, t), core: mixColor(SPOOL_START.core, FUSION_FULL.core, t), throat: mixColor(SPOOL_START.throat, FUSION_FULL.throat, t) };
}

/** How unsteady and ringed a plume is while its fusion engine spools up: 1 just lit, 0 at full power or for any other engine. */
export const spoolEffect = (plume: Pick<PlumeState, 'fusion' | 'spool'>): number =>
  plume.fusion && plume.spool !== undefined && plume.spool < 1 ? 1 - Math.max(0, plume.spool) : 0;

/**
 * Draws the exhaust plume below the nozzle, which is at the origin with the
 * flame running down −y. It grows with engine output and widens in thin air.
 */
export function drawPlume(g: Graphics, plume: PlumeState): void {
  g.clear();
  if (plume.output <= 0 || plume.nozzleWidthM <= 0) return;

  const spooling = spoolEffect(plume);
  const flicker = !plume.flicker
    ? 1
    : 1 +
      0.05 * Math.sin(plume.timeS * 71) +
      0.04 * Math.sin(plume.timeS * 113 + 1.3) +
      0.03 * Math.sin(plume.timeS * 37 + 4) +
      // A spooling fusion plume surges and sputters as the plasma settles.
      spooling * (0.12 * Math.sin(plume.timeS * 23) + 0.08 * Math.sin(plume.timeS * 59 + 2.1));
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

  const colors = plumeColors(plume.fusion, plume.spool);

  g.poly(flame(lengthM, w, bulgeM)).fill({ color: colors.outer, alpha: shape.outerAlpha });
  g.poly(flame(lengthM * 0.62, w * 0.7, bulgeM * 0.55)).fill({ color: colors.outer, alpha: 0.75 });
  g.poly(flame(lengthM * 0.34, w * 0.45, bulgeM * 0.3)).fill({ color: colors.core, alpha: 0.95 });
  // Milestone LF: a white-hot throat just below the nozzle.
  g.poly(flame(lengthM * 0.14, w * 0.6, bulgeM * 0.22)).fill({ color: colors.throat, alpha: 0.9 });

  // Spool-up: bright confinement rings at the nozzle, pulsing and moving down the flame, fading out as the engine reaches full power.
  if (spooling > 0) {
    const rings = 3;
    for (let k = 0; k < rings; k += 1) {
      const phase = (plume.timeS * 1.6 + k / rings) % 1;
      const y = -Math.min(lengthM * 0.5, w * (0.25 + 1.6 * phase));
      const pulse = plume.flicker ? 0.6 + 0.4 * Math.sin(plume.timeS * 9 + k * 2.1) : 0.8;
      const alpha = spooling * pulse * (1 - phase) * 0.85;
      if (alpha <= 0.02) continue;
      g.ellipse(0, y, w * (0.55 + 0.25 * phase), w * 0.09).fill({ color: colors.throat, alpha });
    }
  }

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
