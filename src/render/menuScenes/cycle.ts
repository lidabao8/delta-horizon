/**
 * The main menu's background scenes (2026-12-18): which scene shows at a moment, and how far the fade to the next has gone.
 * Each scene holds for `holdS`, then cross-fades into the next over `fadeS`; after the last comes the first again. Pure.
 */
export const SCENE_HOLD_S = 11;
export const SCENE_FADE_S = 3;

export interface CyclePoint {
  /** The scene showing (fading out while `mix` is above 0). */
  readonly current: number;
  /** The scene after it, fading in. */
  readonly next: number;
  /** 0 while the current scene holds; rises smoothly to 1 over the fade. */
  readonly mix: number;
  /** Seconds since the current scene began to fade in (it keeps moving while it fades out). */
  readonly sceneS: number;
}

/** Smoothstep, so a fade starts and ends gently. */
const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export function cycleAt(timeS: number, count: number, holdS = SCENE_HOLD_S, fadeS = SCENE_FADE_S): CyclePoint {
  if (count <= 1) return { current: 0, next: 0, mix: 0, sceneS: Math.max(0, timeS) };
  const slot = holdS + fadeS;
  const t = Math.max(0, timeS);
  const index = Math.floor(t / slot);
  const into = t - index * slot;
  const current = index % count;
  return { current, next: (current + 1) % count, mix: into <= holdS ? 0 : ease((into - holdS) / fadeS), sceneS: into + fadeS };
}
