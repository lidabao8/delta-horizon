import type { BrakingStart, ImpactTime } from '../../sim/world/flightPlanning';
import { formatClock, formatDistance } from '../format';

/** The impact and braking lines show only on the way down below this height ... */
export const DESCENT_LINES_BELOW_M = 20_000;
/** ... or when the ground is this close in time, so the HUD does not fill up in orbit. */
export const DESCENT_LINES_WITHIN_S = 180;

/** Whether the impact and braking lines are shown: descending towards the ground, low down or soon to hit. */
export function descentLinesShown(
  readouts: { readonly landed: boolean; readonly verticalSpeedMS: number; readonly altitudeM: number },
  impact: ImpactTime | null,
): boolean {
  if (readouts.landed || impact === null || readouts.verticalSpeedMS >= 0) return false;
  return readouts.altitudeM < DESCENT_LINES_BELOW_M || impact.inS < DESCENT_LINES_WITHIN_S;
}

/** "00:01:23", or "about 00:01:23" when drag is ignored. */
export function impactText(impact: ImpactTime): string {
  return impact.exact ? formatClock(impact.inS) : `about ${formatClock(impact.inS)}`;
}

/**
 * When to start braking: "00:00:12 · 2.31 km", "Now", "Now: too late", or why
 * there is no figure (no engine lit; or moving sideways too fast for the
 * vertical-fall figure to mean anything).
 */
export function brakingText(braking: BrakingStart | null, sideways = false): { text: string; warning: boolean } {
  if (sideways) return { text: 'Slow sideways speed first', warning: false };
  if (braking === null) return { text: 'No engine lit', warning: false };
  if (braking.late) return { text: 'Now: too late', warning: true };
  if (braking.inS < 1) return { text: 'Now', warning: true };
  return { text: `${formatClock(braking.inS)} · ${formatDistance(braking.altitudeM)}`, warning: false };
}
