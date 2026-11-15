/**
 * The speed the game is really delivering at physics warp (Milestone 4 step
 * B5). The loop owes the sim at most a quarter of a second per frame; when
 * frames come slower than that, game time is dropped and the level asked for
 * is not the speed delivered. The meter keeps about a second of frames and
 * says so only past a tolerance, and steps the level down only on a sustained
 * shortfall, never for a single long frame, a pause or a resume.
 */

/** One drawn frame, as the meter sees it. */
export interface MeterFrame {
  /** Real time since the previous frame. */
  readonly realS: number;
  /** Game time the frame's steps advanced. */
  readonly gameS: number;
  /** The factor of the level asked for. */
  readonly factor: number;
  /** Counted only in flight, with a vessel flown, at a physics level, nothing paused or open over the game. */
  readonly counts: boolean;
}

export interface WarpMeterState {
  readonly frames: readonly MeterFrame[];
}

/** The delivered speed is reported, and a step down considered, only below this share of the level asked for. */
export const DELIVERED_TOLERANCE = 0.9;
/** How much real time, and how many frames, a shortfall must last before the level steps down. */
export const SUSTAINED_S = 1;
export const SUSTAINED_FRAMES = 3;
/** A frame longer than this is a stall (a hitch, a resume after a pause or a hidden tab), not a measure of speed. */
export const STALL_S = 0.5;

export const emptyMeter = (): WarpMeterState => ({ frames: [] });

export interface MeterReading {
  readonly state: WarpMeterState;
  /** The speed delivered, when it falls short of the level by more than the tolerance; otherwise null. */
  readonly deliveredFactor: number | null;
  /** When the shortfall has lasted: the factor to step down to (the fastest level at or below the delivered speed). */
  readonly stepDownTo: number | null;
}

/**
 * Adds a frame and reads the meter. A frame that does not count, a stall,
 * or a change of level starts the measurement again.
 */
export function readMeter(state: WarpMeterState, frame: MeterFrame, physicsLevels: readonly number[]): MeterReading {
  const previous = state.frames[state.frames.length - 1];
  if (!frame.counts || frame.realS > STALL_S || frame.realS <= 0 || (previous && previous.factor !== frame.factor)) {
    return { state: emptyMeter(), deliveredFactor: null, stepDownTo: null };
  }
  // Keep about the last second of frames.
  const frames = [...state.frames, frame];
  let realS = frames.reduce((sum, item) => sum + item.realS, 0);
  while (frames.length > 1 && realS - frames[0]!.realS >= SUSTAINED_S) {
    realS -= frames[0]!.realS;
    frames.shift();
  }
  const gameS = frames.reduce((sum, item) => sum + item.gameS, 0);
  const delivered = gameS / realS;
  const short = delivered < frame.factor * DELIVERED_TOLERANCE;
  const sustained = short && realS >= SUSTAINED_S * 0.999 && frames.length >= SUSTAINED_FRAMES;
  if (!sustained) return { state: { frames }, deliveredFactor: short ? delivered : null, stepDownTo: null };
  const fits = physicsLevels.filter((level) => level <= delivered && level < frame.factor);
  return { state: emptyMeter(), deliveredFactor: delivered, stepDownTo: fits.length > 0 ? Math.max(...fits) : 1 };
}
