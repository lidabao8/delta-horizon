/**
 * Mach and aero effects (2026-12-01): how strong each wants to be (a vapor shell around Mach 1 in thick air, a shock envelope when
 * supersonic, rays at high dynamic pressure). They are drawn in `flowFx.ts`; the caller eases each strength over time.
 */

/** How strong each effect wants to be, before easing: from Mach number, dynamic pressure (Pa) and air pressure (fraction of sea level). */
export function aeroTargets(mach: number, dynamicPressurePa: number, pressureFraction: number, reentry: number): { vapor: number; shock: number; streaks: number } {
  // Condensation needs thick, damp air: strongest low down, gone above about a tenth of sea-level pressure.
  const thick = Math.min(1, Math.max(0, (pressureFraction - 0.05) / 0.35));
  const vapor = thick * Math.exp(-(((mach - 1.0) / 0.09) ** 2));
  // The shock (2026-12-17): full from about Mach 1.45 once the air gives a few kPa of dynamic pressure; smooth ramps, so it never
  // switches on in a step. Re-entry plasma dims it but doesn't hide it. Sixth round: it fades away as the air thins (`airFade`).
  const air = airFade(pressureFraction);
  const shock = smoothstep01((mach - 1.05) / 0.4) * smoothstep01(Math.sqrt(Math.max(0, dynamicPressurePa) / 3000)) * (1 - 0.6 * reentry) * air;
  const streaks = Math.min(1, Math.max(0, (dynamicPressurePa - 6000) / 30000)) * (1 - reentry * 0.8) * air;
  return { vapor, shock, streaks };
}

/**
 * How much of the Mach effects the air can show, 0..1, from its pressure as a fraction of sea level (2026-12-17, sixth round: the
 * user asked that the effects fade away as the atmosphere thins). Smooth all the way: about 0.99 at half of sea level, 0.86 at
 * 0.16, 0.46 at 0.05, 0.12 at 0.01, nothing in vacuum.
 */
export function airFade(pressureFraction: number): number {
  return 1 - Math.exp(-Math.max(0, pressureFraction) / AIR_FADE_FRACTION);
}

/** The air pressure (fraction of sea level) at which the Mach effects show at about 63%. */
export const AIR_FADE_FRACTION = 0.08;

/** 0 at or below 0, 1 at or above 1, smooth (no corner) between. */
function smoothstep01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * The dynamic pressure (Pa) at which the air carries about 63% of a hot hull's re-entry glow (`reentryTarget`). Sixth round
 * (2026-12-17): 1 kPa (was 25 Pa), so the glow fades gradually as the air thins on the way up, not only at the very top.
 */
export const PLASMA_AIR_PA = 1000;

/**
 * How strong the re-entry plasma wants to be, before easing: the ram heating of thick air at high speed, or the heat already in
 * the hull, whichever is more, faded in by speed through the air (600 to 1,100 m/s). 2026-12-17: the hull's heat only lights the
 * air there is: it is scaled by `1 − exp(−q / PLASMA_AIR_PA)`, so above the atmosphere a hull still hot from the climb draws no
 * plasma, and the glow goes smoothly as the air thins (the air itself fades to nothing at the top, `topFade`).
 */
export function reentryTarget(heatGlow: number, pressureFraction: number, airSpeedMS: number, dynamicPressurePa: number): number {
  const ram = Math.min(1, Math.sqrt(Math.max(0, pressureFraction)) * 5 * Math.max(0, (airSpeedMS - 700) / 1500) ** 2);
  const air = 1 - Math.exp(-Math.max(0, dynamicPressurePa) / PLASMA_AIR_PA);
  const fromHeat = Math.max(0, (heatGlow - 0.1) / 0.6) * air;
  return Math.min(1, Math.max(ram, fromHeat)) * smoothstep01((airSpeedMS - 600) / 500);
}
