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

/**
 * Draws the aero effects (2026-12-01, second pass: soft, no hard lines) from overlapping round blobs on a blurred layer:
 * - the vapor cone is a pale, billowing cloud shell flaring back from the widest part, densest at its front rim;
 * - the shock is a faint glowing front along the Mach angle, brightest at the nose, fading out along its length;
 * - the speed streaks are thin wisps of blobs trailing off the sides, wavering and thinning out.
 */
export function drawAero(g: Graphics, pose: AeroPose): void {
  const { outline, flow, sizeM } = pose;
  if (outline.length < 3 || pose.vapor + pose.shock + pose.streaks < 0.005) return;
  const side = { x: -flow.y, y: flow.x };
  const along = outline.map((p) => p.x * flow.x + p.y * flow.y);
  const across = outline.map((p) => p.x * side.x + p.y * side.y);
  const centreAcross = across.reduce((sum, value) => sum + value, 0) / across.length;
  const front = outline[along.indexOf(Math.max(...along))]!;
  const leftAt = across.indexOf(Math.max(...across));
  const rightAt = across.indexOf(Math.min(...across));
  const left = outline[leftAt]!;
  const right = outline[rightAt]!;
  const halfWidth = Math.max(0.3, (across[leftAt]! - across[rightAt]!) / 2);
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const wave = (rate: number, phase: number): number => (pose.flicker ? Math.sin(pose.timeS * rate + phase + pose.seed) : 0);
  // A cheap repeatable jitter per blob, so the cloud is lumpy but steady from frame to frame.
  const jitter = (n: number): number => {
    const v = Math.sin(n * 12.9898 + pose.seed * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };

  if (pose.vapor > 0.005) {
    // The cloud shell: rings of blobs from the widest part flaring back, each ring larger, fainter and puffier.
    const length = sizeM * (0.7 + 0.5 * pose.vapor);
    const rings = 7;
    const perRing = 9;
    for (let ring = 0; ring < rings; ring += 1) {
      const t = ring / (rings - 1);
      const back = length * t;
      const flare = halfWidth * (1.05 + 1.3 * t);
      for (let k = 0; k < perRing; k += 1) {
        // Across the shell from one edge to the other (seen edge-on it is a band), heavier at the edges.
        const u = (k / (perRing - 1)) * 2 - 1;
        const edge = Math.abs(u) ** 0.6 * Math.sign(u);
        const x = mid.x - flow.x * back + side.x * flare * edge;
        const y = mid.y - flow.y * back + side.y * flare * edge;
        const r = sizeM * (0.08 + 0.14 * t) * (0.8 + 0.5 * jitter(ring * 31 + k)) * (1 + 0.08 * wave(7, ring + k));
        const alpha = 0.34 * pose.vapor * (1 - t) ** 0.9 * (0.55 + 0.45 * Math.abs(u));
        g.circle(x, y, r).fill({ color: 0xf6f9ff, alpha });
      }
    }
  }

  if (pose.shock > 0.005) {
    // The shock front seen edge-on: a soft luminous band along asin(1/M) from the nose, fading with distance.
    const mu = Math.asin(Math.min(1, 1 / Math.max(1.0001, pose.mach)));
    const length = sizeM * 2.4;
    g.circle(front.x + flow.x * sizeM * 0.05, front.y + flow.y * sizeM * 0.05, sizeM * 0.22).fill({ color: 0xe8f0ff, alpha: 0.3 * pose.shock });
    for (const sign of [1, -1]) {
      const dir = { x: -flow.x * Math.cos(mu) + sign * side.x * Math.sin(mu), y: -flow.y * Math.cos(mu) + sign * side.y * Math.sin(mu) };
      const steps = 16;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const x = front.x + dir.x * length * t;
        const y = front.y + dir.y * length * t;
        g.circle(x, y, sizeM * (0.07 + 0.07 * t)).fill({ color: 0xdfe8ff, alpha: 0.26 * pose.shock * (1 - t) ** 1.2 * (0.85 + 0.15 * wave(13, t * 6)) });
      }
    }
  }

  if (pose.streaks > 0.005) {
    // Wisps: from points along each side, small blobs trailing back on a wavering line, thinning and fading.
    const count = 8;
    for (let i = 0; i < outline.length; i += Math.max(1, Math.floor(outline.length / count))) {
      const p = outline[i]!;
      const sideOut = across[i]! - centreAcross;
      if (Math.abs(sideOut) < halfWidth * 0.55) continue;
      const out = Math.sign(sideOut);
      const length = sizeM * (0.7 + 1.8 * pose.streaks) * (0.7 + 0.5 * jitter(i));
      const steps = 12;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const drift = length * 0.05 * t + sizeM * 0.04 * wave(6 + i, t * 7) * t;
        const x = p.x - flow.x * length * t + side.x * out * drift;
        const y = p.y - flow.y * length * t + side.y * out * drift;
        g.circle(x, y, sizeM * 0.055 * (1 - 0.5 * t)).fill({ color: 0xffffff, alpha: 0.38 * pose.streaks * (1 - t) });
      }
    }
  }
}
