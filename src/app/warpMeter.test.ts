import { describe, expect, it } from 'vitest';
import { emptyMeter, readMeter, type MeterFrame, type MeterReading } from './warpMeter';

const LEVELS = [1, 2, 3, 4, 8, 16];

/** Feeds frames in turn, returning every reading. */
function feed(frames: readonly MeterFrame[]): MeterReading[] {
  let state = emptyMeter();
  return frames.map((frame) => {
    const reading = readMeter(state, frame, LEVELS);
    state = reading.state;
    return reading;
  });
}
const at16 = (realS: number, delivered: number): MeterFrame => ({ realS, gameS: realS * delivered, factor: 16, counts: true });

describe('the delivered warp speed', () => {
  it('is not mentioned while the level is delivered, give or take the tolerance', () => {
    const readings = feed(Array.from({ length: 120 }, () => at16(1 / 60, 15.5)));
    expect(readings.every((reading) => reading.deliveredFactor === null && reading.stepDownTo === null)).toBe(true);
  });

  it('is shown when frames cannot afford their steps, and after a second the level steps down to the fastest that fits', () => {
    // Frames of 0.3 s, of which the loop can only give the sim 0.25 s: 16 × 0.25 / 0.3 ≈ 13.3×.
    const readings = feed(Array.from({ length: 6 }, () => at16(0.3, (16 * 0.25) / 0.3)));
    expect(readings[0]!.deliveredFactor).toBeCloseTo(13.33, 2);
    expect(readings[0]!.stepDownTo).toBeNull();
    const first = readings.findIndex((reading) => reading.stepDownTo !== null);
    expect(first).toBe(3);
    expect(readings[first]!.stepDownTo).toBe(8);
  });

  it('ignores a single long frame, a resume and frames that do not count', () => {
    const smooth = Array.from({ length: 60 }, () => at16(1 / 60, 16));
    // One long hitch in the middle, past the stall limit: never a step down.
    const hitch = feed([...smooth, at16(0.8, 5), ...smooth]);
    expect(hitch.some((reading) => reading.stepDownTo !== null)).toBe(false);
    // A resume: the first frame after a pause or a hidden tab has no time.
    const resume = feed([...smooth, at16(0, 0), ...smooth]);
    expect(resume.some((reading) => reading.stepDownTo !== null)).toBe(false);
    // The pause menu, an overlay, the tracking station: frames that do not count.
    const paused = feed(Array.from({ length: 120 }, () => ({ realS: 0.3, gameS: 0, factor: 16, counts: false })));
    expect(paused.every((reading) => reading.deliveredFactor === null && reading.stepDownTo === null)).toBe(true);
  });

  it('starts again when the level changes', () => {
    const readings = feed([at16(0.3, 10), at16(0.3, 10), { realS: 0.3, gameS: 2.4, factor: 8, counts: true }, at16(0.3, 10), at16(0.3, 10)]);
    expect(readings.some((reading) => reading.stepDownTo !== null)).toBe(false);
  });
});
