import type { VesselState } from '../sim/world/state';

/** Seconds a solar array or radiator takes to unfold or fold (drawing only). */
export const PANELS_MOVE_S = 3;

/**
 * Steps of the drawn unfolding over one move. 2026-12-12 (the user: smoother radiator and solar animations): was 20, which redrew the
 * part only about 7 times a second; 240 steps over 3 s is 80 a second, so the drawing changes every frame at 60 fps.
 */
export const PANEL_STEPS = 240;

/** Eases a move in and out, so a panel starts and stops gently instead of jerking (0 → 0, 1 → 1). */
export const easeInOut = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** How far out each moving array or radiator is drawn, by part id; none for a vessel that never moved one. */
export function panelFractions(panels: VesselState['panels'], timeS: number): Record<string, number> | undefined {
  if (!panels) return undefined;
  const out: Record<string, number> = {};
  for (const [id, state] of Object.entries(panels)) {
    const progress = easeInOut((timeS - state.atS) / PANELS_MOVE_S);
    // Rounded to a step, so a resting panel keeps one value and the drawing is redone only while it moves.
    out[id] = Math.round((state.out ? progress : 1 - progress) * PANEL_STEPS) / PANEL_STEPS;
  }
  return out;
}
