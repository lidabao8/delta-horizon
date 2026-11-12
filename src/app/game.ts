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
import { findScenario } from '../sim/world/scenarios';
import type { DevMenu } from '../ui/devMenu';
import { el } from '../ui/dom';
import { describeLoss, eventMessage, type DestroyedEvent, type LandedEvent } from '../ui/eventMessages';
import { flightStatsTable } from '../ui/flightSummary';
import { formatSpeed } from '../ui/format';
import { FlightHud } from '../ui/hud/flightHud';
import { Messages } from '../ui/messages';
import { Overlay } from '../ui/overlay';
import { showPauseMenu } from '../ui/pauseMenu';
import '../ui/hud.css';
import '../ui/overlay.css';
import { DEFAULT_BINDINGS, type Action } from './bindings';
import { FlightScene, type EventListener } from './flightScene';
import { KeyboardInput } from './input';
import { startLoop } from './loop';

/** A landing only gets a summary if the flight lasted at least this long. */
const MIN_FLIGHT_FOR_SUMMARY_S = 10;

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

  const bodyName = (bodyId: string): string => getBody(sim.bodies, bodyId).name;

  /** The flight summary: how the flight ended, its figures, and what to do next. */
  const showFlightEnded = (event: DestroyedEvent): void => {
    pauseMenuOpen = false;
    overlay.show(
      'Flight ended',
      [describeLoss(event, bodyName(event.bodyId)), flightStatsTable(scene.flightStats())],
      [{ label: 'Revert to launch', onClick: revert, primary: true }],
    );
  };
  const showLanded = (event: LandedEvent): void => {
    pauseMenuOpen = true;
    overlay.show(
      `Landed on ${bodyName(event.bodyId)}`,
      [`Touchdown at ${formatSpeed(event.descentSpeedMS)}.`, flightStatsTable(scene.flightStats())],
      [
        { label: 'Continue', onClick: closeOverlay, primary: true },
        { label: 'Revert to launch', onClick: revert },
      ],
    );
  };

  const onEvents: EventListener = (events, activeVesselId) => {
    for (const event of events) {
      const concernsActive = event.vesselId === activeVesselId;
      const message = eventMessage(event, concernsActive, bodyName);
      if (message) messages.show(message.text, message.tone);
      if (!concernsActive) continue;
      if (event.type === 'destroyed') showFlightEnded(event);
      // A landing after a real flight gets a summary; settling back onto the pad does not.
      if (event.type === 'landed' && (scene.flightStats().flightTimeS ?? 0) > MIN_FLIGHT_FOR_SUMMARY_S) {
        showLanded(event);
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
