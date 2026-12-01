/**
 * Mach and aero effects (2026-12-01): how strong each wants to be (a vapor shell around Mach 1 in thick air, a shock envelope when
 * supersonic, rays at high dynamic pressure). They are drawn in `flowFx.ts`; the caller eases each strength over time.
 */

/** How strong each effect wants to be, before easing: from Mach number, dynamic pressure (Pa) and air pressure (fraction of sea level). */
export function aeroTargets(mach: number, dynamicPressurePa: number, pressureFraction: number, reentry: number): { vapor: number; shock: number; streaks: number } {
  // Condensation needs thick, damp air: strongest low down, gone above about a tenth of sea-level pressure.
  const thick = Math.min(1, Math.max(0, (pressureFraction - 0.05) / 0.35));
  const vapor = thick * Math.exp(-(((mach - 1.0) / 0.09) ** 2));
  const shock = Math.min(1, Math.max(0, (mach - 1.15) / 0.5)) * Math.min(1, dynamicPressurePa / 6000) * (1 - reentry);
  const streaks = Math.min(1, Math.max(0, (dynamicPressurePa - 6000) / 30000)) * (1 - reentry * 0.8);
  return { vapor, shock, streaks };
}
