import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../../sim/math/vec2';

/**
 * Mach and aero effects (2026-12-01), drawing only, from the vessel's outline placed in the world (as the re-entry flames):
 * - a **vapor cone** around Mach 1 in thick air: a white shell flaring back from the widest part of the vessel;
 * - **shock lines** when supersonic: two faint lines from the nose at the Mach angle (asin 1/M), sweeping back as it speeds up;
 * - **speed streaks** at high dynamic pressure: thin white lines trailing off the sides.
 * Each has a strength from 0 to 1 that the caller eases over time, so nothing pops in.
 */

export interface AeroPose {
  /** The outline in world metres (relative to the camera focus). */
  readonly outline: readonly Vec2[];
  /** Unit vector of the motion through the air. */
  readonly flow: Vec2;
  readonly mach: number;
  readonly sizeM: number;
  readonly timeS: number;
  readonly flicker: boolean;
  readonly seed: number;
  /** Eased strengths, 0–1. */
  readonly vapor: number;
  readonly shock: number;
  readonly streaks: number;
}

/** How strong each effect wants to be, before easing: from Mach number, dynamic pressure (Pa) and air pressure (fraction of sea level). */
export function aeroTargets(mach: number, dynamicPressurePa: number, pressureFraction: number, reentry: number): { vapor: number; shock: number; streaks: number } {
  // Condensation needs thick, damp air: strongest low down, gone above about a tenth of sea-level pressure.
  const thick = Math.min(1, Math.max(0, (pressureFraction - 0.05) / 0.35));
  const vapor = thick * Math.exp(-(((mach - 1.0) / 0.09) ** 2));
  const shock = Math.min(1, Math.max(0, (mach - 1.15) / 0.5)) * Math.min(1, dynamicPressurePa / 6000) * (1 - reentry);
  const streaks = Math.min(1, Math.max(0, (dynamicPressurePa - 6000) / 30000)) * (1 - reentry * 0.8);
  return { vapor, shock, streaks };
}

export function drawAero(g: Graphics, pose: AeroPose): void {
  const { outline, flow, sizeM } = pose;
  if (outline.length < 3 || pose.vapor + pose.shock + pose.streaks < 0.005) return;
  const side = { x: -flow.y, y: flow.x };
  const along = outline.map((p) => p.x * flow.x + p.y * flow.y);
  const across = outline.map((p) => p.x * side.x + p.y * side.y);
  const centreAcross = across.reduce((sum, value) => sum + value, 0) / across.length;
  const front = outline[along.indexOf(Math.max(...along))]!;
  // The widest points to each side of the flow.
  const leftAt = across.indexOf(Math.max(...across));
  const rightAt = across.indexOf(Math.min(...across));
  const left = outline[leftAt]!;
  const right = outline[rightAt]!;
  const halfWidth = Math.max(0.3, (across[leftAt]! - across[rightAt]!) / 2);
  const wave = (rate: number, phase: number): number => (pose.flicker ? 0.5 + 0.5 * Math.sin(pose.timeS * rate + phase + pose.seed) : 0.6);

  if (pose.vapor > 0.005) {
    // The cone: layered translucent shells, flaring back from the widest part; brightest at its leading rim.
    const length = sizeM * (0.9 + 0.5 * pose.vapor);
    for (const [grow, alpha] of [[1.0, 0.16], [0.75, 0.22], [0.5, 0.3]] as const) {
      const flare = halfWidth * (0.6 + 1.6 * grow);
      const back = length * grow;
      const lb = { x: left.x - flow.x * back + side.x * flare, y: left.y - flow.y * back + side.y * flare };
      const rb = { x: right.x - flow.x * back - side.x * flare, y: right.y - flow.y * back - side.y * flare };
      g.poly([left.x, left.y, lb.x, lb.y, rb.x, rb.y, right.x, right.y]).fill({ color: 0xf4f8ff, alpha: alpha * pose.vapor * (0.85 + 0.15 * wave(30, 0)) });
    }
    g.moveTo(left.x + side.x * 0.15, left.y + side.y * 0.15)
      .lineTo(right.x - side.x * 0.15, right.y - side.y * 0.15)
      .stroke({ width: Math.max(0.15, halfWidth * 0.18), color: 0xffffff, alpha: 0.5 * pose.vapor });
  }

  if (pose.shock > 0.005) {
    // The Mach cone, seen edge-on: two lines from the nose at asin(1/M) to the flow, swept back as the speed grows.
    const mu = Math.asin(Math.min(1, 1 / Math.max(1.0001, pose.mach)));
    const length = sizeM * 2.6;
    for (const sign of [1, -1]) {
      const dir = { x: -flow.x * Math.cos(mu) + sign * side.x * Math.sin(mu), y: -flow.y * Math.cos(mu) + sign * side.y * Math.sin(mu) };
      for (const [offset, alpha] of [[0, 0.32], [0.35, 0.16]] as const) {
        const start = { x: front.x - flow.x * offset * sizeM * 0.4, y: front.y - flow.y * offset * sizeM * 0.4 };
        g.moveTo(start.x, start.y)
          .lineTo(start.x + dir.x * length, start.y + dir.y * length)
          .stroke({ width: Math.max(0.08, sizeM * 0.025), color: 0xdfe8ff, alpha: alpha * pose.shock * (0.8 + 0.2 * wave(17, offset * 5)) });
      }
    }
  }

  if (pose.streaks > 0.005) {
    // Thin streaks trailing from points along each side, of uneven, flickering length.
    const count = 6;
    for (let i = 0; i < outline.length; i += Math.max(1, Math.floor(outline.length / count))) {
      const p = outline[i]!;
      const sideOut = across[i]! - centreAcross;
      if (Math.abs(sideOut) < halfWidth * 0.6) continue;
      const length = sizeM * (0.6 + 1.6 * pose.streaks) * (0.6 + 0.6 * wave(11 + i, i * 2.1));
      g.moveTo(p.x, p.y)
        .lineTo(p.x - flow.x * length + side.x * Math.sign(sideOut) * length * 0.04, p.y - flow.y * length + side.y * Math.sign(sideOut) * length * 0.04)
        .stroke({ width: Math.max(0.05, sizeM * 0.018), color: 0xffffff, alpha: 0.35 * pose.streaks });
    }
  }
}
