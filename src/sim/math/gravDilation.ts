/**
 * Milestone T: the clock rate near a compact body (Lantern, the Maw), `docs/milestone-t.md` section 1.3. A clock at distance r
 * from a body of mass μ/G, moving with proper velocity u (m/s) on the spot, runs at
 *
 *   dτ/dt = √(1 − r_s/r) / γ,   r_s = 2μ/c²,   γ = √(1 + u²/c²)
 *
 * (the Schwarzschild factor for a clock held at r, times R's speed factor). It is used only inside the sphere of a body flagged
 * `compact`; everywhere else the clocks are R's, unchanged.
 */
import { SPEED_OF_LIGHT_MS } from './units';

const C2 = SPEED_OF_LIGHT_MS * SPEED_OF_LIGHT_MS;

/** The Schwarzschild radius r_s = 2μ/c² (m) of a body with gravitational parameter μ (m³/s²). */
export const schwarzschildRadiusM = (mu: number): number => (2 * mu) / C2;

/**
 * 1 − dτ/dt near a compact body: how fast the clock falls behind, per second of home time, at `radiusM` from the centre with proper
 * speed `properSpeedMS`. It is 1 at or inside r_s (the clock stops) and keeps its precision far out, where both parts are tiny:
 * with a = √(1 − x) and b = 1/√(1 + y), 1 − ab = (1 − a) + a(1 − b), each written without cancellation.
 */
export function compactLagRate(radiusM: number, properSpeedMS: number, schwarzschildM: number): number {
  const x = schwarzschildM / radiusM;
  if (!(x < 1)) return 1;
  const y = (properSpeedMS * properSpeedMS) / C2;
  const a = Math.sqrt(1 - x);
  const oneMinusA = x / (1 + a);
  const rootY = Math.sqrt(1 + y);
  const oneMinusB = y / ((1 + rootY) * rootY);
  return Math.min(1, oneMinusA + a * oneMinusB);
}

/** dτ/dt near a compact body (0 at or inside r_s). */
export const compactClockRate = (radiusM: number, properSpeedMS: number, schwarzschildM: number): number =>
  1 - compactLagRate(radiusM, properSpeedMS, schwarzschildM);

/** The real speed (m/s) of a proper speed u: u/√(1 + u²/c²), always below c. */
export const speedOfProperMS = (properSpeedMS: number): number => properSpeedMS / Math.sqrt(1 + (properSpeedMS * properSpeedMS) / C2);

/** The proper speed γv (m/s) of a real speed below c. */
export const properOfSpeedMS = (speedMS: number): number => {
  const beta2 = (speedMS * speedMS) / C2;
  return beta2 >= 1 ? Infinity : speedMS / Math.sqrt(1 - beta2);
};
