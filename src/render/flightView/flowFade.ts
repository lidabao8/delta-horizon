import type { Vec2 } from '../../sim/math/vec2';

/** Approximate time for full-strength flow effects to fade out after leaving the atmosphere (seconds). */
export const FLOW_FADE_OUT_S = 1.0;

/** Exponential rise time constant when aero/re-entry targets increase (seconds). */
export const FLOW_RISE_TAU_S = 0.12;

/** Exponential decay time constant when aero/re-entry targets drop (~1 s from 1 to cutoff). */
export const FLOW_FALL_TAU_S = 0.2;

/** Visibility cutoff below which decaying effects snap cleanly to 0. */
export const FLOW_CUTOFF = 0.003;

/** Target or smoothed strengths for all flow effects on one vessel. */
export interface FlowStrengths {
  readonly reentry: number;
  readonly vapor: number;
  readonly shock: number;
  readonly streaks: number;
}

/** Smoothed draw-side flow state for one vessel at the current frame. */
export interface FlowFadeSample extends FlowStrengths {
  /** Last non-null flow direction seen for this vessel (kept while fading out after atmosphere exit). */
  readonly flow: Vec2 | null;
  /** Whether any effect is still above `FLOW_CUTOFF` and should be drawn. */
  readonly active: boolean;
}

interface VesselFlowState {
  reentry: number;
  vapor: number;
  shock: number;
  streaks: number;
  flow: Vec2 | null;
  lastTimeS: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function easeChannel(current: number, target: number, dtS: number): number {
  const goal = clamp01(target);
  if (dtS <= 0) return current;
  const tau = goal >= current ? FLOW_RISE_TAU_S : FLOW_FALL_TAU_S;
  const next = goal + (current - goal) * Math.exp(-dtS / tau);
  return goal <= FLOW_CUTOFF && next < FLOW_CUTOFF ? 0 : next;
}

/**
 * Draw-side tracker that smooths aero and re-entry effect strengths per vessel and fades them out
 * over about a second when leaving the atmosphere, without modifying sim state.
 */
export class FlowFadeTracker {
  private readonly vessels = new Map<string, VesselFlowState>();

  /**
   * Advances the smoothed strengths for `vesselId` toward `target` at `nowS` (seconds).
   * Pass `flow = null` once outside the atmosphere to keep the last valid flow vector while fading.
   */
  sample(vesselId: string, target: FlowStrengths, nowS: number, flow: Vec2 | null = null): FlowFadeSample {
    const prev = this.vessels.get(vesselId);
    if (!prev) {
      const state: VesselFlowState = {
        reentry: clamp01(target.reentry),
        vapor: clamp01(target.vapor),
        shock: clamp01(target.shock),
        streaks: clamp01(target.streaks),
        flow: flow ? { x: flow.x, y: flow.y } : null,
        lastTimeS: nowS,
      };
      this.vessels.set(vesselId, state);
      return toSample(state);
    }
    const dtS = Math.max(0, nowS - prev.lastTimeS);
    prev.reentry = easeChannel(prev.reentry, target.reentry, dtS);
    prev.vapor = easeChannel(prev.vapor, target.vapor, dtS);
    prev.shock = easeChannel(prev.shock, target.shock, dtS);
    prev.streaks = easeChannel(prev.streaks, target.streaks, dtS);
    if (flow) prev.flow = { x: flow.x, y: flow.y };
    prev.lastTimeS = nowS;
    return toSample(prev);
  }

  /** Initializes a vessel's tracked strengths without easing (e.g. when loading a save). */
  seed(vesselId: string, strengths: FlowStrengths, nowS: number, flow: Vec2 | null = null): void {
    this.vessels.set(vesselId, {
      reentry: clamp01(strengths.reentry),
      vapor: clamp01(strengths.vapor),
      shock: clamp01(strengths.shock),
      streaks: clamp01(strengths.streaks),
      flow: flow ? { x: flow.x, y: flow.y } : null,
      lastTimeS: nowS,
    });
  }

  /** Removes vessels that are no longer present in the world. */
  prune(activeVesselIds: ReadonlySet<string>): void {
    for (const id of this.vessels.keys()) {
      if (!activeVesselIds.has(id)) this.vessels.delete(id);
    }
  }

  /** Clears all tracked state (e.g. when resetting the flight view). */
  clear(): void {
    this.vessels.clear();
  }
}

function toSample(state: VesselFlowState): FlowFadeSample {
  const active =
    state.reentry >= FLOW_CUTOFF ||
    state.vapor >= FLOW_CUTOFF ||
    state.shock >= FLOW_CUTOFF ||
    state.streaks >= FLOW_CUTOFF;
  return {
    reentry: state.reentry,
    vapor: state.vapor,
    shock: state.shock,
    streaks: state.streaks,
    flow: state.flow,
    active,
  };
}
