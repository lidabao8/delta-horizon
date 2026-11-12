import bodiesJson from '../../data/bodies.json';
import partsJson from '../../data/parts.json';
import starterRocketJson from '../../data/starter-rocket.json';
import tuningJson from '../../data/tuning.json';
import { FlightView } from '../render/flightView/flightView';
import { createPixiApp } from '../render/pixiApp';
import { getBody } from '../sim/bodies/system';
import { loadCatalog } from '../sim/data/catalog';
import { parseDesign } from '../sim/vessel/blueprint';
import { createSimContext } from '../sim/world/context';
import type { SimEvent } from '../sim/world/events';
import { findScenario } from '../sim/world/scenarios';
import type { DevMenu } from '../ui/devMenu';
import { el } from '../ui/dom';
import { formatSpeed } from '../ui/format';
import { FlightHud } from '../ui/hud/flightHud';
import { Messages } from '../ui/messages';
import { Overlay } from '../ui/overlay';
import { showPauseMenu } from '../ui/pauseMenu';
import '../ui/hud.css';
import '../ui/overlay.css';
import { DEFAULT_BINDINGS, type Action } from './bindings';
import { FlightScene, type DestroyedEvent } from './flightScene';
import { KeyboardInput } from './input';
import { startLoop } from './loop';

/** Why a vessel was lost, in words. */
function describeLoss(event: DestroyedEvent, bodyName: string): string {
  switch (event.cause) {
    case 'vertical speed':
      return `${event.vesselName} hit ${bodyName} at ${formatSpeed(event.descentSpeedMS)}.`;
    case 'horizontal speed':
      return `${event.vesselName} touched down on ${bodyName} sliding sideways at ${formatSpeed(event.horizontalSpeedMS)}.`;
    case 'tilt':
      return `${event.vesselName} touched down on ${bodyName} tilted ${Math.round((event.tiltRad * 180) / Math.PI)}° from upright.`;
  }
}

/**
 * Starts the game in `root`: validates the data files, builds the sim,
 * creates the view and the HUD, and runs the loop. Throws (a DataError for a
 * bad data file) if it cannot start.
 */
export async function startGame(root: HTMLElement): Promise<void> {
  const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson });
  const sim = createSimContext(catalog);
  const rocket = parseDesign(starterRocketJson, catalog, 'data/starter-rocket.json');

  const pixi = await createPixiApp(root);
  const view = new FlightView(catalog);
  pixi.stage.addChild(view.container);

  const ui = el('div', 'ui');
  const hud = new FlightHud();
  const messages = new Messages();
  const overlay = new Overlay();
  ui.append(hud.element, messages.element, overlay.element);
  root.append(ui);

  let pauseMenuOpen = false;
  let devMenu: DevMenu | null = null;

  const showFlightEnded = (event: DestroyedEvent): void => {
    pauseMenuOpen = false;
    overlay.show('Flight ended', [describeLoss(event, getBody(sim.bodies, event.bodyId).name)], [
      { label: 'Revert to launch', onClick: revert, primary: true },
    ]);
  };

  const onEvents = (events: readonly SimEvent[]): void => {
    for (const event of events) {
      if (event.type === 'liftoff') messages.show('Lift-off');
      if (event.type === 'engineBurnout') messages.show('Engine out of propellant');
      if (event.type === 'landed') {
        messages.show(`Landed on ${getBody(sim.bodies, event.bodyId).name} at ${formatSpeed(event.descentSpeedMS)}`, 'good');
      }
      if (event.type === 'destroyed') {
        messages.show(describeLoss(event, getBody(sim.bodies, event.bodyId).name), 'bad');
        showFlightEnded(event);
      }
    }
  };

  const scene = new FlightScene(sim, findScenario('pad').build(sim, rocket), view, onEvents);

  const closeOverlay = (): void => {
    pauseMenuOpen = false;
    overlay.hide();
    input.releaseAll();
  };
  const revert = (): void => {
    scene.revertToLaunch();
    messages.clear();
    closeOverlay();
  };
  const openPauseMenu = (): void => {
    pauseMenuOpen = true;
    showPauseMenu(overlay, DEFAULT_BINDINGS, { resume: closeOverlay, revertToLaunch: revert });
  };

  const input = new KeyboardInput(DEFAULT_BINDINGS);
  pixi.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      scene.zoomBy(event.deltaY);
    },
    { passive: false },
  );

  if (import.meta.env.DEV) {
    const { installDevTools } = await import('./devTools');
    devMenu = installDevTools(scene, sim, rocket, () => {
      messages.clear();
      closeOverlay();
    });
    ui.append(devMenu.element);
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Backquote') devMenu?.toggle();
    });
  }

  /** Flight key presses waiting for the next step. */
  let pressedForStep: Action[] = [];

  startLoop({
    step() {
      // Menu keys act at once; everything else waits for a step that runs.
      for (const action of input.takePressed()) {
        if (action === 'pause') {
          if (pauseMenuOpen) closeOverlay();
          else if (!overlay.open) openPauseMenu();
        } else if (!overlay.open) {
          pressedForStep.push(action);
        }
      }
      if (pauseMenuOpen) {
        pressedForStep = [];
        return;
      }
      scene.step(overlay.open ? new Set() : input.held(), pressedForStep);
      pressedForStep = [];
    },
    frame(alpha, frameS) {
      scene.frame(pauseMenuOpen ? 1 : alpha, pixi.screen.width, pixi.screen.height);
      hud.update(scene.hudState());
      devMenu?.recordFrame(frameS);
      pixi.render();
    },
  });
}
