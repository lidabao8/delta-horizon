import type { Assembly, StackPart } from '../../sim/vessel/assemble';

/** Total duration of the inflatable sphere unfolding and settle animation (seconds). */
export const INFLATION_DURATION_S = 1.5;

/** Fraction of `INFLATION_DURATION_S` spent unfolding the packed fabric pleats into a taut envelope. */
export const INFLATION_UNFOLD_FRACTION = 0.35;

/** Diameter multiple above the packed part definition that indicates the sim has inflated the tank. */
export const INFLATION_DIAMETER_THRESHOLD = 1.3;

/** Interpolated draw dimensions and unfolding state for an inflating sphere tank. */
export interface InflationFrame {
  /** Growth progress from 0 (packed) to 1 (full), with a slight overshoot (> 1) before settling. */
  readonly scale: number;
  /** Fabric unfolding progress from 0 (packed pleats) to 1 (taut sphere), clamped to [0, 1]. */
  readonly unfold: number;
  readonly diameterM: number;
  readonly heightM: number;
  readonly done: boolean;
}

/** Whether `part` is an inflatable tank that the sim currently reports as inflated. */
export function isInflatedTank(part: Pick<StackPart, 'diameterM' | 'def'>): boolean {
  return Boolean(part.def.tank?.inflatable && part.diameterM > part.def.diameterM * INFLATION_DIAMETER_THRESHOLD);
}

/**
 * Normalized growth factor from packed (0) to full inflated size (1) as a pure function of
 * seconds since inflation began. Starts smoothly, overshoots slightly (~6.6%), and settles to 1.
 */
export function inflationScale(elapsedS: number): number {
  if (elapsedS <= 0) return 0;
  if (elapsedS >= INFLATION_DURATION_S) return 1;
  const u = elapsedS / INFLATION_DURATION_S;
  const smooth = u * u * (3 - 2 * u);
  return 1 - (1 - smooth) * Math.cos(0.85 * Math.PI * u);
}

/** Fabric unfolding progress in [0, 1] as a pure function of seconds since inflation began. */
export function inflationUnfold(elapsedS: number): number {
  if (elapsedS <= 0) return 0;
  const u = Math.min(1, elapsedS / (INFLATION_DURATION_S * INFLATION_UNFOLD_FRACTION));
  return u * u * (3 - 2 * u);
}

/**
 * In-between draw size and unfold progress for an inflatable sphere `elapsedS` seconds after
 * inflation began, interpolating between packed and inflated dimensions.
 */
export function inflationSize(
  elapsedS: number,
  packedDiameterM: number,
  packedHeightM: number,
  inflatedDiameterM: number,
  inflatedHeightM: number,
): InflationFrame {
  const scale = inflationScale(elapsedS);
  const unfold = inflationUnfold(elapsedS);
  return {
    scale,
    unfold,
    diameterM: packedDiameterM + (inflatedDiameterM - packedDiameterM) * scale,
    heightM: packedHeightM + (inflatedHeightM - packedHeightM) * scale,
    done: elapsedS >= INFLATION_DURATION_S,
  };
}

/**
 * Draw-side tracker that records when each inflatable sphere was first seen inflated
 * (by `part.instanceId`) so the renderer can animate its growth without modifying sim state.
 */
export class InflationTracker {
  private readonly startedAt = new Map<string, number>();

  /**
   * Updates tracking for `assembly` at `nowS` (seconds) and returns elapsed inflation seconds
   * per inflated tank, along with whether any tank is still animating.
   */
  sample(assembly: Assembly, nowS: number): { readonly inflations: Readonly<Record<string, number>>; readonly animating: boolean } {
    const inflations: Record<string, number> = {};
    let animating = false;
    for (const part of assembly.allParts) {
      if (!part.def.tank?.inflatable) continue;
      if (!isInflatedTank(part)) {
        this.startedAt.delete(part.instanceId);
        continue;
      }
      let start = this.startedAt.get(part.instanceId);
      if (start === undefined) {
        start = nowS;
        this.startedAt.set(part.instanceId, start);
      }
      const elapsedS = Math.max(0, nowS - start);
      inflations[part.instanceId] = elapsedS;
      if (elapsedS < INFLATION_DURATION_S) animating = true;
    }
    return { inflations, animating };
  }

  /** Marks currently-inflated tanks as already settled (e.g. when loading an in-flight save). */
  seedSettled(assembly: Assembly, nowS: number): void {
    for (const part of assembly.allParts) {
      if (isInflatedTank(part)) this.startedAt.set(part.instanceId, nowS - INFLATION_DURATION_S);
    }
  }

  /** Clears all recorded timestamps (e.g. when resetting the flight view). */
  clear(): void {
    this.startedAt.clear();
  }
}
