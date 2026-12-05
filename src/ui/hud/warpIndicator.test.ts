import { describe, expect, it } from 'vitest';
import { warpArrowCommand, warpIndicatorState, warpRefusalText } from './warpIndicator';

const levels = [1, 2, 3, 4, 10, 100, 1000, 10000, 100000];

describe('the warp indicator', () => {
  it('lights the arrows up to the current level, physics and rails told apart, with the factor beside them', () => {
    const state = warpIndicatorState({ levels, physicsCount: 4, index: 2 });
    expect(state.arrows.map((arrow) => arrow.lit)).toEqual([true, true, true, false, false, false, false, false, false]);
    expect(state.arrows.map((arrow) => arrow.kind)).toEqual(['physics', 'physics', 'physics', 'physics', 'rails', 'rails', 'rails', 'rails', 'rails']);
    expect(state.label).toBe('3×');
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 6 }).label).toBe('1,000× rails');
    expect(state.refusalText).toBeNull();
  });

  it('says why a level was refused', () => {
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 3, refusal: 'atmosphere' }).refusalText).toBe('Not inside the atmosphere');
    expect(warpRefusalText('thrusting')).toBe('Not while the engine or RCS fires');
  });

  it('shows the speed delivered when it falls short, and the arrows above it as not reached', () => {
    const state = warpIndicatorState({ levels, physicsCount: 4, index: 3, deliveredFactor: 2.5 });
    expect(state.label).toBe('4× → 2.5×');
    expect(state.arrows.map((arrow) => arrow.notReached)).toEqual([false, false, true, true, false, false, false, false, false]);
  });

  it('sends the level clicked', () => {
    const state = warpIndicatorState({ levels, physicsCount: 4, index: 0 });
    expect(warpArrowCommand(state.arrows[5]!)).toEqual({ type: 'setWarp', index: 5 });
  });

  it('says where a "warp to" is heading, and how long until it is there', () => {
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 8, target: { kind: 'apoapsis', inS: 750 } }).targetText).toBe('To apoapsis · 00:12:30');
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 0 }).targetText).toBeNull();
  });

  it('shows a BURN WARP tag only while burning burn-warp engines at a rails level', () => {
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 6 }).burnWarpTag).toBeNull();
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 6, burnWarpOnly: false }).burnWarpTag).toBeNull();
    expect(warpIndicatorState({ levels, physicsCount: 4, index: 3, burnWarpOnly: true }).burnWarpTag).toBeNull();

    const active = warpIndicatorState({ levels, physicsCount: 4, index: 6, burnWarpOnly: true });
    expect(active.burnWarpTag).toBe('BURN WARP');
    expect(active.label).toBe('1,000×');

    const capped = warpIndicatorState({ levels, physicsCount: 4, index: 6, burnWarpOnly: true, deliveredFactor: 250 });
    expect(capped.burnWarpTag).toBe('BURN WARP');
    expect(capped.label).toBe('1,000× → 250×');
  });
});
