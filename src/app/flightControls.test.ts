import { describe, expect, it } from 'vitest';
import type { Action } from './bindings';
import { THROTTLE_RATE_PER_S, flightCommands } from './flightControls';

const held = (...actions: Action[]): ReadonlySet<Action> => new Set(actions);
const idle = { throttle: 0, steer: 0 };
const DT = 1 / 60;

describe('flightCommands', () => {
  it('sends nothing when nothing changes', () => {
    expect(flightCommands(held(), [], idle, DT)).toEqual([]);
    expect(flightCommands(held('rotateLeft'), [], { throttle: 0.4, steer: 1 }, DT)).toEqual([]);
  });

  it('sends nothing without a vessel', () => {
    expect(flightCommands(held('rotateLeft'), ['stage'], undefined, DT)).toEqual([]);
  });

  it('steers counter-clockwise for left and clockwise for right, and stops on release', () => {
    expect(flightCommands(held('rotateLeft'), [], idle, DT)).toEqual([{ type: 'setSteer', value: 1 }]);
    expect(flightCommands(held('rotateRight'), [], idle, DT)).toEqual([{ type: 'setSteer', value: -1 }]);
    expect(flightCommands(held('rotateLeft', 'rotateRight'), [], { throttle: 0, steer: 1 }, DT)).toEqual([
      { type: 'setSteer', value: 0 },
    ]);
    expect(flightCommands(held(), [], { throttle: 0, steer: -1 }, DT)).toEqual([{ type: 'setSteer', value: 0 }]);
  });

  it('moves the throttle smoothly while a throttle key is held', () => {
    const up = flightCommands(held('throttleUp'), [], { throttle: 0.5, steer: 0 }, DT);
    expect(up).toEqual([{ type: 'setThrottle', value: 0.5 + THROTTLE_RATE_PER_S * DT }]);
    const down = flightCommands(held('throttleDown'), [], { throttle: 0.5, steer: 0 }, DT);
    expect(down).toEqual([{ type: 'setThrottle', value: 0.5 - THROTTLE_RATE_PER_S * DT }]);
  });

  it('keeps the throttle within 0 and 1', () => {
    expect(flightCommands(held('throttleUp'), [], { throttle: 1, steer: 0 }, DT)).toEqual([]);
    expect(flightCommands(held('throttleDown'), [], idle, DT)).toEqual([]);
    expect(flightCommands(held('throttleUp'), [], { throttle: 0.999, steer: 0 }, DT)).toEqual([
      { type: 'setThrottle', value: 1 },
    ]);
  });

  it('jumps to full or zero throttle on a key press', () => {
    expect(flightCommands(held(), ['throttleFull'], idle, DT)).toEqual([{ type: 'setThrottle', value: 1 }]);
    expect(flightCommands(held(), ['throttleCut'], { throttle: 0.7, steer: 0 }, DT)).toEqual([
      { type: 'setThrottle', value: 0 },
    ]);
  });

  it('stages once per press, after setting the throttle', () => {
    expect(flightCommands(held(), ['throttleFull', 'stage'], idle, DT)).toEqual([
      { type: 'setThrottle', value: 1 },
      { type: 'stage' },
    ]);
    expect(flightCommands(held(), ['stage', 'stage'], idle, DT)).toEqual([{ type: 'stage' }, { type: 'stage' }]);
  });

  it('ignores actions that are not flight controls', () => {
    expect(flightCommands(held('toggleMap'), ['pause', 'quicksave'], idle, DT)).toEqual([]);
  });
});
