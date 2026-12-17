import type { AudioDebug } from '../audio/audioEngine';
import type { Blueprint } from '../sim/data/blueprintSchema';
import type { Command } from '../sim/world/commands';
import type { SimContext } from '../sim/world/context';
import { flightReadouts, type FlightReadouts } from '../sim/world/readouts';
import { SCENARIOS, findScenario } from '../sim/world/scenarios';
import { activeVessel, type WorldState } from '../sim/world/state';
import { DevMenu } from '../ui/devMenu';
import type { Action } from './bindings';
import type { FlightScene } from './flightScene';
import { withGameCheats } from './scenarioCheats';

/** The console handle for checking the game from dev tools: `window.__dh`. */
export interface DevHandle {
  readonly sim: SimContext;
  /** The current world state. */
  readonly world: WorldState;
  /** The HUD readouts for the active vessel, or null. */
  readonly readouts: FlightReadouts | null;
  readonly scenarios: readonly string[];
  /** What the sound engine is doing: context state, gains, targets, levels and recent one-shots. */
  readonly audio: AudioDebug;
  /** Queues a sim command for the next step. */
  dispatch(command: Command): void;
  loadScenario(id: string): void;
  /** Runs `steps` fixed steps immediately, without waiting for frames, as if `held` actions' keys were down. */
  advance(steps: number, held?: readonly Action[]): void;
}

declare global {
  interface Window {
    __dh?: DevHandle;
  }
}

/** Adds the scenario menu and the `window.__dh` handle (every build since 2026-12-15). */
export function installDevTools(
  scene: FlightScene,
  sim: SimContext,
  rocket: Blueprint,
  audioDebug: () => AudioDebug,
  onWorldReplaced: () => void,
): DevMenu {
  const loadScenario = (id: string): void => {
    scene.load(withGameCheats(findScenario(id).build(sim, rocket), scene.state));
    onWorldReplaced();
  };

  window.__dh = {
    sim,
    get world() {
      return scene.state;
    },
    get readouts() {
      const vessel = activeVessel(scene.state);
      return vessel ? flightReadouts(vessel, scene.state.timeS, sim) : null;
    },
    scenarios: SCENARIOS.map((scenario) => scenario.id),
    get audio() {
      return audioDebug();
    },
    dispatch: (command) => scene.queue(command),
    loadScenario,
    advance: (steps, held = []) => {
      const heldSet = new Set(held);
      for (let i = 0; i < steps; i += 1) scene.step(heldSet, []);
    },
  };

  return new DevMenu(SCENARIOS, loadScenario);
}
