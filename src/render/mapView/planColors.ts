/**
 * One color per flight plan step (2026-12-18, the user: "make each step a different color when planning a burn"), used on the map's
 * path and in the plan window's rows. The first is the path's own orange; the rest are spread round the hues, bright on the dark map.
 */
export const PLAN_STEP_COLORS: readonly number[] = [0xff8c32, 0x4ac8ff, 0x7ee05a, 0xff5ac8, 0xffe14a, 0xa98bff, 0x3ff0c0, 0xff6a5a];

export const planStepColor = (step: number): number => PLAN_STEP_COLORS[((step % PLAN_STEP_COLORS.length) + PLAN_STEP_COLORS.length) % PLAN_STEP_COLORS.length]!;

/** The same color as CSS ("#ff8c32"). */
export const planStepCss = (step: number): string => `#${planStepColor(step).toString(16).padStart(6, '0')}`;
