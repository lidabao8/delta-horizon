import { describe, it, expect } from 'vitest';
import { FlightScene } from './flightScene';
import type { FlightView } from '../render/flightView/flightView';
import { createSimContext } from '../sim/world/context';
import { testCatalog, starterRocket } from '../sim/testing/catalog';
import { findScenario } from '../sim/world/scenarios';
import { warpLevels } from '../sim/world/warp';
import { FIXED_DT_S } from '../sim/constants';

/** "Revert 30 s" and "revert 3 min" count real (played) seconds, not warped game time (2026-12-04). */
describe('revert back counts real time', () => {
  const sim = createSimContext(testCatalog());
  const view = { clearEffects: () => {} } as unknown as FlightView;
  const none = new Set<never>();
  const play = (scene: FlightScene, realS: number): void => {
    for (let i = 0; i < Math.round(realS / FIXED_DT_S); i += 1) scene.step(none, []);
  };
  const warped = (): FlightScene => {
    const scene = new FlightScene(sim, findScenario('low-orbit').build(sim, starterRocket()), view, () => {});
    scene.queue({ type: 'setWarp', index: warpLevels(sim.catalog.tuning).indexOf(100) });
    return scene;
  };

  it('30 s back at 100× warp goes back 30 s of play, about 3000 s of flight', () => {
    const scene = warped();
    play(scene, 20);
    const at20 = scene.state.timeS;
    play(scene, 20);
    expect(scene.state.timeS).toBeGreaterThan(3500);
    scene.revertBack(30);
    // About 10 s of play in (the history keeps one world every 5 s).
    expect(scene.state.timeS).toBeLessThan(at20);
    expect(scene.state.timeS).toBeGreaterThan(400);
  });

  it('a second revert counts from the point returned to', () => {
    const scene = warped();
    play(scene, 60);
    scene.revertBack(30);
    const back = scene.state.timeS;
    scene.revertBack(30);
    expect(scene.state.timeS).toBeLessThan(back - 2000);
  });

  it('undo revert returns to the flight as it was before the revert (2026-12-16)', () => {
    const scene = warped();
    play(scene, 40);
    const before = scene.state;
    expect(scene.canUndoRevert).toBe(false);
    scene.revertBack(30);
    expect(scene.state.timeS).toBeLessThan(before.timeS);
    expect(scene.canUndoRevert).toBe(true);
    scene.undoRevert();
    expect(scene.state).toBe(before);
    // Its history came back too: reverting again works from there.
    expect(scene.canRevertBack(30)).toBe(true);
  });
});
