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
   * and turns blue-white as it reaches full power (2026-12-12; its pulsing rings were taken out the same day at the user's ask).
   */
  readonly spool?: number;
  /** An electric (ion) thruster (2026-12-12): its beam of ionised xenon glows a faint blue, not like a chemical flame. */
  readonly electric?: boolean;
  /** 2026-12-17 (the user): the beam-core antimatter drive's exhaust is white, not the fusion blue. */
  readonly beamCore?: boolean;
  /**
   * 2026-12-13: a cut flame letting go of the nozzle, 0 attached to 1 gone (`plumeEase.ts`): its near end drifts down toward
   * the tail with a rounded end, the tail runs on a little, and it fades.
   */
  readonly detach?: number;
}

export interface PlumeColors {
  readonly outer: number;
  readonly core: number;
  readonly throat: number;
}

/** A fusion plume at the very start of its spool-up: a dim violet plasma. */
const SPOOL_START: PlumeColors = { outer: 0x7a4dff, core: 0xe6c8ff, throat: 0xf4e8ff };
const FUSION_FULL: PlumeColors = { outer: 0x4da6ff, core: 0xd8f3ff, throat: 0xffffff };
/** Ionised xenon: a pale blue glow, brightest at the grid. */
/** The beam-core drive at full power (2026-12-17): a white exhaust, the outer layer a touch greyer so the layers still read. */
export const BEAM_CORE_PLUME: PlumeColors = { outer: 0xe4e9f2, core: 0xffffff, throat: 0xffffff };
export const ELECTRIC_PLUME: PlumeColors = { outer: 0x3f78ff, core: 0x9cc2ff, throat: 0xdde9ff };

/**
 * Exhaust palette for chemical (orange-yellow) vs. fusion (blue-white) engines. A fusion engine still spooling up (`spool` below 1)
 * shifts from violet toward its blue-white.
 */
export function plumeColors(fusion = false, spool = 1, electric = false, beamCore = false): PlumeColors {
  if (electric && !fusion) return ELECTRIC_PLUME;
  if (!fusion) return { outer: PALETTE.plumeOuter, core: PALETTE.plumeCore, throat: 0xffffff };
  const full = beamCore ? BEAM_CORE_PLUME : FUSION_FULL;
  if (spool >= 1) return full;
  const t = Math.sqrt(Math.max(0, spool));
  return { outer: mixColor(SPOOL_START.outer, full.outer, t), core: mixColor(SPOOL_START.core, full.core, t), throat: mixColor(SPOOL_START.throat, full.throat, t) };
}

/** How unsteady a plume is while its fusion engine spools up: 1 just lit, 0 at full power or for any other engine. */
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
  const detach = Math.min(1, Math.max(0, plume.detach ?? 0));
  if (detach >= 1) return;
  const shape = plumeShape(plume.output, plume.vacuum, w);
  const fullLengthM = shape.lengthM * flicker * (1 + 0.35 * detach);
  // The flame stops at the ground and spreads out along it instead.
  const lengthM = Math.min(fullLengthM, Math.max(0.15, plume.clearanceM));
  const blocked = 1 - lengthM / fullLengthM;
  const bulgeM = shape.bulgeM * (1 + 1.2 * blocked);

  // The near end of a cut flame (m below the nozzle), the same for every layer, so the inner ones go first.
  const startM = detach * lengthM * 0.8;
  const fade = 1 - detach;
  const flame = (length: number, exit: number, bulge: number): number[] => {
    if (startM <= 0) {
      return [-exit / 2, 0, -bulge / 2, -length * 0.22, -bulge * 0.28, -length * 0.62, 0, -length, bulge * 0.28, -length * 0.62, bulge / 2, -length * 0.22, exit / 2, 0];
    }
    if (startM >= length * 0.92) return [];
    const y = (f: number): number => -(startM + (length - startM) * f);
    // Off the nozzle, the near end rounds into a cap as wide as the flame's body.
    const e = exit + (bulge * 0.7 - exit) * Math.min(1, detach * 2.5);
    return [
      -e / 2, y(0),
      -bulge / 2, y(0.22),
      -bulge * 0.28, y(0.62),
      0, y(1),
      bulge * 0.28, y(0.62),
      bulge / 2, y(0.22),
      e / 2, y(0),
      e * 0.3, y(0) + e * 0.32,
      -e * 0.3, y(0) + e * 0.32,
    ];
  };
  const fill = (g2: Graphics, points: number[], color: number, alpha: number): void => {
    if (points.length > 0 && alpha * fade > 0.005) g2.poly(points).fill({ color, alpha: alpha * fade });
  };

  const colors = plumeColors(plume.fusion, plume.spool, plume.electric, plume.beamCore);

  fill(g, flame(lengthM, w, bulgeM), colors.outer, shape.outerAlpha);
  fill(g, flame(lengthM * 0.62, w * 0.7, bulgeM * 0.55), colors.outer, 0.75);
  fill(g, flame(lengthM * 0.34, w * 0.45, bulgeM * 0.3), colors.core, 0.95);
  // Milestone LF: a white-hot throat just below the nozzle.
  fill(g, flame(lengthM * 0.14, w * 0.6, bulgeM * 0.22), colors.throat, 0.9);

  if (plume.diamonds && blocked === 0 && detach === 0) {
    for (const diamond of shockDiamonds(plume.output, plume.vacuum, w, lengthM)) {
      g.poly([0, -diamond.y + w * 0.3, diamond.widthM, -diamond.y, 0, -diamond.y - w * 0.3, -diamond.widthM, -diamond.y]).fill({ color: colors.core, alpha: 0.55 });
    }
  }

  if (blocked > 0) {
    const spreadM = w * (1.2 + 5 * blocked) * flicker;
    g.ellipse(0, -lengthM, spreadM, w * 0.3).fill({ color: colors.outer, alpha: 0.45 * fade });
    g.ellipse(0, -lengthM, spreadM * 0.5, w * 0.16).fill({ color: colors.core, alpha: 0.7 * fade });
  }
}
