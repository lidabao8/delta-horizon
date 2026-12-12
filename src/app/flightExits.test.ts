import { describe, expect, it } from 'vitest';
import { flightExits } from './flightExits';

describe('flightExits', () => {
  it('offers both reverts and every place when the launch was kept and the vessel can be left', () => {
    const exits = flightExits({ revertAllowed: true, preLaunchKept: true, leaveBlocked: false });
    expect(exits.revertTo).toEqual(['builder', 'spaceCentre']);
    expect(exits.leaveTo).toEqual(['spaceCentre', 'tracking']);
    expect(exits.leavingLosesVessel).toBe(false);
  });

  it('still offers the space center and both reverts while leaving is blocked', () => {
    const exits = flightExits({ revertAllowed: true, preLaunchKept: true, leaveBlocked: true });
    expect(exits.revertTo).toEqual(['builder', 'spaceCentre']);
    expect(exits.leaveTo).toEqual(['spaceCentre']);
    expect(exits.leavingLosesVessel).toBe(true);
  });

  it('offers the builder as a place to go when the launch cannot be undone', () => {
    expect(flightExits({ revertAllowed: true, preLaunchKept: false, leaveBlocked: false }).leaveTo).toEqual(['spaceCentre', 'tracking', 'builder']);
    expect(flightExits({ revertAllowed: false, preLaunchKept: true, leaveBlocked: true })).toEqual({
      revertTo: [],
      leaveTo: ['spaceCentre', 'builder'],
      leavingLosesVessel: true,
    });
  });
});
