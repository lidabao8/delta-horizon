/**
 * Mach and aero effects (2026-12-01): how strong each wants to be (a vapor shell around Mach 1 in thick air, a shock envelope when
 * supersonic, rays at high dynamic pressure). They are drawn in `flowFx.ts`; the caller eases each strength over time.
 */

/** How strong each effect wants to be, before easing: from Mach number, dynamic pressure (Pa) and air pressure (fraction of sea level). */
export function aeroTargets(mach: number, dynamicPressurePa: number, pressureFraction: number, reentry: number): { vapor: number; shock: number; streaks: number } {
  // Condensation needs thick, damp air: strongest low down, gone above about a tenth of sea-level pressure.
  const thick = Math.min(1, Math.max(0, (pressureFraction - 0.05) / 0.35));
  const vapor = thick * Math.exp(-(((mach - 1.0) / 0.09) ** 2));
  // The shock (2026-12-17): full from about Mach 1.45 once the air gives a few kPa of dynamic pressure, so it shows in thin air
  // high up too; smooth ramps, so it never switches on in a step. Re-entry plasma dims it but doesn't hide it.
  const shock = smoothstep01((mach - 1.05) / 0.4) * smoothstep01(Math.sqrt(Math.max(0, dynamicPressurePa) / 3000)) * (1 - 0.6 * reentry);
  const streaks = Math.min(1, Math.max(0, (dynamicPressurePa - 6000) / 30000)) * (1 - reentry * 0.8);
  return { vapor, shock, streaks };
}

/** 0 at or below 0, 1 at or above 1, smooth (no corner) between. */
function smoothstep01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}
