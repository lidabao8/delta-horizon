import { describe, expect, it } from 'vitest';
import type { Action } from './bindings';
import { THROTTLE_RATE_PER_S, flightCommands } from './flightControls';

const held = (...actions: Action[]): ReadonlySet<Action> => new Set(actions);
const base = { sasMode: 'hold', velocityReference: 'surface', warpIndex: 0 } as const;
const idle = { ...base, throttle: 0, steer: 0 };
const DT = 1 / 60;

describe('flightCommands', () => {
  it('turns the arrow keys into RCS translation, sent only when it changes (Milestone 7)', () => {
    expect(flightCommands(held('rcsLeft'), [], idle, DT)).toEqual([{ type: 'setTranslate', along: 0, across: 1 }]);
    expect(flightCommands(held('rcsForward', 'rcsRight'), [], idle, DT)).toEqual([{ type: 'setTranslate', along: 1, across: -1 }]);
    expect(flightCommands(held('rcsBack'), [], { ...idle, translate: { along: -1, across: 0 } }, DT)).toEqual([]);
    expect(flightCommands(held(), [], { ...idle, translate: { along: -1, across: 0 } }, DT)).toEqual([{ type: 'setTranslate', along: 0, across: 0 }]);
    // Opposite keys cancel.
    expect(flightCommands(held('rcsLeft', 'rcsRight'), [], idle, DT)).toEqual([]);
  });

  it('sends nothing when nothing changes', () => {
    expect(flightCommands(held(), [], idle, DT)).toEqual([]);
    expect(flightCommands(held('rotateLeft'), [], { ...base, throttle: 0.4, steer: 1 }, DT)).toEqual([]);
  });

  it('sends nothing without a vessel', () => {
    expect(flightCommands(held('rotateLeft'), ['stage'], undefined, DT)).toEqual([]);
  });

  it('steers counter-clockwise for left and clockwise for right, and stops on release', () => {
    expect(flightCommands(held('rotateLeft'), [], idle, DT)).toEqual([{ type: 'setSteer', value: 1 }]);
    expect(flightCommands(held('rotateRight'), [], idle, DT)).toEqual([{ type: 'setSteer', value: -1 }]);
    expect(flightCommands(held('rotateLeft', 'rotateRight'), [], { ...base, throttle: 0, steer: 1 }, DT)).toEqual([
      { type: 'setSteer', value: 0 },
    ]);
    expect(flightCommands(held(), [], { ...base, throttle: 0, steer: -1 }, DT)).toEqual([{ type: 'setSteer', value: 0 }]);
  });

  it('moves the throttle smoothly while a throttle key is held', () => {
    const up = flightCommands(held('throttleUp'), [], { ...base, throttle: 0.5, steer: 0 }, DT);
    expect(up).toEqual([{ type: 'setThrottle', value: 0.5 + THROTTLE_RATE_PER_S * DT }]);
    const down = flightCommands(held('throttleDown'), [], { ...base, throttle: 0.5, steer: 0 }, DT);
    expect(down).toEqual([{ type: 'setThrottle', value: 0.5 - THROTTLE_RATE_PER_S * DT }]);
  });

  it('keeps the throttle within 0 and 1', () => {
    expect(flightCommands(held('throttleUp'), [], { ...base, throttle: 1, steer: 0 }, DT)).toEqual([]);
    expect(flightCommands(held('throttleDown'), [], idle, DT)).toEqual([]);
    expect(flightCommands(held('throttleUp'), [], { ...base, throttle: 0.999, steer: 0 }, DT)).toEqual([
      { type: 'setThrottle', value: 1 },
    ]);
  });

  it('jumps to full or zero throttle on a key press', () => {
    expect(flightCommands(held(), ['throttleFull'], idle, DT)).toEqual([{ type: 'setThrottle', value: 1 }]);
    expect(flightCommands(held(), ['throttleCut'], { ...base, throttle: 0.7, steer: 0 }, DT)).toEqual([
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

  it('steps SAS through its modes, once per press', () => {
    expect(flightCommands(held(), ['cycleSas'], idle, DT)).toEqual([{ type: 'setSasMode', mode: 'prograde' }]);
    expect(flightCommands(held(), ['cycleSas', 'cycleSas'], idle, DT)).toEqual([
      { type: 'setSasMode', mode: 'prograde' },
      { type: 'setSasMode', mode: 'retrograde' },
    ]);
    // Milestone 7: the radial modes follow retrograde, and the target modes join only with a target.
    expect(flightCommands(held(), ['cycleSas'], { ...idle, sasMode: 'retrograde' }, DT)).toEqual([
      { type: 'setSasMode', mode: 'radialOut' },
    ]);
    expect(flightCommands(held(), ['cycleSas'], { ...idle, sasMode: 'radialIn' }, DT)).toEqual([{ type: 'setSasMode', mode: 'off' }]);
    expect(flightCommands(held(), ['cycleSas'], { ...idle, sasMode: 'radialIn', hasTarget: true }, DT)).toEqual([
      { type: 'setSasMode', mode: 'target' },
    ]);
  });

  it('switches the velocity reference', () => {
    expect(flightCommands(held(), ['toggleVelocityReference'], idle, DT)).toEqual([
      { type: 'setVelocityReference', reference: 'orbit' },
    ]);
    expect(flightCommands(held(), ['toggleVelocityReference'], { ...idle, velocityReference: 'orbit' }, DT)).toEqual([
      { type: 'setVelocityReference', reference: 'surface' },
    ]);
  });

  it('steps timewarp up and down and stops it', () => {
    expect(flightCommands(held(), ['warpUp'], idle, DT)).toEqual([{ type: 'setWarp', index: 1 }]);
    expect(flightCommands(held(), ['warpUp', 'warpUp'], { ...idle, warpIndex: 3 }, DT)).toEqual([
      { type: 'setWarp', index: 4 },
      { type: 'setWarp', index: 5 },
    ]);
    expect(flightCommands(held(), ['warpDown'], { ...idle, warpIndex: 5 }, DT)).toEqual([{ type: 'setWarp', index: 4 }]);
    expect(flightCommands(held(), ['warpDown'], idle, DT)).toEqual([{ type: 'setWarp', index: 0 }]);
    expect(flightCommands(held(), ['warpStop'], { ...idle, warpIndex: 7 }, DT)).toEqual([{ type: 'setWarp', index: 0 }]);
  });

  it('ignores actions that are not flight controls', () => {
    expect(flightCommands(held('toggleMap'), ['pause', 'quicksave'], idle, DT)).toEqual([]);
  });
});

describe('the warp-to keys', () => {
  it('ask the sim for the next apoapsis, periapsis or change of sphere', () => {
    const vessel = { throttle: 0, steer: 0, sasMode: 'hold' as const, velocityReference: 'orbit' as const, warpIndex: 0 };
    expect(flightCommands(new Set(), ['warpToApoapsis', 'warpToPeriapsis', 'warpToSoi'], vessel, 1 / 60)).toEqual([
      { type: 'setWarpTarget', kind: 'apoapsis' },
      { type: 'setWarpTarget', kind: 'periapsis' },
      { type: 'setWarpTarget', kind: 'soi' },
    ]);
  });
});
