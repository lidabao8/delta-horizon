import bodiesJson from '../../data/bodies.json';
import partsJson from '../../data/parts.json';
import starterRocketJson from '../../data/starter-rocket.json';
import tuningJson from '../../data/tuning.json';
import { BuilderView } from '../render/builderView/builderView';
import { FlightView } from '../render/flightView/flightView';
import { createPixiApp } from '../render/pixiApp';
import { getBody } from '../sim/bodies/system';
import { loadCatalog } from '../sim/data/catalog';
import { parseDesign } from '../sim/vessel/blueprint';
import { createSimContext } from '../sim/world/context';
import { findScenario } from '../sim/world/scenarios';
import { spawnOnPad } from '../sim/world/spawn';
import { emptyWorld } from '../sim/world/state';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { BuilderPanel } from '../ui/builderPanel';
import { showLibrary } from '../ui/libraryDialog';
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
import '../ui/builder.css';
import { DEFAULT_BINDINGS, type Action } from './bindings';
import { BuilderScene } from './builderScene';
import { FlightScene, type EventListener } from './flightScene';
import { KeyboardInput } from './input';
import { startLoop } from './loop';
import { requestPersistentStorage } from './storage/db';
import { DesignLibrary } from './storage/designLibrary';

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
  const builderView = new BuilderView();
  pixi.stage.addChild(view.container, builderView.container);

  const library = new DesignLibrary(catalog, rocket);
  void requestPersistentStorage();
  // The design that was open last time, or the starter rocket on a first visit.
  const openingDesign = (await library.loadWorkbench()) ?? rocket;

  const ui = el('div', 'ui');
  const hud = new FlightHud();
  const messages = new Messages();
  const overlay = new Overlay();
  root.append(ui);

  let mode: 'builder' | 'flight' = 'builder';
  let pauseMenuOpen = false;
  let devMenu: DevMenu | null = null;

  const bodyName = (bodyId: string): string => getBody(sim.bodies, bodyId).name;

  /** The flight summary: how the flight ended, its figures, and what to do next. */
  const showFlightEnded = (event: DestroyedEvent): void => {
    pauseMenuOpen = false;
    overlay.show(
      'Flight ended',
      [describeLoss(event, bodyName(event.bodyId)), flightStatsTable(scene.flightStats())],
      [
        { label: 'Revert to launch', onClick: revert, primary: true },
        { label: 'Revert to builder', onClick: revertToBuilder },
      ],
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
        { label: 'Revert to builder', onClick: revertToBuilder },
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
    showPauseMenu(overlay, DEFAULT_BINDINGS, { resume: closeOverlay, revertToLaunch: revert, revertToBuilder });
  };

  const input = new KeyboardInput(DEFAULT_BINDINGS);
  pixi.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (mode === 'flight') scene.zoomBy(event.deltaY);
    },
    { passive: false },
  );

  // The builder. Every change to the design is saved, so it survives a reload.
  let saveTimer = 0;
  const saveWorkbenchSoon = (design: Blueprint): void => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      library.saveWorkbench(design).catch((error: unknown) => console.error(error));
    }, 400);
  };
  const openLibrary = (): void => {
    void showLibrary(overlay, {
      list: () => library.list(),
      load: async (id) => {
        builder.open(await library.load(id));
        closeOverlay();
      },
      rename: (id, name) => library.rename(id, name),
      remove: (id) => library.delete(id),
      close: closeOverlay,
    });
  };
  const builderPanel: BuilderPanel = new BuilderPanel(catalog.partList, {
    beginPaletteDrag: (partId, event) => builder.beginPaletteDrag(partId, event),
    rename: (name) => builder.rename(name),
    setThrustLimit: (fraction, done) => builder.setThrustLimit(fraction, done),
    undo: () => builder.undo(),
    redo: () => builder.redo(),
    newDesign: () => builder.startNew(),
    saveDesign: () => {
      library
        .save(builder.design)
        .then(() => messages.show(`Saved "${builder.design.name}" to your designs`, 'good'))
        .catch((error: unknown) => messages.show(`Could not save: ${error instanceof Error ? error.message : String(error)}`, 'bad'));
    },
    openLibrary,
    deleteSelected: () => builder.deleteSelected(),
    launch: () => launch(),
  });
  const builder = new BuilderScene(sim, openingDesign, builderView, builderPanel, pixi.canvas, saveWorkbenchSoon);
  ui.append(hud.element, builderPanel.element, builderPanel.engineer.element, messages.element, overlay.element);

  const setMode = (next: 'builder' | 'flight'): void => {
    mode = next;
    const building = next === 'builder';
    view.container.visible = !building;
    builderView.container.visible = building;
    hud.element.hidden = building;
    builderPanel.element.hidden = !building;
    if (!building) builderPanel.engineer.element.hidden = true;
    builder.setActive(building);
    messages.clear();
    closeOverlay();
  };
  /** Moves the design in the builder to the launch pad and starts the flight. */
  const launch = (): void => {
    if (builder.issues.length > 0) return;
    scene.load(spawnOnPad(emptyWorld(), builder.design, sim.bodies.rootId, sim).world);
    setMode('flight');
  };
  /** Back to the builder with the design as it was. */
  const revertToBuilder = (): void => setMode('builder');
  setMode('builder');

  if (import.meta.env.DEV) {
    const { installDevTools } = await import('./devTools');
    devMenu = installDevTools(scene, sim, rocket, () => setMode('flight'));
    ui.append(devMenu.element);
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Backquote') devMenu?.toggle();
    });
  }

  /** Flight key presses waiting for the next step. */
  let pressedForStep: Action[] = [];

  startLoop({
    step() {
      if (mode === 'builder') {
        for (const action of input.takePressed()) {
          if (action === 'pause' && overlay.open) closeOverlay();
          else if (!overlay.open) builder.handleAction(action);
        }
        return;
      }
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
      if (mode === 'builder') {
        builder.frame(pixi.screen.width, pixi.screen.height);
      } else {
        scene.frame(pauseMenuOpen ? 1 : alpha, pixi.screen.width, pixi.screen.height);
        hud.update(scene.hudState());
      }
      devMenu?.recordFrame(frameS);
      pixi.render();
    },
  });
}
