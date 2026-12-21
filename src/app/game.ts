import bodiesJson from '../../data/bodies.json';
import { NEIGHBORHOOD_ZOOM } from '../render/mapView/mapScale';
import partsJson from '../../data/parts.json';
import starterRocketJson from '../../data/starter-rocket.json';
import tuningJson from '../../data/tuning.json';
import careerJson from '../../data/career.json';
import techJson from '../../data/tech.json';
import { MIN_ZOOM, mapFadeIn } from '../render/camera';
import { AudioEngine } from '../audio/audioEngine';
import { cuesForEvents } from '../audio/eventSounds';
import type { SimEvent } from '../sim/world/events';
import type { MusicMood } from '../audio/music';
import { BuilderView } from '../render/builderView/builderView';
import { designCost } from '../sim/career/costs';
import { fundsFloor, launchDesign, launchFunds, launchLoaned, launchMassLimitKg, launchRefusal, type LaunchRefusal } from '../sim/career/launch';
import { rulesFor, STANDARD_RULES, type GameExtras } from '../sim/career/rules';
import { newCareer, withScienceFacilities } from '../sim/career/state';
import { loadNewParts, saveNewParts, updatedNewParts } from './storage/newParts';
type RulePreset = 'relaxed' | 'standard' | 'hardcore';
import { MILESTONE_LABELS, allowed, lockedIssues, withLoan, type Allowed } from '../sim/career/tech';
import { MILESTONE_HOW, nextGoal } from '../ui/milestoneGuide';
import { careerSummary, showMissionControl, showResearch } from '../ui/careerScreens';
import { FlightView } from '../render/flightView/flightView';
import { MapView } from '../render/mapView/mapView';
import { createPixiApp } from '../render/pixiApp';
import { bodyRootStateAt, getBody, starOf } from '../sim/bodies/system';
import { boilOffRates, starDistance } from '../sim/world/fuelUpkeep';
import { vesselKinematics } from '../sim/world/kinematics';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { loadCatalog } from '../sim/data/catalog';
import { loadSprites } from '../render/sprites';
import { DataError } from '../sim/data/errors';
import type { SaveContents } from '../sim/save/game';
import { TWO_PI } from '../sim/math/angles';
import { parseDesign } from '../sim/vessel/blueprint';
import { applyCommand } from '../sim/world/commands';
import { createSimContext } from '../sim/world/context';
import { canRecover, leaveBlocker, vesselOnPad, type StayReason } from '../sim/world/fleet';
import { flightExits, type FlightExits } from './flightExits';
import { flightReadouts, type FlightReadouts } from '../sim/world/readouts';
import { activeVessel, emptyWorld, type VesselState, type WorldState } from '../sim/world/state';
import { BuilderPanel } from '../ui/builderPanel';
import type { DevMenu } from '../ui/devMenu';
import { el } from '../ui/dom';
import { GuideCard } from '../ui/guide';
import { describeLoss, eventMessage, type DestroyedEvent, type LandedEvent } from '../ui/eventMessages';
import { TouchdownSpeeds } from './touchdownSpeeds';
import { flightReport } from '../ui/flightReport';
import { NodePanel, approachText } from '../ui/nodePanel';
import { OrbitMenu, type OrbitMenuChoice } from '../ui/orbitMenu';
import { TransferPanel, type TransferView } from '../ui/transferPanel';
import { PumpPanel } from '../ui/pumpPanel';
import { BurnProgramPanel } from '../ui/burnProgramPanel';
import { planTimeline } from '../ui/flightPlanEditor';
import { planStepSpans } from '../sim/world/programPath';
import { programReadout } from '../sim/world/burnProgram';
import { flipBurnCruiseMS } from '../sim/world/flipBurn';
import { planTrip } from '../sim/world/relPlanner';
import { deltaVLeft } from '../sim/world/flightPlanning';
import { burnNode } from '../sim/world/nodes';
import { ExperimentPanel } from '../ui/experimentPanel';
import { PowerPanel } from '../ui/powerPanel';
import { draggableByTitle } from '../ui/window';
import { powerSummary } from '../sim/power/summary';
import { powerReadout } from '../sim/world/charge';
import { commNetwork, type CommNetwork } from '../sim/world/comms';
import { instrumentRows, placeOf, placeWords, storedRows, subjectName } from '../sim/career/experiments';
import { PartMenu, partMenuModel } from '../ui/partMenu';
import { UpcomingPanel, type UpcomingRow } from '../ui/upcomingPanel';
import { UpcomingList } from './upcomingList';
import { electricDrawW, thrusting } from '../sim/world/advanceVessel';
import { pumpableTanks } from '../sim/vessel/pump';
import { nodePanelFigures, nodeStepMS, nudgeNode, periodAtNode, shiftNode, type EditedNode } from './nodeEditing';
import type { WarpRefusalReason } from '../ui/hud/warpIndicator';
import { noTouchdown, touchedDown, waitAfterTouchdown } from './touchdownPause';
import { emptyMeter, readMeter } from './warpMeter';
import { crewGamma, isRailsWarp, warpFactor } from '../sim/world/warp';
import { FIXED_DT_S } from '../sim/constants';
import { formatClock, formatDistance, formatFunds, formatGameDate, formatMass, formatMissionTime, formatScience, formatSpeed } from '../ui/format';
import { FlightHud } from '../ui/hud/flightHud';
import { showLibrary } from '../ui/libraryDialog';
import { designOutlineSvg } from '../ui/designCard';
import { BodyPanel } from '../ui/bodyPanel';
import { recordsElement } from '../ui/recordsScreen';
import { emptyRecords, firstsReached, recordsBeaten, withAntimatterMade, withGiantArrival, withLanding, withSample, withStarArrival, withDriveArrival, withFirstVisit, type GameRecords } from '../sim/world/records';
import { schwarzschildRadiusM } from '../sim/math/gravDilation';
import { carriesSail } from '../sim/world/fieldParams';
import { antimatterMadeKg } from '../sim/world/antimatterRecords';
import { distanceTravelledM } from './flightLog';
import { deltaVBudget } from '../sim/vessel/budget';
import { deltaVMapElement } from '../ui/deltaVMap';
import { assemble } from '../sim/vessel/assemble';
import { staged, vesselStats } from '../sim/vessel/deltaV';
import { MainMenu, savesList } from '../ui/mainMenu';
import { askConfirm, askText } from '../ui/gameDialog';
import { Messages } from '../ui/messages';
import { Overlay, type OverlayButton } from '../ui/overlay';
import { controlsReference, createPauseMenu, type PauseAction, type PauseMenuHandle } from '../ui/pauseMenu';
import { showSettings } from '../ui/settingsScreen';
import { SpaceCentre } from '../ui/spaceCentre';
import { TrackingPanel, type TrackedVessel } from '../ui/trackingPanel';
import '@fontsource/noto-sans/latin-400.css';
import '@fontsource/noto-sans/latin-700.css';
import '@fontsource/roboto-mono/latin-700.css';
import '../ui/components.css';
import '../ui/hud.css';
import '../ui/overlay.css';
import '../ui/builder.css';
import '../ui/shell.css';
import '../ui/guide.css';
import { describeAction, type Action } from './bindings';
import { effectiveUiScale } from './settings';
import { dueHints, hintText, type HintContext } from './hints';
import { TUTORIAL_START, TUTORIAL_STEPS, advanceTutorial, currentStep, nextStep, type TutorialState } from './tutorial';
import { BuilderScene } from './builderScene';
import { partThumbnails } from '../render/builderView/thumbnails';
import { blankWorkbench, type Workbench } from '../sim/save/workbench';
import { newDesign } from '../sim/vessel/builder';
import { withStoredPlaces } from '../sim/vessel/placement';
import { onBooster } from '../sim/vessel/tree';
import { FlightScene, type EventListener } from './flightScene';
import { Flight3D } from '../render3d/flight3d';
import { KeyboardInput } from './input';
import { startLoop } from './loop';
import { MapControls } from './mapControls';
import { liveTarget } from '../sim/world/target';
import { requestPersistentStorage } from './storage/db';
import { downloadJson, pickJsonFile } from './storage/files';
import { GameStore, type GameRecord, type SaveSlot } from './storage/gameStore';
import { loadSettings, saveSettings } from './storage/settingsStore';
import { DesignLibrary } from './storage/designLibrary';
import { installTooltips } from '../ui/tooltip';
import { setRenderScale } from '../render/pixiApp';
import { SceneBackdrop } from '../render/sceneBackdrop';
import { MapFilterBar } from '../ui/mapFilters';
import { HudExtrasSource } from './hudExtras';
import { vesselAssembly } from '../sim/vessel/merged';

/** A landing only gets a summary if the flight lasted at least this long. */
const MIN_FLIGHT_FOR_SUMMARY_S = 10;
/** How long the warp indicator says why a level was refused. */
const WARP_REFUSAL_SHOWN_MS = 4000;
/** 2026-12-12: the map's farthest zoom (px per m). */
const MAP_MIN_ZOOM = 2e-9;
/** Messages left off the flight report's time axis. */
const NOT_IN_REPORT: ReadonlySet<SimEvent['type']> = new Set(['warpRefused', 'warpStopped', 'legsRefused', 'vesselSwitched']);

/** Where the player is: the main menu, the hub, the builder, flying a vessel, or the tracking station. */
type Mode = 'menu' | 'spaceCentre' | 'builder' | 'flight' | 'tracking';

/** The music's mood in each place. */
const MOODS_BY_MODE: Readonly<Record<Mode, MusicMood>> = {
  menu: 'menu',
  spaceCentre: 'menu',
  builder: 'builder',
  flight: 'flight',
  tracking: 'flight',
};

const STAY_REASONS = {
  thrusting: 'The engine is running or the RCS is firing, so this vessel cannot be left on its own: leaving now loses it. Cut the engine first to keep it.',
  atmosphere: 'This vessel is flying inside an atmosphere, so it cannot be left on its own: leaving now loses it.',
  falling: 'This vessel is falling, so it cannot be left on its own: leaving now loses it.',
} as const;
/** Buttons for the places a flight can be left for. */
const PLACE_LABELS = { spaceCentre: 'Space center', tracking: 'Tracking station', builder: 'Go to builder' } as const;

/**
 * Starts the game in `root`: validates the data files, builds the sim,
 * creates the views and panels, and runs the loop. Throws (a DataError for a
 * bad data file) if it cannot start.
 */
export async function startGame(root: HTMLElement): Promise<void> {
  installTooltips();
  const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });
  const sim = createSimContext(catalog);
  const rocket = parseDesign(starterRocketJson, catalog, 'data/starter-rocket.json');
  const homeId = sim.bodies.homeId;
  const dayLengthS = TWO_PI / Math.abs(getBody(sim.bodies, homeId).rotationRateRadS);
  const bodyName = (bodyId: string): string => getBody(sim.bodies, bodyId).name;

  const pixi = await createPixiApp(root);
  // The part pictures load once, up front (a few small files); a part whose picture fails keeps its generated drawing.
  await loadSprites(catalog);
  const view = new FlightView(catalog);
  // 3D look plan, L1 (2026-12-21): the 3D flight view draws in its own canvas, under the PixiJS one.
  const flight3d = new Flight3D();
  Object.assign(flight3d.canvas.style, { position: 'absolute', zIndex: '-1' });
  root.insertBefore(flight3d.canvas, pixi.canvas);
  const builderView = new BuilderView();
  const mapView = new MapView();
  // Milestone LF: the drawn backdrops behind the main menu and the space center.
  const backdrop = new SceneBackdrop(sim, rocket);
  pixi.stage.addChild(backdrop.container, view.container, mapView.container, builderView.container);

  const library = new DesignLibrary(catalog, rocket);
  const store = new GameStore(catalog);
  void requestPersistentStorage();
  // The design that was open last time, or the starter rocket on a first visit.
  const openingDesign = (await library.loadWorkbench()) ?? blankWorkbench(withStoredPlaces(newDesign('Untitled rocket', catalog), catalog));

  const ui = el('div', 'ui');
  const sceneFade = el('div', 'scene-fade');
  // The HUD's SAS menu sends its commands to the flight, as the keys do.
  const hud = new FlightHud(
    (command) => scene.queue(command),
    (button) => {
      // The app toolbar (Milestone LF): windows that live outside the HUD.
      if (overlay.open) return;
      if (button === 'map') setMapOpen(!mapOpen);
      else if (button === 'settings') openPauseMenu();
      else if (button === 'recover') recoverFlown();
      else if (button === 'records') overlay.show('Records', [recordsElement(records, bodyName, (timeS) => formatGameDate(timeS, dayLengthS))], [{ label: 'Close', onClick: closeOverlay, primary: true }]);
      else if (button === 'pump') {
        if (pumpPanel.open) pumpPanel.hide();
        else if (activeVessel(scene.state)) pumpPanel.show();
      } else if (button === 'program') {
        if (burnProgramPanel.open) burnProgramPanel.hide();
        else if (activeVessel(scene.state)) burnProgramPanel.show();
      } else {
        const panel = button === 'power' ? powerPanel.element : experimentPanel.element;
        const closed = panel.classList.toggle('app-closed');
        hud.setToolActive(button, !closed);
      }
    },
    (partId, x, y) => {
      if (mode === 'flight' && !mapOpen && !overlay.open) partMenu.show(partId, x, y);
    },
    (partId) => scene.highlightPart(mode === 'flight' ? partId : null),
  );
  const hudExtras = new HudExtrasSource();
  const messages = new Messages();
  const overlay = new Overlay();
  const audio = new AudioEngine();
  const hintCard = new GuideCard('guide-hint');
  /** Sim events since the hints were last checked. */
  let eventsForHints: SimEvent[] = [];
  const tutorialCard = new GuideCard('guide-right');
  /** Where the guided first launch has got to, or null when it is not running. */
  let tutorial: TutorialState | null = null;
  let eventsForTutorial: SimEvent[] = [];
  root.append(ui, sceneFade);

  let mode: Mode = 'menu';
  /** The game being played, which saves are written to. Null at the main menu and in dev scenarios. */
  let currentGame: GameRecord | null = null;
  let sinceAutosaveS = 0;
  /** Whether the map is showing in place of the flight view. The sim runs either way. */
  let mapOpen = false;
  let pauseMenuOpen = false;
  /** The pause menu's keyboard navigation (arrow keys, Home, End, Tab), live while its list is on screen. */
  let pauseNav: PauseMenuHandle | null = null;
  document.addEventListener('keydown', (event) => {
    if (pauseNav && pauseNav.body.isConnected && event.key !== 'Escape') pauseNav.handleKeyDown(event);
  });
  let devMenu: DevMenu | null = null;
  /** The world as it was before the current flight was put on the pad, for "revert to builder". */
  let beforeLaunch: WorldState | null = null;
  /** Set when a landing is the first on its body, so the summary can say so. */
  let pendingFirstLanding: string | null = null;
  /** A landing whose summary waits a moment so the vessel is seen to settle. */
  let touchdown = noTouchdown<{ event: LandedEvent; first: boolean }>();
  /** A crash whose end screen waits a few seconds so the explosion is seen (Milestone LF). */
  let pendingCrash: { event: DestroyedEvent; waitedS: number } | null = null;
  /** A landing or crash whose end screen waits for the player to choose "End flight" (the setting is off). */
  let holdEnd: { kind: 'landed'; event: LandedEvent; first: boolean } | { kind: 'crash'; event: DestroyedEvent } | null = null;
  const CRASH_PAUSE_S = 3.5;
  /** The last warp refusal for the flown vessel, shown by the warp indicator for a few seconds. */
  let warpRefusal: { reason: WarpRefusalReason; atMs: number } | null = null;

  // ---- Saving and loading ----------------------------------------------------------------

  const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
  /** The game's records (Milestone UX): kept by the app, saved beside the world. */
  let records: GameRecords = emptyRecords();
  /** The records as they stood at the last launch, so the flight report can say which this flight beat (null: not known). */
  let recordsAtLaunch: GameRecords | null = null;
  const contents = (): SaveContents => ({ ...scene.snapshot(), revertToBuilder: beforeLaunch, records });

  /** Writes the current state to one of the game's save slots. Does nothing when no game is being played. */
  const save = async (slot: SaveSlot, name = ''): Promise<boolean> => {
    if (!currentGame || mode === 'menu') return false;
    try {
      await store.write(currentGame.id, slot, name, contents());
      return true;
    } catch (error) {
      messages.show(`Could not save: ${errorText(error)}`, 'bad');
      return false;
    }
  };
  const autosave = (): void => {
    sinceAutosaveS = 0;
    void save('auto');
  };

  /** Puts a loaded save on screen: in flight if a vessel was being flown, otherwise at the space centre. */
  const restore = (game: GameRecord, loaded: SaveContents): void => {
    currentGame = game;
    // Science games have every building at its top level (2026-12-01), older saves included.
    const world = loaded.world.career && loaded.world.rules.scienceMode ? { ...loaded.world, career: withScienceFacilities(loaded.world.career, sim.catalog, true) } : loaded.world;
    scene.restore(world, loaded.revertToLaunch);
    setMode(loaded.world.activeVesselId ? 'flight' : 'spaceCentre', false);
    beforeLaunch = loaded.revertToBuilder;
    records = loaded.records ?? emptyRecords();
  };
  const loadSave = async (game: GameRecord, saveId: string): Promise<void> => {
    restore(game, await store.read(saveId));
  };
  const quickload = (): void => {
    const game = currentGame;
    if (!game) return;
    if (!scene.state.rules.quickloadAllowed) {
      messages.show('Quickloading is off in this game.', 'bad');
      return;
    }
    loadSave(game, `${game.id}/quick`).then(
      () => messages.show('Quickloaded'),
      (error: unknown) => messages.show(error instanceof DataError ? error.message : 'There is no quicksave to load yet.', 'bad'),
    );
  };
  const quicksave = (): void => {
    void save('quick').then((saved) => {
      if (saved) messages.show('Quicksaved', 'good');
    });
  };

  /** Asks for a name and writes a manual save. */
  const showSaveDialog = (back: () => void): void => {
    const input = el('input', 'builder-name');
    input.type = 'text';
    input.maxLength = 40;
    input.value = formatGameDate(scene.state.timeS, dayLengthS).replace(/\s+/g, ' ');
    const commit = (): void => {
      void save('manual', input.value).then((saved) => {
        back();
        if (saved) messages.show(`Saved "${input.value.trim() || 'Save'}"`, 'good');
      });
    };
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') commit();
    });
    const label = el('label', 'overlay-field');
    label.append(el('span', 'readout-label', 'Name of the save'), input);
    overlay.show('Save game', [label], [
      { label: 'Save', onClick: commit, primary: true },
      { label: 'Cancel', onClick: back },
    ]);
    input.focus();
    input.select();
  };
  /** Lists the current game's saves to load or delete. */
  const showLoadDialog = (back: () => void, notice = ''): void => {
    const game = currentGame;
    if (!game) return;
    void savesList(
      game,
      dayLengthS,
      { listSaves: (id) => store.listSaves(id), loadSave, deleteSave: async (id) => void (await store.deleteSave(id)) },
      (message) => showLoadDialog(back, message),
      () => showLoadDialog(back),
    ).then((list) => {
      overlay.show('Load game', [...(notice ? [notice] : []), list], [{ label: 'Back', onClick: back, primary: true }]);
    });
  };
  const quitToMenu = (): void => {
    void save('auto').then(() => {
      currentGame = null;
      setMode('menu', false);
    });
  };

  // ---- Overlays: summaries and the pause menu -------------------------------------------

  const closeOverlay = (): void => {
    pauseMenuOpen = false;
    overlay.hide();
    input.releaseAll();
  };

  /** The ways out of the flight right now, and why the flown vessel cannot be left on its own, if it cannot. */
  const exitsNow = (): { blocker: StayReason | null; exits: FlightExits } => {
    const blocker = leaveBlocker(scene.state, sim);
    return { blocker, exits: flightExits({ revertAllowed: scene.state.rules.revertAllowed, preLaunchKept: beforeLaunch !== null, leaveBlocked: blocker !== null }) };
  };
  /** Buttons for leaving the flight (the space center is always one), and a note when leaving now loses the vessel. */
  const leavingButtons = (): { note: string | null; buttons: OverlayButton[] } => {
    const { blocker, exits } = exitsNow();
    return {
      note: blocker ? STAY_REASONS[blocker] : null,
      buttons: exits.leaveTo.map((place) => ({ label: PLACE_LABELS[place], onClick: () => leaveAsking(place) })),
    };
  };
  const revertButtons = (): OverlayButton[] => {
    if (!scene.state.rules.revertAllowed) return [];
    const { exits } = exitsNow();
    return [
      { label: 'Revert to launch', onClick: revertToLaunch },
      ...(scene.canUndoRevert ? [{ label: 'Undo revert', onClick: undoRevert }] : []),
      ...(scene.canRevertBack(30) ? [{ label: 'Revert 30 s', onClick: () => revertBack(30) }] : []),
      ...(scene.canRevertBack(180) ? [{ label: 'Revert 3 min', onClick: () => revertBack(180) }] : []),
      ...(scene.canRevertBack('burn') ? [{ label: 'Revert to last burn', onClick: () => revertBack('burn') }] : []),
      ...(exits.revertTo.includes('builder') ? [{ label: 'Revert to builder', onClick: () => revertToPreLaunch('builder') }] : []),
      ...(exits.revertTo.includes('spaceCentre') ? [{ label: 'Revert to space center', onClick: () => revertToPreLaunch('spaceCentre') }] : []),
    ];
  };

  const openPauseMenu = (): void => {
    pauseMenuOpen = true;
    const main = (): void => {
      const leaving = leavingButtons();
      const act = (label: string, onSelect: () => void, extra: Partial<PauseAction> = {}): PauseAction => ({ label, onSelect, ...extra });
      const fromButton = (button: OverlayButton, extra: Partial<PauseAction> = {}): PauseAction => act(button.label, button.onClick, extra);
      pauseNav?.destroy();
      const menu = createPauseMenu({
        resume: act('Resume', closeOverlay),
        flight: [
          ...(holdEnd ? [act('End flight', endHeldFlight)] : []),
          ...(currentGame ? [act('Save game', () => showSaveDialog(main)), act('Load game', () => showLoadDialog(main))] : []),
          ...(mode === 'flight' && activeVessel(scene.state)
            ? [
                act('Rename vessel', () => {
                  const flown = activeVessel(scene.state);
                  if (flown) void askText('Vessel name', flown.name).then((name) => {
                    if (name !== null && name.trim()) scene.queue({ type: 'renameVessel', name });
                  });
                }),
              ]
            : []),
          act('Flight report', () => overlay.show('Flight report', [reportElement()], [{ label: 'Back', onClick: main, primary: true }])),
          ...(() => {
            const flown = mode === 'flight' ? activeVessel(scene.state) : undefined;
            return flown && canRecover(flown, sim) ? [act('Recover vessel', recoverFlown)] : [];
          })(),
        ],
        revert: revertButtons().map((button) => fromButton(button)),
        system: [act('Settings', () => openSettings(main)), act('Controls', controls)],
        quit: [...leaving.buttons.map((button) => fromButton(button, { tone: 'default' })), act('Main menu', quitToMenu)],
        // Escape is the game's own pause key, which closes this menu; only the navigation keys are forwarded below.
        keyTarget: null,
        showKeyHints: false,
      });
      pauseNav = menu;
      overlay.show('Paused', leaving.note ? [leaving.note, menu.body] : [menu.body], []);
      menu.focusFirst();
    };
    const controls = (): void => {
      overlay.show('Controls', [controlsReference(settings.bindings)], [{ label: 'Back', onClick: main, primary: true }]);
    };
    main();
  };

  /** The flight report for the flight being flown (or just ended), from the scene's log. */
  const reportElement = (): HTMLElement => {
    const log = scene.flightLog;
    return flightReport(
      {
        samples: log.samples,
        marks: log.marks,
        record: log.record(),
        launchedAtS: log.launchedAtS,
        partial: log.partial,
        startedAtS: log.startedAtS,
        flightTimeS: scene.flightStats().flightTimeS,
        recordsBroken: [
          ...recordsBeaten(recordsAtLaunch, records, bodyName),
          // Milestone A: the antimatter firsts and the first trip to another star.
          ...firstsReached(recordsAtLaunch, records, (timeS) => formatGameDate(timeS, dayLengthS), bodyName, formatClock),
        ],
        experimentName,
        scienceMode: scene.state.rules.scienceMode,
      },
      bodyName,
    );
  };
  /** An experiment result in words: "Thermometer, landed on Lumen, Highlands". */
  const experimentName = (key: string): string => subjectName(key, sim.catalog);

  /** The flight summary: how the flight ended, its figures, and what to do next. */
  const showFlightEnded = (event: DestroyedEvent): void => {
    pauseMenuOpen = false;
    overlay.show(
      'Flight ended',
      [describeLoss(event, bodyName(event.bodyId)), reportElement()],
      [
        ...(scene.state.rules.revertAllowed ? [{ label: 'Revert to launch', onClick: revertToLaunch, primary: true }] : []),
        ...revertButtons().slice(1),
        ...leavingButtons().buttons,
      ],
    );
  };
  const showLanded = (event: LandedEvent, first: boolean): void => {
    pauseMenuOpen = true;
    const vessel = activeVessel(scene.state);
    overlay.show(
      first ? `First landing on ${bodyName(event.bodyId)}` : `Landed on ${bodyName(event.bodyId)}`,
      [
        first
          ? `You have landed on ${bodyName(event.bodyId)}. Touchdown at ${formatSpeed(event.descentSpeedMS)}.`
          : `Touchdown at ${formatSpeed(event.descentSpeedMS)}.`,
        // Milestone UX: the first landing on a world says how long and how far the trip was.
        ...(first
          ? [`Mission time ${formatMissionTime(scene.flightStats().flightTimeS)}, about ${formatDistance(distanceTravelledM(scene.flightLog.samples))} traveled. Plant a flag from the capsule's part menu (right click).`]
          : []),
        reportElement(),
      ],
      [
        { label: 'Continue', onClick: closeOverlay, primary: true },
        ...(vessel && canRecover(vessel, sim) ? [{ label: 'Recover vessel', onClick: () => recoverAndLeave(vessel.id) }] : []),
        ...revertButtons(),
        ...leavingButtons().buttons,
      ],
    );
  };

  /** Whether a part named in an event belongs to a booster, looked up on the vessels it may be on. */
  const partOnBooster = (vesselIds: readonly string[], partId: string): boolean =>
    vesselIds.some((id) => {
      const vessel = scene.state.vessels.find((candidate) => candidate.id === id);
      return vessel !== undefined && onBooster(vessel.blueprint, sim.catalog, partId);
    });

  const touchdownSpeeds = new TouchdownSpeeds();
  const onEvents: EventListener = (events, activeVesselId) => {
    audio.play(cuesForEvents(events, activeVesselId, mode === 'flight' && !mapOpen));
    eventsForHints.push(...events);
    if (tutorial) eventsForTutorial.push(...events);
    let landing: LandedEvent | null = null;
    // A landing on sprung legs is told with its touchdown's speed, not the speed it came to rest at (2026-12-12).
    for (const event of touchdownSpeeds.shown(events)) {
      const concernsActive = event.vesselId === activeVesselId;
      const plain = eventMessage(event, concernsActive, bodyName, (id, parentId) => getBody(sim.bodies, id).parentId === parentId, partOnBooster, (id) => getBody(sim.bodies, id).isSpace);
      // Milestone KS: science messages name the subject as the Experiments panel does (biome names from the catalog).
      const message =
        plain && (event.type === 'experimentDone' || event.type === 'resultSent')
          ? {
              ...plain,
              text:
                event.type === 'experimentDone'
                  ? `${subjectName(event.key, sim.catalog)}: stored (${event.worth > 0.05 ? `worth ${formatScience(event.worth)} brought home` : 'nothing left to learn there'})`
                  : `${subjectName(event.key, sim.catalog)}: sent${event.science > 0 ? ` (+${formatScience(event.science)})` : ''}`,
            }
          : plain;
      if (message) messages.show(message.text, message.tone);
      // The report marks what the player was told about the flown vessel, except the warp's comings and goings.
      if (message && concernsActive && !NOT_IN_REPORT.has(event.type)) scene.flightLog.mark(event.timeS, message.text);
      if (event.type === 'firstLanding') pendingFirstLanding = event.bodyId;
      if (event.type === 'warpRefused' && concernsActive) warpRefusal = { reason: event.reason, atMs: performance.now() };
      if (!concernsActive || mode !== 'flight') continue;
      // A small camera shake at lift-off and staging (Milestone UX), never under reduced flashing or the lowest graphics.
      if ((event.type === 'liftoff' || event.type === 'stageSeparated') && settings.screenShake && !settings.reducedFlashing && settings.graphics !== 'low') scene.shake(event.type === 'liftoff' ? 3 : 2);
      if (event.type === 'destroyed') {
        touchdown = noTouchdown();
        // Milestone LF: the crash is seen first: a hard shake, then the end screen after a few seconds.
        if (settings.screenShake && !settings.reducedFlashing && settings.graphics !== 'low') scene.shake(7);
        pendingCrash = { event, waitedS: 0 };
      }
      // A landing after a real flight gets a summary; settling back onto the pad does not.
      // Milestone F: the fastest trip from launch into each gas giant's sphere of influence.
      if (event.type === 'soiChanged' && concernsActive) {
        const launchedAtS = scene.state.vessels.find((vessel) => vessel.id === event.vesselId)?.launchedAtS ?? null;
        records = withGiantArrival(records, event.fromBodyId, event.toBodyId, getBody(sim.bodies, event.toBodyId).gasGiant !== null, launchedAtS === null ? null : event.timeS - launchedAtS);
        // Milestone A: the first trip to another star with real propellant (ship time is home time less the clock's lag).
        const arriving = scene.state.vessels.find((vessel) => vessel.id === event.vesselId);
        const homeS = launchedAtS === null ? null : event.timeS - launchedAtS;
        records = withStarArrival(records, {
          fromStarId: starOf(sim.bodies, event.fromBodyId)?.id ?? null,
          toStarId: starOf(sim.bodies, event.toBodyId)?.id ?? null,
          homeStarId: starOf(sim.bodies, homeId)?.id ?? homeId,
          homeS,
          shipS: homeS === null ? null : homeS - (arriving?.clockLagS ?? 0),
          infinitePropellant: scene.state.rules.infinitePropellant === true,
        });
        // Milestone T: the first visits to the Twins, Lantern and the Maw.
        records = withFirstVisit(records, {
          fromBodyId: event.fromBodyId,
          toBodyId: event.toBodyId,
          homeS,
          shipS: homeS === null ? null : homeS - (arriving?.clockLagS ?? 0),
          infinitePropellant: scene.state.rules.infinitePropellant === true,
        });
        // Milestone I: the first ramjet trip and the first sail trip to another star, kept the same way.
        if (arriving && records.firstStarTrip) {
          const driven = vesselAssembly(arriving, sim.catalog);
          records = withDriveArrival(records, {
            fromStarId: starOf(sim.bodies, event.fromBodyId)?.id ?? null,
            toStarId: starOf(sim.bodies, event.toBodyId)?.id ?? null,
            homeStarId: starOf(sim.bodies, homeId)?.id ?? homeId,
            homeS,
            shipS: homeS === null ? null : homeS - (arriving.clockLagS ?? 0),
            infinitePropellant: scene.state.rules.infinitePropellant === true,
            ramjet: driven.allParts.some((part) => part.def.ramjet !== undefined),
            sail: carriesSail(driven),
          });
        }
      }
      if (event.type === 'landed' && (scene.flightStats().flightTimeS ?? 0) > MIN_FLIGHT_FOR_SUMMARY_S) {
        landing = event;
        records = withLanding(records, event.bodyId);
      }
    }
    if (landing) touchdown = touchedDown({ event: landing, first: pendingFirstLanding === landing.bodyId });
    pendingFirstLanding = null;
  };

  const scene = new FlightScene(sim, emptyWorld(), view, onEvents);

  // ---- Settings --------------------------------------------------------------------------

  let settings = loadSettings();
  const input = new KeyboardInput(settings.bindings);
  /** Puts the settings into effect everywhere they matter. */
  const applySettings = (): void => {
    document.documentElement.style.setProperty('--ui-scale', String(effectiveUiScale(settings.uiScale, window.innerWidth, window.innerHeight)));
    if (settings.colorSafe) document.documentElement.dataset['palette'] = 'safe';
    else delete document.documentElement.dataset['palette'];
    view.setOptions(settings.graphics, settings.reducedFlashing);
    flight3d.setOptions({ tiltDeg: settings.tilt3dDeg, shadows: settings.shadows3d && settings.graphics !== 'low' });
    setRenderScale(pixi, settings.graphics === 'high' ? 1.5 : settings.graphics === 'medium' ? 1.25 : 1);
    if (settings.reducedFlashing) document.documentElement.dataset['reducedFlashing'] = '';
    else delete document.documentElement.dataset['reducedFlashing'];
    if (!settings.hints) hintCard.hide();
    mapView.setColorSafe(settings.colorSafe);
    input.setBindings(settings.bindings);
    audio.setVolumes(settings.audio);
  };
  applySettings();
  // A smaller window may not have room for the chosen interface size.
  window.addEventListener('resize', () =>
    document.documentElement.style.setProperty('--ui-scale', String(effectiveUiScale(settings.uiScale, window.innerWidth, window.innerHeight))),
  );
  /** Opens the settings screen; `back` says where Done returns to. */
  const openSettings = (back: () => void): void => {
    showSettings(overlay, {
      get: () => settings,
      set: (next) => {
        // A click when a volume moves, so the slider can be judged by ear.
        const volumeMoved = next.audio !== settings.audio;
        settings = next;
        saveSettings(settings);
        applySettings();
        if (volumeMoved) audio.click();
      },
      toggleFullscreen: () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => messages.show('This browser did not allow fullscreen.', 'bad'));
      },
      close: back,
    });
  };

  // ---- Moving between places -------------------------------------------------------------

  /**
   * 2026-12-12: the smooth zoom between the views. `mapAfterFlight`: the wheel went out past the flight view's farthest
   * zoom, and the map takes over (gliding on to this zoom) once the flight view's glide reaches its farthest. `flightAfterMap`:
   * the wheel went in on the flown vessel, and the flight view takes over once the map's glide reaches its scale, centred on it.
   */
  let mapAfterFlight: number | null = null;
  let flightAfterMap = false;

  /**
   * `handOverZoom`: the map opened (or closed) by zooming past the flight view's limit, at this zoom, on the flown vessel
   * (Milestone LF); `handOverTarget`: the zoom it then glides on to (2026-12-12).
   */
  const setMapOpen = (open: boolean, handOverZoom?: number, handOverTarget = handOverZoom): void => {
    mapOpen = open;
    mapAfterFlight = null;
    flightAfterMap = false;
    mapView.setOverlay(null);
    mapView.container.alpha = 1;
    if (!open) orbitMenu.hide();
    const flying = mode === 'flight' || mode === 'tracking';
    view.container.visible = (mode === 'flight' || mode === 'spaceCentre') && !open;
    mapView.container.visible = flying && open;
    const flown = activeVessel(scene.state);
    if (open && handOverZoom !== undefined && flown) {
      // Zoomed out of the flight view: the map carries on from the same spot at the same scale.
      mapView.setFocus({ kind: 'vessel', id: flown.id });
      mapView.setZoom(handOverZoom, handOverTarget);
    } else if (!open && handOverZoom !== undefined) {
      scene.setZoom(handOverZoom, handOverTarget);
    } else if (open) {
      // Open on the body being flown around, framed to show the vessel's surroundings.
      const bodyId = flown?.bodyId ?? homeId;
      const around = getBody(sim.bodies, bodyId);
      if (around.isSpace && flown) {
        // Milestone N: between the stars, the vessel in the middle of the Neighborhood, the nearby stars in view.
        mapView.setFocus({ kind: 'vessel', id: flown.id });
        mapView.setZoom(NEIGHBORHOOD_ZOOM);
      } else {
        mapView.setFocus({ kind: 'body', id: bodyId });
        mapView.frameRadius(around.radiusM * 2.2, pixi.screen.width, pixi.screen.height);
      }
      if (mode === 'flight' && !allowed(scene.state.career, sim.catalog).maneuverNodes) {
        messages.show('Planning burns with maneuver nodes needs the Orbital navigation research.');
      }
    }
  };

  /** Changes place. Every change of place is also a moment to autosave, unless told otherwise. */
  const setMode = (next: Mode, andSave = true): void => {
    // Milestone LF: a short fade through black between scenes.
    if (next !== mode) {
      sceneFade.classList.remove('scene-fade-run');
      void sceneFade.offsetWidth;
      sceneFade.classList.add('scene-fade-run');
    }
    mode = next;
    touchdown = noTouchdown();
    mainMenu.element.hidden = next !== 'menu';
    if (next === 'menu') void mainMenu.refresh();
    builderView.container.visible = next === 'builder';
    hud.element.hidden = next !== 'flight';
    builderPanel.element.hidden = next !== 'builder';
    if (next !== 'builder') builderPanel.engineer.element.hidden = true;
    spaceCentre.element.hidden = next !== 'spaceCentre';
    backdrop.show(next === 'menu' ? 'menu' : null);
    // Milestone LF: the space center shows the live launch site of the home world behind its buttons, SFS-style.
    if (next === 'spaceCentre') scene.showLaunchSite(homeId);
    view.container.visible = next === 'flight' || next === 'spaceCentre';
    trackingPanel.element.hidden = next !== 'tracking';
    builder.setActive(next === 'builder');
    audio.setMood(MOODS_BY_MODE[next]);
    hintCard.hide();
    eventsForHints = [];
    messages.clear();
    closeOverlay();
    // The tracking station is the map; a flight starts in the flight view.
    setMapOpen(next === 'tracking');
    if (andSave) autosave();
  };

  /** Stops flying and goes to the space centre, the tracking station or the builder; a vessel that cannot be left on its own is removed. */
  const leaveTo = (place: 'spaceCentre' | 'tracking' | 'builder'): void => {
    const vessel = activeVessel(scene.state);
    if (vessel && leaveBlocker(scene.state, sim)) scene.applyNow({ type: 'removeVessel', vesselId: vessel.id });
    scene.applyNow({ type: 'leaveFlight' });
    beforeLaunch = null;
    setMode(place);
  };
  /** Leaves for `place`, asking first when the flown vessel cannot be left on its own (leaving then loses it). */
  const leaveAsking = (place: 'spaceCentre' | 'tracking' | 'builder'): void => {
    const { blocker, exits } = exitsNow();
    if (!blocker) {
      leaveTo(place);
      return;
    }
    const undo = exits.revertTo.length > 0 ? ' "Revert to space center" or "Revert to builder" undoes the launch instead.' : '';
    void askConfirm(`${STAY_REASONS[blocker]}${undo}`, { title: 'Leave this flight?', confirmLabel: 'Leave and lose it', danger: true }).then((yes) => {
      if (yes) leaveTo(place);
    });
  };
  /** Says what a recovery paid, after a change of place has cleared the messages. */
  const announcePayout = (before: WorldState, after: WorldState): void => {
    if (!before.career || !after.career) return;
    const funds = after.career.funds - before.career.funds;
    const science = after.career.science - before.career.science;
    if (funds <= 0 && science <= 0) return;
    messages.show(`Recovery paid ${funds > 0 ? formatFunds(funds) : ''}${funds > 0 && science > 0 ? ' and ' : ''}${science > 0 ? formatScience(science) : ''}`, 'good');
  };
  const recoverAndLeave = (vesselId: string): void => {
    const before = scene.state;
    scene.applyNow({ type: 'removeVessel', vesselId });
    const after = scene.state;
    leaveTo('spaceCentre');
    announcePayout(before, after);
    overlay.show('Flight report', [reportElement()], [{ label: 'Continue', onClick: closeOverlay, primary: true }]);
  };
  /** Recovers the flown vessel if it is landed at home: from the HUD button or the pause menu, also after Continue on the landing screen. */
  const recoverFlown = (): void => {
    const vessel = mode === 'flight' ? activeVessel(scene.state) : undefined;
    if (vessel && canRecover(vessel, sim)) recoverAndLeave(vessel.id);
  };
  /** The end screen the player held back (setting "End screen after a landing or crash" off), shown now. */
  const endHeldFlight = (): void => {
    const held = holdEnd;
    holdEnd = null;
    if (!held) return;
    if (held.kind === 'landed') showLanded(held.event, held.first);
    else showFlightEnded(held.event);
  };
  /** A landing, crash or first landing waiting to be shown belongs to the flight a revert undoes. */
  const forgetFlightEnd = (): void => {
    touchdown = noTouchdown();
    pendingCrash = null;
    holdEnd = null;
    pendingFirstLanding = null;
    warpRefusal = null;
  };
  /** The records as they were before the last "revert to launch", for "Undo revert". */
  let recordsBeforeRevert: GameRecords | null = null;
  const revertBack = (kind: 'burn' | number): void => {
    scene.revertBack(kind);
    recordsBeforeRevert = null;
    forgetFlightEnd();
    messages.clear();
    closeOverlay();
  };
  /** 2026-12-16: back to where the flight was before the last revert. */
  const undoRevert = (): void => {
    scene.undoRevert();
    if (recordsBeforeRevert) records = recordsBeforeRevert;
    recordsBeforeRevert = null;
    forgetFlightEnd();
    messages.clear();
    closeOverlay();
  };
  const revertToLaunch = (): void => {
    scene.revertToLaunch();
    // Records set by the flight undone go too (2026-12-16, the user: "make sure everything else resets when reverting").
    recordsBeforeRevert = records;
    if (recordsAtLaunch) records = recordsAtLaunch;
    forgetFlightEnd();
    messages.clear();
    closeOverlay();
  };
  /** Back to the builder (with the design as it was) or the space center, with the world as it was before the launch. */
  const revertToPreLaunch = (place: 'builder' | 'spaceCentre'): void => {
    if (beforeLaunch) scene.load(beforeLaunch);
    beforeLaunch = null;
    setMode(place);
  };

  /** Why a launch was refused, in words. */
  const refusalText = (refusal: LaunchRefusal): string => {
    switch (refusal.kind) {
      case 'locked':
        return refusal.issues.join(' ');
      case 'tooHeavy':
        return `It weighs ${formatMass(refusal.massKg)}, but the launchpad takes at most ${formatMass(refusal.limitKg)}. Upgrade it in Mission control.`;
      case 'tooExpensive':
        return `It costs ${formatFunds(refusal.costFunds)}, and you have ${formatFunds(refusal.funds)}. Recover vessels and reach milestones to earn more.`;
    }
  };

  /** Puts a design on the pad and starts the flight, offering to recover a vessel already standing there. */
  const launch = (design: Blueprint, from: Mode): void => {
    const world = scene.state;
    const onPad = vesselOnPad(world, homeId, sim);
    // Recovering what stands on the pad pays for it in a career, which may make the launch affordable.
    const cleared = onPad ? applyCommand(world, { type: 'removeVessel', vesselId: onPad.id }, sim).world : world;
    // The guided first launch in a Career or Science game flies the starter rocket on loan (2026-12-01): free, no research needed.
    const loaned = onLoan();
    const lockedOnLoan = loaned ? lockedIssues(design, loanRules(), sim.catalog) : [];
    const refusal: LaunchRefusal | null = loaned ? (lockedOnLoan.length > 0 ? { kind: 'locked', issues: lockedOnLoan } : null) : launchRefusal(cleared, design, sim);
    if (refusal) {
      overlay.show('Cannot launch', [refusalText(refusal)], [{ label: 'Back', onClick: closeOverlay, primary: true }]);
      return;
    }
    const go = (start: WorldState): void => {
      // The builder reopens with the rocket that was last launched.
      if (from !== 'builder' && !tutorial) builder.open(design);
      // Reverting to the builder or the space center returns to the world as it was, money and all, wherever the launch was made from.
      beforeLaunch = world;
      scene.load(loaned ? launchLoaned(start, design, homeId, sim) : launchDesign(start, design, homeId, sim));
      if (loaned) messages.show('The starter rocket is on loan for the tutorial: this launch is free.', 'good');
      recordsAtLaunch = records;
      setMode('flight');
      announcePayout(world, start);
    };
    if (!onPad) {
      go(world);
      return;
    }
    overlay.show(
      'The launch pad is in use',
      [`${onPad.name} is standing on the pad. Recover it to make room for ${design.name}?`],
      [
        { label: `Recover ${onPad.name} and launch`, onClick: () => go(cleared), primary: true },
        { label: 'Cancel', onClick: closeOverlay },
      ],
    );
  };

  // ---- The builder ------------------------------------------------------------------------

  // Every change to the design is saved, so it survives a reload.
  let saveTimer = 0;
  const saveWorkbenchSoon = (workbench: Workbench): void => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      library.saveWorkbench(workbench).catch((error: unknown) => console.error(error));
    }, 400);
  };
  /** The design library: `onLoad` says what loading a design does (open it in the builder, or launch it). */
  const openLibrary = (onLoad: (design: Blueprint) => void, title?: string, onAdd?: (piece: Blueprint) => void): void => {
    void showLibrary(
      overlay,
      {
        list: () => library.list(),
        load: async (id) => {
          const design = await library.load(id);
          closeOverlay();
          onLoad(design);
        },
        rename: (id, name) => library.rename(id, name),
        remove: (id) => library.delete(id),
        card: async (id) => {
          try {
            const design = await library.load(id);
            const assembly = assemble(design, catalog);
            const cost = designCost(design, catalog);
            const stats = vesselStats(staged(design, catalog), catalog, { gravityMS2: 9.81 });
            return { svg: designOutlineSvg(assembly), massKg: cost.massKg, parts: design.parts.length, deltaVMS: stats.totalVacuumDeltaVMS, costFunds: cost.totalFunds };
          } catch {
            return null;
          }
        },
        // Subassemblies are added to the rocket on the builder's table; elsewhere (the launchpad) they are not listed.
        ...(onAdd
          ? {
              add: async (id: string) => {
                const piece = await library.load(id);
                closeOverlay();
                onAdd(piece);
              },
            }
          : {}),
        close: closeOverlay,
      },
      title,
    );
  };
  const builderPanel: BuilderPanel = new BuilderPanel(catalog.partList, {
    researchFor: (partId) => {
      if (!scene.state.career) return null;
      const node = sim.catalog.tech.find((candidate) => candidate.unlocks.parts?.includes(partId));
      return node ? { name: node.name, costScience: node.costScience } : null;
    },
    openResearchFor: (partId) => {
      if (!scene.state.career || overlay.open) return;
      openResearchAt(sim.catalog.tech.find((candidate) => candidate.unlocks.parts?.includes(partId))?.id ?? null);
    },
    beginPaletteDrag: (partId, event) => builder.beginPaletteDrag(partId, event),
    carryPalettePart: (partId) => builder.carryPaletteSticky(partId),
    rename: (name) => builder.rename(name),
    setThrustLimit: (fraction, done) => builder.setThrustLimit(fraction, done),
    undo: () => builder.undo(),
    redo: () => builder.redo(),
    newDesign: () => {
      if (builder.looseCount === 0) builder.startNew();
      else void askConfirm('Discard the loose sections on the table?', { title: 'New design', confirmLabel: 'Discard', danger: true }).then((yes) => { if (yes) builder.startNew(); });
    },
    saveDesign: () => {
      if (builder.blank) {
        messages.show('The table is empty: place a part first.');
        return;
      }
      library
        .save(builder.design)
        .then(() =>
          messages.show(
            `Saved "${builder.design.name}" to your designs${builder.looseCount > 0 ? ' (the loose sections stay on the table and are not saved)' : ''}`,
            'good',
          ),
        )
        .catch((error: unknown) => messages.show(`Could not save: ${error instanceof Error ? error.message : String(error)}`, 'bad'));
    },
    openLibrary: () =>
      openLibrary(
        (design) => {
          if (builder.looseCount === 0) builder.open(design);
          else void askConfirm('Discard the loose sections on the table?', { title: 'Open design', confirmLabel: 'Discard', danger: true }).then((yes) => { if (yes) builder.open(design); });
        },
        undefined,
        (piece) => builder.carryPiece(piece),
      ),
    deleteSelected: () => builder.deleteSelected(),
    toggleSymmetry: () => builder.toggleSymmetry(),
    setCrossfeed: (on) => builder.setCrossfeed(on),
    setStage: (partId, stage) => builder.setStage(partId, stage),
    moveToStage: (partId, move) => builder.moveToStage(partId, move),
    highlightPart: (partId) => builder.highlightPart(partId),
    resetStaging: () => builder.resetStaging(),
    selectStage: (stage) => builder.selectStage(stage),
    setEngineerBody: (bodyId) => builder.setEngineerBody(bodyId),
    launch: () => {
      if (builder.issues.length > 0) return;
      // The pre-launch checklist (Milestone UX): its warnings ask first; the other notes (loose sections, an engine off center) do not.
      const checklist = builder.checklist;
      if (builder.looseCount > 0) builder.flashLoose();
      if (checklist.length === 0) {
        launch(builder.design, 'builder');
        return;
      }
      void askConfirm(`${checklist.join('\n')}\n\nLaunch anyway?`, { title: 'Before you launch', confirmLabel: 'Launch anyway' }).then((yes) => {
        if (yes) launch(builder.design, 'builder');
      });
    },
    back: () => setMode('spaceCentre'),
    deltaVMap: () => openDeltaVMap(),
    toggleEngineer: () => builder.toggleEngineerPanel(),
    menuAction: (action) => {
      if (action.kind === 'subassembly') {
        const piece = builder.selectedPiece();
        if (!piece) return;
        library
          .saveSubassembly(piece)
          .then(() => messages.show(`Saved "${piece.name}" as a subassembly: Designs → Add to rocket puts it on any rocket`, 'good'))
          .catch((error: unknown) => messages.show(`Could not save: ${error instanceof Error ? error.message : String(error)}`, 'bad'));
        return;
      }
      builder.applyMenuAction(action);
    },
  });
  void partThumbnails(pixi, catalog)
    .then((urls) => builderPanel.setThumbnails(urls))
    .catch((error: unknown) => console.error(error));
  const builder = new BuilderScene(sim, openingDesign, builderView, builderPanel, pixi.canvas, saveWorkbenchSoon);

  builder.snapTankSizes = () => settings.snapTankSizes;

  /** Why the open design cannot be launched in this career, beyond research: its mass and its cost. */
  const launchIssues = (funds: number, limitKg: number): string[] => {
    if (builder.blank) return [];
    const cost = designCost(builder.design, sim.catalog, scene.state.rules.partCostMult);
    const issues: string[] = [];
    if (cost.massKg > limitKg) issues.push(`Too heavy for the launchpad: ${formatMass(cost.massKg)}, and it takes ${formatMass(limitKg)}. Research a bigger launchpad to raise the limit.`);
    if (!scene.state.rules.scienceMode && cost.totalFunds > funds) issues.push(`Costs ${formatFunds(Math.ceil(cost.totalFunds))}, and you can spend ${formatFunds(Math.floor(funds))}.`);
    return issues;
  };
  /** The design's cost and mass against the funds and the launchpad, for the builder in a career. */
  const builderCareerText = (funds: number, limitKg: number): string => {
    // Science games: no money, so only the launchpad's limit (set by research) matters.
    const padText = Number.isFinite(limitKg) ? formatMass(limitKg) : 'any weight';
    if (scene.state.rules.scienceMode) return builder.blank ? `Launchpad takes ${padText}` : `Mass ${formatMass(designCost(builder.design, sim.catalog).massKg)} of ${padText}`;
    if (builder.blank) return `Funds ${formatFunds(funds)} · Launchpad takes ${padText}`;
    const cost = designCost(builder.design, sim.catalog, scene.state.rules.partCostMult);
    return `Cost ${formatFunds(cost.totalFunds)} of ${formatFunds(funds)} · Mass ${formatMass(cost.massKg)} of ${padText}`;
  };

  // ---- The space centre and the tracking station ----------------------------------------

  const spaceCentre: SpaceCentre = new SpaceCentre({
    openBuilder: () => setMode('builder'),
    openLaunchpad: () => openLibrary((design) => launch(design, 'spaceCentre'), 'Choose a design to launch'),
    openTrackingStation: () => setMode('tracking'),
    openResearch: () => openResearchAt(null),
    openRecords: () => {
      if (!overlay.open) overlay.show('Records', [recordsElement(records, bodyName, (timeS) => formatGameDate(timeS, dayLengthS))], [{ label: 'Close', onClick: closeOverlay, primary: true }]);
    },
    openMissionControl: () => {
      if (!scene.state.career) return;
      showMissionControl(overlay, {
        career: () => scene.state.career!,
        catalog: sim.catalog,
        fundsFloor: () => fundsFloor(scene.state.career!, sim),
        homeBodyId: homeId,
        scienceMode: scene.state.rules.scienceMode,
        close: () => {
          closeOverlay();
          autosave();
        },
      });
    },
    saveGame: () => showSaveDialog(closeOverlay),
    loadGame: () => showLoadDialog(closeOverlay),
    mainMenu: quitToMenu,
  });

  // ---- The main menu ----------------------------------------------------------------------

  const startNewGame = (
    name: string,
    kind: 'career' | 'sandbox' | 'science',
    preset: RulePreset,
    heatMultiplier: number,
    engineHeat: boolean,
    extras?: GameExtras,
  ): void => {
    const career = kind !== 'sandbox';
    store.createGame(name, kind).then(
      (game) => {
        currentGame = game;
        const preRules = rulesFor(preset, sim.catalog, kind === 'science');
        // A value moved off the preset's makes the rules Custom (Standard values for a sandbox).
        const base = career ? preRules : STANDARD_RULES;
        const costMult = extras?.partCostMult ?? base.partCostMult;
        const scienceMult = extras?.scienceRewardMult ?? base.scienceRewardMult;
        const moved = heatMultiplier !== base.heatMultiplier || engineHeat !== base.engineHeat || Math.abs(costMult - base.partCostMult) > 1e-9 || Math.abs(scienceMult - base.scienceRewardMult) > 1e-9;
        const chosen = moved ? { ...base, preset: 'custom' as const, heatMultiplier, engineHeat, partCostMult: costMult, scienceRewardMult: scienceMult } : base;
        // Reliability, RCS and the sandbox cheats are present only when turned on, so a game without them has exactly the rules it always had.
        const rules = {
          ...chosen,
          ...(extras?.ignitionFailureChance ? { ignitionFailureChance: extras.ignitionFailureChance } : {}),
          ...(extras?.engineShutdownPerHour ? { engineShutdownPerHour: extras.engineShutdownPerHour } : {}),
          ...(extras?.noRcs ? { rcsDisabled: true as const } : {}),
          ...(extras?.fusionTanks === 'full' ? { fusionTanksFull: true } : extras?.fusionTanks === 'empty' ? { fusionTanksFull: false } : {}),
          ...(!career && extras?.infinitePropellant ? { infinitePropellant: true as const } : {}),
          ...(!career && extras?.noCrashDamage ? { noCrashDamage: true as const } : {}),
        };
        scene.load(career ? { ...emptyWorld(), career: withScienceFacilities(newCareer(sim.catalog, rules.startFundsMult), sim.catalog, kind === 'science'), rules } : { ...emptyWorld(), rules });
        records = emptyRecords();
        beforeLaunch = null;
        // A new game starts with a bare table: just the grid.
        builder.startNew();
        setMode('spaceCentre');
        // Every mode offers the tutorial (2026-12-01); a Career or Science game flies the starter rocket on loan.
        if (career) showCareerIntro(kind === 'science', settings.tutorial ? offerTutorial : closeOverlay);
        else if (settings.tutorial) offerTutorial();
      },
      (error: unknown) => messages.show(`Could not start a game: ${errorText(error)}`, 'bad'),
    );
  };
  const showCareerIntro = (science: boolean, then: () => void): void => {
    overlay.show(
      science ? 'A new science game' : 'A new career (incomplete)',
      science
        ? [
            'There is no money here: every part is free, every building is fully upgraded, and science pays for research. You start with a capsule, a parachute, small tanks and one engine.',
            'Science comes only from experiments, as in KSP: run the capsule\'s crew report (and instruments, once researched) in each situation and biome from the Experiments panel, then send the results or, for their full value, bring them home. Spend science in Research; see what is left to collect in Mission control.',
            'The space center shows your next goal at the top.',
          ]
        : [
            'Career mode is not finished: money, contracts and facilities are still being worked on and will change. It can be played as it is.',
            `You have ${formatFunds(sim.catalog.career.startFunds)} and a small rocket's worth of research: a capsule, a parachute, small tanks and one engine.`,
            'Fly to earn science and reach milestones for funds. Bring capsules home under the parachute: recovery pays back most of a rocket, more if it lands near the pad, and the science it carries.',
            'Spend science in Research, and see the milestones in Mission control. The space center shows your next goal at the top.',
          ],
      [{ label: 'To the space center', onClick: then, primary: true }],
    );
  };
  /** Opens a game at its latest save (the space center if it has none yet). */
  const playGame = async (game: GameRecord): Promise<void> => {
    const latest = (await store.listSaves(game.id))[0];
    if (latest) await loadSave(game, latest.id);
    else {
      currentGame = game;
      scene.load(emptyWorld());
      setMode('spaceCentre');
    }
  };
  const mainMenu = new MainMenu(overlay, dayLengthS, {
    continueGame: () => {
      void (async () => {
        const game = (await store.listGames())[0];
        if (game) await playGame(game);
      })().catch((error: unknown) => messages.show(errorText(error), 'bad'));
    },
    playGame: (game) => {
      void playGame(game).catch((error: unknown) => messages.show(errorText(error), 'bad'));
    },
    newGame: startNewGame,
    presetHeatMultiplier: (preset) => sim.catalog.career.rulePresets[preset].heatMultiplier,
    openSettings: () => openSettings(() => overlay.hide()),
    listGames: () => store.listGames(),
    listSaves: (gameId) => store.listSaves(gameId),
    loadSave,
    deleteSave: async (saveId) => void (await store.deleteSave(saveId)),
    deleteGame: (gameId) => store.deleteGame(gameId),
    exportGame: async (gameId) => {
      const { fileName, data } = await store.exportGame(gameId);
      downloadJson(fileName, data);
    },
    importGame: async () => {
      const file = await pickJsonFile();
      if (!file) return null;
      const game = await store.importGame(file.data, `"${file.name}"`);
      return `Imported "${game.name}". It is now in Saved games.`;
    },
    exportDesigns: async () => downloadJson('rocket-designs.deltahorizon.json', await library.exportAll()),
    importDesigns: async () => {
      const file = await pickJsonFile();
      if (!file) return null;
      const count = await library.importAll(file.data, `"${file.name}"`);
      return count === 1 ? 'Imported 1 design.' : `Imported ${count} designs.`;
    },
  });
  // 2026-12-18: the menu names the scene drawn behind it.
  backdrop.onScene = (caption) => mainMenu.showScene(caption);
  const trackingPanel = new TrackingPanel({
    fly: (id) => {
      scene.applyNow({ type: 'switchVessel', vesselId: id });
      if (scene.state.activeVesselId === id) {
        beforeLaunch = null;
        setMode('flight');
      }
    },
    focus: (id) => mapView.setFocus({ kind: 'vessel', id }),
    remove: (id) => scene.applyNow({ type: 'removeVessel', vesselId: id }),
    back: () => setMode('spaceCentre'),
  });

  /** A few words on where a vessel is, for the tracking station's list. */
  const describeVessel = (vessel: VesselState): string => {
    const readouts = flightReadouts(vessel, scene.state.timeS, sim);
    if (readouts.landed) return `Landed on ${readouts.bodyName}`;
    if (readouts.apoapsisAltitudeM === null) return `Escaping ${readouts.bodyName}`;
    if ((readouts.periapsisAltitudeM ?? 0) < 0) return `On a path into ${readouts.bodyName}`;
    return `Orbiting ${readouts.bodyName}, ${formatDistance(readouts.periapsisAltitudeM ?? 0)} × ${formatDistance(readouts.apoapsisAltitudeM)}`;
  };
  const clockText = (): string => {
    const tuning = sim.catalog.tuning;
    const factor = warpFactor(scene.state, tuning);
    // Milestone R: above 1% of c the level is a rate of the crew's time; home time runs γ times faster, and both are shown.
    const gamma = crewGamma(scene.state, sim);
    const rate = gamma === null ? `${factor.toLocaleString('en-US')}×` : `${factor.toLocaleString('en-US')}× ship · ${Math.round(factor * gamma).toLocaleString('en-US')}× home`;
    const warp = `${rate}${isRailsWarp(scene.state, tuning) ? ' rails' : ''}`;
    return `${formatGameDate(scene.state.timeS, dayLengthS)}\nTimewarp ${warp}`;
  };

  ui.append(
    hud.element,
    mainMenu.element,
    spaceCentre.element,
    builderPanel.element,
    builderPanel.engineer.element,
    trackingPanel.element,
    messages.element,
    hintCard.element,
    hintCard.ringElement,
    tutorialCard.element,
    tutorialCard.ringElement,
    overlay.element,
  );

  // ---- The guided first launch -------------------------------------------------------------

  /** The research screen, on a chosen node or the first one ready (null). Research marks the node's parts new in the builder. */
  const openResearchAt = (nodeId: string | null): void => {
    if (!scene.state.career) return;
    showResearch(
      overlay,
      {
        career: () => scene.state.career!,
        catalog: sim.catalog,
        research: (techId) => {
          const before = scene.state.career?.researched.length ?? 0;
          scene.applyNow({ type: 'research', techId });
          if ((scene.state.career?.researched.length ?? 0) > before) markNewParts(sim.catalog.tech.find((node) => node.id === techId)?.unlocks.parts ?? []);
        },
        scienceMode: scene.state.rules.scienceMode,
        close: () => {
          closeOverlay();
          autosave();
        },
      },
      nodeId,
    );
  };
  /** Parts researched in this game and not yet used in a design (2026-12-01), kept in this browser. */
  let newParts: readonly string[] = [];
  let newPartsGameId: string | null = null;
  const currentNewParts = (): readonly string[] => {
    const id = currentGame?.id ?? null;
    if (id !== newPartsGameId) {
      newPartsGameId = id;
      newParts = id ? loadNewParts(id) : [];
    }
    return newParts;
  };
  const markNewParts = (added: readonly string[], used: ReadonlySet<string> = new Set()): void => {
    const list = currentNewParts();
    const next = updatedNewParts(list, added, used);
    if (next === list) return;
    newParts = next;
    if (currentGame) saveNewParts(currentGame.id, next);
  };
  /** The space center's next goal (2026-12-01): the first unreached milestone in the suggested order, with its reward at this game's rates. */
  const goalCard = (): { name: string; how: string; reward: string } | null => {
    const career = scene.state.career;
    if (!career) return null;
    const id = nextGoal(career.milestones);
    if (!id) return null;
    const reward = sim.catalog.career.milestones[id];
    const rules = scene.state.rules;
    const science = formatScience(reward.science * rules.scienceRewardMult);
    // Science games (Milestone KS): milestones are achievements, paying nothing.
    return { name: MILESTONE_LABELS[id], how: MILESTONE_HOW[id], reward: rules.scienceMode ? 'Achievement: science comes from experiments' : `${formatFunds(reward.funds * rules.fundsRewardMult)} · ${science}` };
  };
  /** Whether the starter rocket is on loan: the tutorial is running in a Career or Science game (2026-12-01). */
  const onLoan = (): boolean => tutorial !== null && scene.state.career !== null;
  /** What the career allows, widened by the lent starter rocket's parts. */
  const loanRules = (): Allowed => withLoan(allowed(scene.state.career, sim.catalog), rocket, sim.catalog);
  const endTutorial = (): void => {
    tutorial = null;
    eventsForTutorial = [];
    tutorialCard.hide();
  };
  const offerTutorial = (): void => {
    overlay.show(
      'Guided first launch',
      [
        'Would you like a short tutorial? It walks you through a first flight with the starter rocket: launching, dropping the stages and landing under the parachute.',
        ...(scene.state.career
          ? [
              scene.state.rules.scienceMode
                ? 'In this game the starter rocket is on loan for the tutorial: its parts may be flown before they are researched, and the science and milestones it earns are yours.'
                : 'In this game the starter rocket is on loan for the tutorial: it costs nothing, and its parts may be flown before they are researched. Recovering it pays no part of its cost back, but the science and milestones it earns are yours.',
            ]
          : []),
        'It puts the starter rocket in the builder, in place of the design open there now: if you want to keep that design, choose No thanks, save it to your designs in the builder, then start a new game.',
        'You can turn the tutorial offer off in Settings.',
      ],
      [
        {
          label: 'Start the tutorial',
          primary: true,
          onClick: () => {
            closeOverlay();
            // The tutorial is written for the starter rocket.
            builder.open(rocket);
            tutorial = TUTORIAL_START;
            // Milestone LF: the tutorial points at rows in the Flight data window, so it must be open.
            hud.showWindow('flightData');
            eventsForTutorial = [];
          },
        },
        { label: 'No thanks', onClick: closeOverlay },
      ],
    );
  };
  /** Moves the tutorial on and shows its current step. */
  const updateTutorial = (readouts: FlightReadouts | null): void => {
    if (!tutorial) return;
    if (mode === 'menu') {
      endTutorial();
      return;
    }
    const events = eventsForTutorial;
    eventsForTutorial = [];
    const vessel = mode === 'flight' ? activeVessel(scene.state) : undefined;
    tutorial = advanceTutorial(tutorial, {
      mode,
      engineerPanelOpen: builder.engineerOpen,
      readouts: mode === 'flight' ? readouts : null,
      events,
      activeVesselId: scene.state.activeVesselId,
      decouplersLeft: vessel ? vessel.blueprint.parts.filter((part) => sim.catalog.parts[part.partId]?.decoupler).length : 0,
    });
    const step = currentStep(tutorial);
    if (!step) {
      endTutorial();
      return;
    }
    const key = (action: Action): string => `[${describeAction(settings.bindings, action)}]`;
    const number = TUTORIAL_STEPS.indexOf(step) + 1;
    const state = tutorial;
    tutorialCard.element.classList.toggle('guide-left', mode === 'builder');
    tutorialCard.show({
      kicker: number > 0 ? `Tutorial · ${number} of ${TUTORIAL_STEPS.length}` : 'Tutorial',
      title: step.title,
      body: step.body(key),
      target: step.target,
      buttons:
        step.id === 'finished'
          ? [{ label: 'Finish', onClick: endTutorial, primary: true }]
          : [
              { label: 'Skip tutorial', onClick: endTutorial },
              ...(step.done || step.id === 'lost' ? [] : [{ label: 'Next', onClick: () => (tutorial = nextStep(state)), primary: true }]),
            ],
    });
  };

  // ---- One-time hints ----------------------------------------------------------------------

  /** Shows the next hint that is due, if any, and remembers it so it is never shown again. */
  /** What the Milestone 7 hints look for on the flown vessel: a target, RCS blocks, tanks to pump between. */
  const flownForHints = (inFlight: boolean): Pick<HintContext, 'hasTarget' | 'hasRcs' | 'canPump' | 'docked' | 'probe' | 'unsentScience' | 'gasGiant' | 'gasGiantFuel' | 'fusionBoilOff'> => {
    const vessel = inFlight ? activeVessel(scene.state) : undefined;
    // Once all of them have been shown (or hints are off) there is nothing to look for.
    if (!vessel || !settings.hints || (['target', 'rcs', 'pump', 'docked', 'probePower', 'noLink', 'gasGiant', 'fusionBoilOff'] as const).every((id) => settings.hintsSeen.includes(id))) return {};
    const assembly = vesselAssembly(vessel, sim.catalog);
    const tanks = assembly.allParts.filter((part) => part.propellantCapacityKg > 0);
    // Milestone F: at a gas giant, and fusion fuel boiling away (a fusion tank that holds fuel and is not cooled).
    const giant = getBody(sim.bodies, vessel.bodyId).gasGiant;
    const fusionHeld = sim.catalog.tuning.fusion !== undefined && assembly.allParts.some((part) => part.fuel !== undefined && part.def.tank && (vessel.propellant[part.instanceId] ?? 0) > 0);
    const boiling =
      fusionHeld &&
      [...(() => {
        // Milestone N: from the vessel's own star (none between the stars: boil-off at its floor).
        const star = starDistance(sim.bodies, vessel.bodyId, { x: 0, y: 0 }, scene.state.timeS);
        return boilOffRates(assembly, star.distanceM, sim, star.luminosity);
      })()].some(
        ([id, rate]) => rate > 0 && (vessel.propellant[id] ?? 0) > 0,
      );
    return {
      ...(giant ? { gasGiant: true, gasGiantFuel: giant.harvest.fuel } : {}),
      ...(boiling ? { fusionBoilOff: true } : {}),
      probe: powerSummary(assembly).probeOnly,
      // Milestone KS: results on board that cannot be sent (no link or charge).
      unsentScience: scene.state.career !== null && storedRows(vessel, scene.state, sim).some((row) => row.sending !== 'ok'),
      hasTarget: liveTarget(scene.state) !== null,
      hasRcs: assembly.sideParts.some((part) => part.def.rcs !== undefined),
      canPump: tanks.some((tank) => pumpableTanks(assembly, tank.instanceId).length > 1),
      docked: vessel.docked.length > 0,
    };
  };
  const checkHints = (readouts: FlightReadouts | null): void => {
    // One card at a time: hints wait while the tutorial is showing. Events wait with them
    // (all but the latest few hundred), so a moment that passed meanwhile is not missed.
    if ((mode !== 'flight' && mode !== 'builder') || overlay.open || hintCard.open || tutorialCard.open) {
      if (eventsForHints.length > 500) eventsForHints = eventsForHints.slice(-500);
      return;
    }
    // In the builder only the builder's own hint can be due; flight events wait for the next flight check.
    const inFlight = mode === 'flight';
    const events = inFlight ? eventsForHints : [];
    if (inFlight) eventsForHints = [];
    const context: HintContext = {
      readouts,
      homeBodyId: homeId,
      atmosphereTopM: readouts ? (getBody(sim.bodies, readouts.bodyId).atmosphere?.topAltitudeM ?? null) : null,
      mapOpen: inFlight && mapOpen,
      encounterBodyId: inFlight && mapOpen ? scene.plannedEncounter() : null,
      events,
      activeVesselId: scene.state.activeVesselId,
      maneuverNodes: allowed(scene.state.career, sim.catalog).maneuverNodes,
      sasFollowsVelocity: allowed(scene.state.career, sim.catalog).sasModes.includes('prograde'),
      offCentreThrust: mode === 'builder' && builder.offCentreWarning,
      looseParts: mode === 'builder' && builder.looseCount > 0,
      ...flownForHints(inFlight),
    };
    const next = dueHints(context, settings.hintsSeen, settings.hints)[0];
    if (!next) return;
    settings = { ...settings, hintsSeen: [...settings.hintsSeen, next] };
    saveSettings(settings);
    const text = hintText(next, (action) => `[${describeAction(settings.bindings, action)}]`, bodyName, context);
    // In the builder the panel is on the right, so the card goes to the left (as the tutorial's does).
    hintCard.element.classList.toggle('guide-left', mode === 'builder');
    hintCard.show({
      kicker: 'Hint',
      title: text.title,
      body: [text.body],
      buttons: [
        {
          label: 'Turn hints off',
          onClick: () => {
            settings = { ...settings, hints: false };
            saveSettings(settings);
            applySettings();
          },
        },
        { label: 'Got it', onClick: () => hintCard.hide(), primary: true },
      ],
    });
  };

  // ---- Mouse and keys -----------------------------------------------------------------------

  pixi.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (mode !== 'flight' && mode !== 'tracking') return;
      // 2026-12-16 (the user): the wheel always zooms, also over a node's handles; handles are set by dragging only.
      // Milestone LF (SFS style): one continuous zoom. Out past the flight view's farthest, the map takes over at the same
      // scale on the flown vessel; back in on the vessel past that scale, the flight view takes over again.
      // 2026-12-12: every step glides in over a few frames, and the views hand over when the glide reaches the meeting scale.
      const flown = mode === 'flight' && !overlay.open ? activeVessel(scene.state) : undefined;
      if (mapOpen) {
        // Toward the mouse, like SFS's map; 2026-12-13: zooming in near the flown vessel follows it, and near the flight
        // view's scale the zoom eases onto it, blended smoothly with the mouse, so the view never jumps between the two.
        mapView.setCraftZoom(flown ? MIN_ZOOM : null);
        mapView.zoomBy(event.deltaY, event.clientX, event.clientY);
        flightAfterMap = settings.zoomIntoMap && Boolean(flown) && event.deltaY < 0 && mapView.followsCraft;
      } else if (settings.zoomIntoMap && flown && event.deltaY > 0 && (scene.atFarthestZoom || mapAfterFlight !== null)) {
        mapAfterFlight = Math.max(MAP_MIN_ZOOM, (mapAfterFlight ?? MIN_ZOOM) * Math.exp(-event.deltaY * 0.0015));
        scene.zoomBy(event.deltaY);
      } else {
        mapAfterFlight = null;
        scene.zoomBy(event.deltaY);
      }
    },
    { passive: false },
  );
  const orbitMenu = new OrbitMenu();
  /** Takes the controls of another vessel (from the map or the flight view's right-click menu); the sim refuses while the flown one burns. */
  const switchTo = (vesselId: string): void => {
    const before = scene.state.activeVesselId;
    scene.applyNow({ type: 'switchVessel', vesselId });
    if (scene.state.activeVesselId === before) messages.show('You cannot leave a vessel while its engine is running or its RCS is firing.');
    else messages.show(`Flying ${scene.state.vessels.find((vessel) => vessel.id === scene.state.activeVesselId)?.name ?? 'the vessel'}`, 'info');
  };
  const offerVesselChoices = (vesselId: string, name: string, screenX: number, screenY: number): void => {
    const target = liveTarget(scene.state);
    const isTarget = target !== null && target.kind === 'vessel' && target.id === vesselId;
    orbitMenu.show(screenX, screenY, [
      { label: `Switch to ${name}`, onChoose: () => switchTo(vesselId) },
      isTarget ? { label: 'Clear target', onChoose: () => scene.queue({ type: 'setTarget', kind: null }) } : { label: 'Set as target', onChoose: () => scene.queue({ type: 'setTarget', kind: 'vessel', id: vesselId }) },
    ]);
  };
  /** A click on the orbit: place (or move) the node there, or warp there. Warp-to needs no research; nodes do. */
  const onOrbitClick = (nu: number, screenX: number, screenY: number, orbit = 0): void => {
    if (mode !== 'flight') return;
    const canEditNode = allowed(scene.state.career, sim.catalog).maneuverNodes;
    const choices: OrbitMenuChoice[] = [];
    // A later patch (past a change of sphere, 2026-12-01) can only be warped to: a node goes on the orbit being flown.
    if (orbit === 0 && canEditNode && scene.canPlaceOnOrbit) {
      choices.push({
        label: scene.editedNode ? 'Move node here' : 'Place node here',
        onChoose: () => {
          scene.placeNodeAt(nu);
          mapControls.nodeSelected = true;
        },
      });
    }
    // 2026-12-16: on the path after the chain's last node, a click adds the next node there.
    if (orbit > 0 && canEditNode && scene.canAddNodeOnMapOrbit(orbit)) {
      choices.push({
        label: 'Add node here',
        onChoose: () => {
          if (scene.addNodeOnMapOrbit(orbit, nu)) mapControls.nodeSelected = true;
          else messages.show('The vessel will not reach that point.');
        },
      });
    }
    // 2026-12-17 (the user: plan burns "sort of like the transfer nodes"): a flight plan's burn at this point, with handles on the map.
    const flownForPlan = activeVessel(scene.state);
    if (flownForPlan && !flownForPlan.burnProgram && flownForPlan.motion.kind !== 'landed') {
      const planning = burnProgramPanel.planningOnMap();
      choices.push({
        label: 'Plan a burn here',
        onChoose: () => {
          const atS = orbit === 0 ? scene.timeAtTrueAnomaly(nu) : scene.timeOnMapOrbit(orbit, nu);
          if (atS === null) messages.show('The vessel will not reach that point.');
          else if (planning) addPlanBurn(atS);
          else {
            burnProgramPanel.startPlanAt(atS);
            messages.show('Pull the orange burn\'s handles to set it; click the dashed path to add more burns', 'info');
          }
        },
      });
    }
    choices.push({
      label: 'Warp to here',
      onChoose: () => {
        const atS = orbit === 0 ? scene.timeAtTrueAnomaly(nu) : scene.timeOnMapOrbit(orbit, nu);
        if (atS === null) messages.show('The vessel will not reach that point.');
        else scene.queue({ type: 'setWarpTarget', kind: 'point', timeS: atS });
      },
    });
    orbitMenu.show(screenX, screenY, choices);
  };
  /** Adds a burn to the plan being made where its drawn path passes at `atS`, and says what was done. */
  const addPlanBurn = (atS: number): void => {
    const plan = scene.previewProgram;
    const path = scene.draftPlanPath();
    if (plan?.kind !== 'plan' || !path) {
      messages.show('The plan\'s path is still being worked out; try again in a moment.');
      return;
    }
    messages.show(burnProgramPanel.addPlanBurnAt(atS, planTimeline(path.marks, plan.steps.length)), 'info');
  };
  /** The plan step being flown where the drawn path passes at `atS`, or null after the plan's end (2026-12-18). */
  const planStepAt = (atS: number): number | null => {
    const plan = scene.previewProgram;
    const path = scene.draftPlanPath();
    if (plan?.kind !== 'plan' || !path) return null;
    const timeline = planTimeline(path.marks, plan.steps.length);
    if (timeline.endS !== null && atS >= timeline.endS) return null;
    let at: number | null = null;
    timeline.starts.forEach((startS, index) => {
      if (startS <= atS) at = index;
    });
    return at;
  };
  const mapControls = new MapControls(
    pixi.canvas,
    mapView,
    scene,
    () => ({
      open: mapOpen && (mode === 'flight' || mode === 'tracking'),
      canEditNode: mode === 'flight' && allowed(scene.state.career, sim.catalog).maneuverNodes,
    }),
    onOrbitClick,
    (picked, screenX, screenY) => {
      // In flight a click on a body or another vessel offers to center on it or to target it; elsewhere it centers.
      const flown = activeVessel(scene.state);
      if (mode !== 'flight' || !flown || (picked.kind === 'vessel' && picked.id === flown.id)) {
        mapView.setFocus(picked);
        return;
      }
      const target = liveTarget(scene.state);
      const isTarget = target !== null && target.kind === picked.kind && target.id === picked.id;
      const otherVessel = picked.kind === 'vessel' ? scene.state.vessels.find((vessel) => vessel.id === picked.id) : undefined;
      orbitMenu.show(screenX, screenY, [
        { label: 'Center here', onChoose: () => mapView.setFocus(picked) },
        ...(otherVessel && !otherVessel.isDebris ? [{ label: `Switch to ${otherVessel.name}`, onChoose: () => switchTo(otherVessel.id) }] : []),
        isTarget
          ? { label: 'Clear target', onChoose: () => scene.queue({ type: 'setTarget', kind: null }) }
          : { label: 'Set as target', onChoose: () => scene.queue({ type: 'setTarget', kind: picked.kind, id: picked.id }) },
      ]);
    },
    {
      // A flight plan made on the map (2026-12-17): click its dashed path to add a burn; pull the orange burn's handles.
      active: () => mode === 'flight' && burnProgramPanel.planningOnMap(),
      onPathClick: (timeS, screenX, screenY) =>
        orbitMenu.show(screenX, screenY, [
          // The same words and act as the first burn's (2026-12-17, the user: add a step "in the same way as the first time").
          { label: 'Plan a burn here', onChoose: () => addPlanBurn(timeS) },
          // 2026-12-18 (the user: "add ability to delete a plan or delete a step in the plan").
          ...((step) => (step === null ? [] : [{ label: `Delete step ${step + 1}`, onChoose: () => messages.show(burnProgramPanel.removePlanStep(step), 'info') }]))(
            planStepAt(timeS),
          ),
          { label: 'Delete the whole plan', onChoose: () => burnProgramPanel.clearPlan() },
          { label: 'Warp to here', onChoose: () => scene.queue({ type: 'setWarpTarget', kind: 'point', timeS }) },
        ]),
      adjust: (progradeMS, radialMS) => burnProgramPanel.adjustPlanNode(progradeMS, radialMS),
      deltaV: () => burnProgramPanel.planNodeDeltaV(),
      move: (timeS) => burnProgramPanel.movePlanNode(timeS),
      select: (step) => burnProgramPanel.selectPlanStep(step),
    },
  );
  /** Applies an edit to the node being edited, if there is one. */
  const editNode = (change: (node: EditedNode) => EditedNode | null): void => {
    const node = scene.editedNode;
    const next = node ? change(node) : null;
    if (next) scene.editNode(next);
  };
  const nodePanel = new NodePanel({
    nudge: (component, sign, modifiers) => editNode((node) => nudgeNode(node, component, sign * nodeStepMS(modifiers))),
    shift: (seconds) => editNode((node) => shiftNode(node, seconds, scene.state.timeS)),
    shiftOrbits: (count) =>
      editNode((node) => {
        const vessel = activeVessel(scene.state);
        const periodS = vessel ? periodAtNode(scene.nodePrediction, scene.nodePrediction?.bodyId ?? vessel.bodyId, sim) : null;
        return periodS === null ? null : shiftNode(node, count * periodS, scene.state.timeS);
      }),
    remove: () => {
      scene.removeNode();
      mapControls.nodeSelected = false;
    },
    close: () => {
      mapControls.nodeSelected = false;
    },
    warpToNode: () => scene.queue({ type: 'setWarpTarget', kind: 'node' }),
    select: (by) => scene.selectNode(by),
    copyAfter: () => {
      if (!scene.copyNodeAfter()) messages.show('The path after this node is not a closed orbit, so there is no "one orbit later".');
    },
    addAfter: () => {
      if (!scene.addNodeAfter()) messages.show('The path does not reach this node, so nothing can be planned after it.');
    },
    burnAutomatically: () => {
      const flown = activeVessel(scene.state);
      if (flown?.burnProgram?.kind === 'node') scene.queue({ type: 'clearBurnProgram' });
      else {
        scene.queue({ type: 'setBurnProgram', program: { kind: 'node' } });
        messages.show('Burn the node: the ship will wait for the start, burn and stop by itself. Warp to the node to get there sooner.');
      }
    },
    toggleRealPath: () => {
      scene.showRealPath = !scene.showRealPath;
    },
  });
  const transferPanel = new TransferPanel(
    () => {
      const aim = scene.aimTransfer();
      if (!aim) return;
      scene.editNode({ timeS: aim.node.timeS, progradeMS: aim.node.progradeMS, radialMS: 0 });
      mapControls.nodeSelected = true;
      const body = getBody(sim.bodies, aim.plannedId);
      messages.show(
        aim.encounter && aim.periapsisM !== null && aim.captureMS !== null
          ? `Node placed: encounter with ${body.name}, closest pass ${formatDistance(Math.max(0, aim.periapsisM - body.radiusM))} up. Capture there ≈ ${formatSpeed(aim.captureMS)}`
          : `Node placed, but no encounter with ${body.name} was found: adjust the node by hand`,
      );
    },
    () => {
      const transfer = scene.transferPlan();
      if (transfer?.kind !== 'window') return;
      // Stop a minute before the burn's middle, or now if that has passed.
      scene.queue({ type: 'setWarpTarget', kind: 'point', timeS: Math.max(scene.state.timeS + 1, transfer.burnAtS - 60) });
    },
  );
  /** What the transfer planner shows: the plan for the planner's target, a hint to pick one while in orbit, or nothing. */
  const transferView = (): TransferView | null => {
    const vessel = activeVessel(scene.state);
    if (!vessel || vessel.motion.kind === 'landed') return null;
    const targetId = scene.plannerTargetId();
    const plan = scene.transferPlan();
    if (targetId === null || !plan) return liveTarget(scene.state)?.kind === 'vessel' ? null : { kind: 'noTarget' };
    const target = getBody(sim.bodies, targetId);
    return {
      kind: 'plan',
      plan,
      targetName: target.name,
      plannedName: plan.kind === 'window' ? getBody(sim.bodies, plan.plannedId).name : target.name,
      parentName: target.parentId ? getBody(sim.bodies, target.parentId).name : target.name,
    };
  };
  // The map's left column: the Lumen helper above the node panel.
  // The pump (Milestone 7): P opens it in flight; the sim moves the propellant at once.
  const pumpPanel = new PumpPanel(
    (fromId, toId, amountKg) => scene.queue({ type: 'pumpPropellant', fromId, toId, amountKg: Number.isFinite(amountKg) ? amountKg : null }),
    () => pumpPanel.hide(),
  );
  ui.append(pumpPanel.element);
  draggableByTitle(pumpPanel.element, 'pump');
  // The burn program window (2026-12-05): the sim flies the program; the window chooses and shows it.
  const burnProgramPanel = new BurnProgramPanel(
    (program) => scene.queue({ type: 'setBurnProgram', program }),
    () => scene.queue({ type: 'clearBurnProgram' }),
    () => burnProgramPanel.hide(),
  );
  ui.append(burnProgramPanel.element);
  draggableByTitle(burnProgramPanel.element, 'burn-program');
  // The Δv behind the default cruise speed is worked out again only when the propellant or the stage changes.
  let deltaVCache: { propellant: object; stage: number; value: number } | null = null;
  const fuelCruise = (vessel: VesselState) => (bodyId: string): number => {
    if (deltaVCache?.propellant !== vessel.propellant || deltaVCache.stage !== vessel.nextStage) {
      deltaVCache = { propellant: vessel.propellant, stage: vessel.nextStage, value: deltaVLeft(vessel, 0, sim).totalVacuumMS };
    }
    return flipBurnCruiseMS(vessel, bodyId, scene.state.timeS, sim, deltaVCache.value);
  };
  const updateBurnProgramPanel = (): void => {
    const vessel = mode === 'flight' && !overlay.open ? activeVessel(scene.state) : undefined;
    if (!vessel) {
      burnProgramPanel.update(null);
      scene.previewProgram = null;
      scene.planNodeStep = null;
      return;
    }
    const target = scene.state.target;
    burnProgramPanel.update({
      readout: programReadout(vessel, scene.state.timeS, sim),
      hasNode: burnNode(vessel) !== null,
      landed: vessel.motion.kind === 'landed',
      bodies: sim.bodies.list.filter((body) => !body.isStar && !body.isSpace && body.id !== vessel.bodyId).map((body) => ({ id: body.id, name: body.name })),
      targetBodyId: target && target.kind === 'body' ? target.id : null,
      fuelCruiseMS: fuelCruise(vessel),
      trip: (bodyId, accelMS2, cruiseMS) => planTrip(vessel, bodyId, scene.state.timeS, sim, accelMS2, cruiseMS, scene.state.rules.infinitePropellant === true),
      relativisticNavigation: allowed(scene.state.career, sim.catalog).relativisticNavigation,
    });
    // The window's choice is drawn on the map before it starts (2026-12-17).
    scene.previewProgram = burnProgramPanel.preview();
    scene.planNodeStep = burnProgramPanel.planNodeStep();
    const drawn = scene.draftPlanPath();
    burnProgramPanel.showPlanSpans(drawn ? planStepSpans(drawn) : []);
  };
  // The experiments panel (Milestone 8e): the flown vessel's instruments and their Run buttons.
  const experimentPanel = new ExperimentPanel(
    (partId) => scene.queue({ type: 'runExperiment', partId }),
    (partId, key) => scene.queue({ type: 'transmitResult', partId, key }),
  );
  ui.append(experimentPanel.element);
  draggableByTitle(experimentPanel.element, 'experiments');
  const updateExperimentPanel = (): void => {
    const vessel = mode === 'flight' && !overlay.open && !mapOpen ? activeVessel(scene.state) : undefined;
    if (!vessel) {
      experimentPanel.update(null);
      return;
    }
    const place = placeOf(vessel, scene.state, sim);
    experimentPanel.update({
      here: place ? placeWords(place, sim.catalog) : null,
      rows: instrumentRows(vessel, scene.state, sim, isRailsWarp(scene.state, sim.catalog.tuning)),
      stored: storedRows(vessel, scene.state, sim),
      sandbox: scene.state.career === null,
    });
  };
  // The power and link panel (Milestone 9): charge, sun and shadow, and whether the radio reaches home. The network is worked out a few times a second.
  const powerPanel = new PowerPanel();
  ui.append(powerPanel.element);
  draggableByTitle(powerPanel.element, 'power-link');
  let network: CommNetwork | null = null;
  let framesSinceNetwork = 0;
  const updatePowerPanel = (): void => {
    const vessel = mode === 'flight' && !overlay.open && !mapOpen ? activeVessel(scene.state) : undefined;
    if (!vessel) {
      powerPanel.update(null, null, (id) => id);
      return;
    }
    framesSinceNetwork += 1;
    if (network === null || framesSinceNetwork >= 10) {
      network = commNetwork(scene.state, sim);
      framesSinceNetwork = 0;
    }
    powerPanel.update(powerReadout(vessel, scene.state.timeS, sim, electricDrawW(vessel, vesselAssembly(vessel, sim.catalog))), network.byVessel[vessel.id] ?? null, (id) => scene.state.vessels.find((other) => other.id === id)?.name ?? id);
  };
  // The part menu (Milestone 7b): a right click on a part of the flown vessel in the flight view.
  const partMenu = new PartMenu((action) => {
    if (action.pump) pumpPanel.show(action.pump);
    if (action.program) burnProgramPanel.show();
    if (action.rename) {
      const flown = activeVessel(scene.state);
      if (flown) void askText('Vessel name', flown.name).then((name) => {
        if (name !== null && name.trim()) scene.queue({ type: 'renameVessel', name });
      });
    }
    if (action.view) scene.viewOnPart(action.view.partId);
    if (action.command) scene.queue(action.command);
  });
  ui.append(partMenu.element);
  // The browser's own right-click menu ("Save image as…") never shows over the game; text fields keep theirs.
  window.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    event.preventDefault();
  });
  pixi.canvas.addEventListener('contextmenu', (event) => {
    if (mode !== 'flight' || mapOpen || overlay.open) return;
    event.preventDefault();
    const rect = pixi.canvas.getBoundingClientRect();
    const partId = scene.partAt(event.clientX - rect.left, event.clientY - rect.top);
    if (partId) {
      partMenu.show(partId, event.clientX, event.clientY);
      return;
    }
    // Another vessel: switch to it, or aim at it (the same choices as a click on it on the map).
    const otherId = scene.otherVesselAt(event.clientX - rect.left, event.clientY - rect.top);
    const other = otherId ? scene.state.vessels.find((vessel) => vessel.id === otherId) : undefined;
    if (other) offerVesselChoices(other.id, other.name, event.clientX, event.clientY);
  });
  const updatePartMenu = (): void => {
    const vessel = mode === 'flight' && !mapOpen && !overlay.open ? activeVessel(scene.state) : undefined;
    if (!vessel || partMenu.partId === null) {
      partMenu.hide();
      return;
    }
    partMenu.update((id) => partMenuModel(scene.state, vessel, id, sim));
  };
  const updatePumpPanel = (): void => {
    const vessel = mode === 'flight' && !overlay.open ? activeVessel(scene.state) : undefined;
    if (!vessel) {
      pumpPanel.update(null);
      return;
    }
    pumpPanel.update({
      assembly: vesselAssembly(vessel, sim.catalog),
      propellant: vessel.propellant,
      firing: thrusting(vessel, sim),
      partnerName: (dockId) => vessel.docked.find((dock) => dock.dockId === dockId)?.partner.name ?? null,
    });
  };

  // Upcoming events (Milestone 7): on the map in flight, and in the tracking station.
  const upcomingList = new UpcomingList(sim);
  const warpToRow = (row: UpcomingRow): void => {
    if (activeVessel(scene.state)) {
      // The flown vessel's own events use Milestone 4's "warp to", unchanged.
      if (row.kind === 'soiEntry' || row.kind === 'soiExit') scene.queue({ type: 'setWarpTarget', kind: 'soi' });
      else if (row.kind === 'burn') scene.queue({ type: 'setWarpTarget', kind: 'node' });
      else scene.queue({ type: 'setWarpTarget', kind: 'point', timeS: row.atS });
    } else {
      scene.queue({ type: 'setWarpTarget', kind: 'event', vesselId: row.vesselId, timeS: row.atS });
    }
  };
  const upcomingRows = (): UpcomingRow[] => {
    const world = scene.state;
    const flown = activeVessel(world);
    const names = new Map(world.vessels.map((vessel) => [vessel.id, vessel.name]));
    const rows: UpcomingRow[] = upcomingList
      .events(world, performance.now())
      .map((event) => ({ ...event, vesselName: names.get(event.vesselId) ?? event.vesselId, canWarp: flown ? event.vesselId === flown.id : true }));
    const closest = flown ? scene.flownApproach : null;
    if (flown && closest?.kind === 'approach' && closest.atS > world.timeS) {
      rows.push({ kind: 'closest', vesselId: flown.id, vesselName: flown.name, atS: closest.atS, distanceM: closest.distanceM, canWarp: true });
      rows.sort((a, b) => a.atS - b.atS);
    }
    return rows;
  };
  const mapUpcoming = new UpcomingPanel(warpToRow);
  const trackingUpcoming = new UpcomingPanel(warpToRow, 'tracking-upcoming', 8);
  trackingPanel.element.insertBefore(trackingUpcoming.element, trackingPanel.element.lastElementChild);

  // The Δv map (Milestone UX), from the map's body panel and the builder's budget.
  const budgetLegs = deltaVBudget(sim.bodies);
  const openDeltaVMap = (): void => {
    if (overlay.open) return;
    overlay.show('Δv map', [deltaVMapElement(budgetLegs, bodyName)], [{ label: 'Close', onClick: closeOverlay, primary: true }]);
  };
  const bodyPanel = new BodyPanel(openDeltaVMap);
  const mapSide = el('div', 'map-side');
  mapSide.dataset.stack = '';
  mapSide.append(bodyPanel.element, transferPanel.element, nodePanel.element, mapUpcoming.element);
  // Milestone LF: the map's filter buttons, shown with the map.
  const mapFilters = new MapFilterBar(mapView.filters);
  mapFilters.element.hidden = true;
  ui.append(mapSide, orbitMenu.element, mapFilters.element);
  // Every map panel is dragged by its title and stays where it first appeared or was left (2026-12-05).
  draggableByTitle(bodyPanel.element, 'map-body');
  draggableByTitle(transferPanel.element, 'map-transfer');
  draggableByTitle(nodePanel.element, 'map-node');
  draggableByTitle(mapUpcoming.element, 'map-upcoming');
  /** Keeps the left column clear of the HUD at the bottom: down to its top where they overlap side to side, else to the window's foot. */
  const fitMapSide = (): void => {
    if (transferPanel.element.hidden && nodePanel.element.hidden) return;
    const side = mapSide.getBoundingClientRect();
    const hudBottom = hud.element.querySelector('.hud-bottom')?.getBoundingClientRect();
    const margin = 8;
    const overlaps = hudBottom !== undefined && hudBottom.width > 0 && hudBottom.left < side.right && hudBottom.right > side.left;
    const limitPx = Math.max(80, (overlaps ? hudBottom.top : window.innerHeight) - side.top - margin);
    const value = `${Math.floor(limitPx)}px`;
    if (mapSide.style.maxHeight !== value) mapSide.style.maxHeight = value;
  };
  /** The node panel's figures for this frame, or null when it should not show. */
  const updateNodePanel = (): void => {
    const vessel = activeVessel(scene.state);
    const node = scene.editedNode;
    const show = mapOpen && mode === 'flight' && mapControls.nodeSelected && vessel !== undefined && node !== null && !overlay.open;
    if (!node) mapControls.nodeSelected = false;
    mapView.setNodeSelected(show);
    // With the node panel open, the HUD's node strip would repeat its figures: it steps aside, leaving room on short windows.
    if (hud.element.classList.contains('hud-node-in-panel') !== show) hud.element.classList.toggle('hud-node-in-panel', show);
    const prediction = scene.nodePrediction;
    const figures = show ? nodePanelFigures(vessel, node, scene.state.timeS, prediction, sim, prediction?.first ?? scene.selectedIndex === 0) : null;
    nodePanel.update(figures, figures !== null && periodAtNode(prediction, prediction?.bodyId ?? vessel!.bodyId, sim) !== null, bodyName, {
      index: scene.selectedIndex,
      count: scene.editedNodes.length,
    }, show ? approachText(scene.targetApproach, scene.state.timeS) : null, { auto: vessel?.burnProgram?.kind === 'node', realPath: scene.showRealPath });
    // The Lumen helper shows on the map while a vessel is flown; it says why when it cannot help.
    const helping = mapOpen && mode === 'flight' && !overlay.open;
    transferPanel.update(helping ? transferView() : null, scene.state.timeS, allowed(scene.state.career, sim.catalog).maneuverNodes ? null : 'Orbital navigation');
    mapUpcoming.update(helping ? upcomingRows() : null, scene.state.timeS, bodyName);
    const focusedBodyId = mapOpen && !overlay.open ? mapView.focusedBodyId : null;
    bodyPanel.update(focusedBodyId ? getBody(sim.bodies, focusedBodyId) : null, budgetLegs);
    fitMapSide();
  };

  // The dev panel (test scenarios, frame rate) is in every build (the user, 2026-12-15): open at start in dev builds,
  // closed at start on the published page; the ` key shows and hides it.
  {
    const { installDevTools } = await import('./devTools');
    devMenu = installDevTools(scene, sim, rocket, () => audio.debug(), () => {
      beforeLaunch = null;
      setMode('flight');
    });
    devMenu.element.hidden = !import.meta.env.DEV;
    ui.append(devMenu.element);
    // Dev only: the map view, for measuring its drawing from the console.
    (window as unknown as { __dhMap?: MapView }).__dhMap = mapView;
    draggableByTitle(devMenu.element, 'dev');
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Backquote') return;
      // Typing a ` into a text box (a vessel's name, a save's name) leaves the panel alone.
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select'))) return;
      devMenu?.toggle();
    });
  }

  setMode('menu', false);

  // Save when the page is hidden or closed, so reopening the game carries on from here. Sound stops while hidden.
  document.addEventListener('visibilitychange', () => {
    audio.setHidden(document.hidden);
    if (document.hidden) autosave();
  });
  // Browsers only allow sound to start from a user input.
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', unlockAudio, true);
  ui.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button')) audio.click();
  });
  window.addEventListener('pagehide', autosave);

  /** Flight key presses waiting for the next step. */
  let pressedForStep: Action[] = [];
  /** Time spent in the sim's steps and in the HUD this frame, for the developer menu's split. */
  let simMsThisFrame = 0;
  let hudMsThisFrame = 0;
  /** Game time flown this frame, and the meter of the speed physics warp really delivers. */
  let gameSThisFrame = 0;
  let warpMeter = emptyMeter();

  startLoop({
    step() {
      const pressed = input.takePressed();
      if (mode === 'menu') {
        if (pressed.includes('pause') && overlay.open) overlay.hide();
        return;
      }
      if (mode !== 'builder' && !overlay.open) {
        if (pressed.includes('quicksave')) quicksave();
        if (pressed.includes('quickload')) quickload();
      }
      if (mode === 'spaceCentre') {
        if (pressed.includes('pause') && overlay.open) closeOverlay();
        return;
      }
      if (mode === 'builder') {
        for (const action of pressed) {
          if (action === 'pause' && overlay.open) closeOverlay();
          else if (!overlay.open) builder.handleAction(action);
        }
        return;
      }
      if (mode === 'tracking') {
        // Time runs here, and the warp keys work, but there is nothing to fly.
        if (pressed.includes('pause') && overlay.open) closeOverlay();
        const startMs = performance.now();
        const worldBefore = scene.state;
        scene.step(new Set(), overlay.open ? [] : pressed);
        records = withAntimatterMade(records, antimatterMadeKg(worldBefore, scene.state, sim), scene.state.timeS);
        simMsThisFrame += performance.now() - startMs;
        return;
      }

      // The landed summary, once the vessel has had a moment to settle (a key press or a lift-off cancels it).
      const waited = waitAfterTouchdown(touchdown, FIXED_DT_S, {
        keyPressed: pressed.length > 0,
        onGround: activeVessel(scene.state)?.motion.kind === 'landed',
        crashed: false,
      });
      touchdown = waited.state;
      if (waited.show && !overlay.open) {
        if (settings.autoEndScreen) showLanded(waited.show.event, waited.show.first);
        else {
          holdEnd = { kind: 'landed', event: waited.show.event, first: waited.show.first };
          messages.show('Landed. Choose End flight in the pause menu when you are ready.', 'good');
        }
      }
      if (pendingCrash) {
        pendingCrash.waitedS += FIXED_DT_S;
        // Gone from flight, or flying again (a revert, a load): that crash's end screen is no longer wanted.
        if (mode !== 'flight' || activeVessel(scene.state)) pendingCrash = null;
        else if (pendingCrash.waitedS >= CRASH_PAUSE_S && !overlay.open) {
          const crash = pendingCrash.event;
          pendingCrash = null;
          if (settings.autoEndScreen) showFlightEnded(crash);
          else {
            holdEnd = { kind: 'crash', event: crash };
            messages.show('The vessel was lost. Choose End flight in the pause menu when you are ready.', 'bad');
          }
        }
      }

      // A held end screen is forgotten once the flight is not over any more (a revert, a load, a lift-off, another launch).
      if (holdEnd && (mode !== 'flight' || (holdEnd.kind === 'crash' ? Boolean(activeVessel(scene.state)) : activeVessel(scene.state)?.motion.kind !== 'landed'))) holdEnd = null;

      // Menu keys act at once; everything else waits for a step that runs.
      for (const action of pressed) {
        if (action === 'pause' && partMenu.open) {
          // Esc closes the part menu first.
          partMenu.hide();
        } else if (action === 'pause') {
          if (pauseMenuOpen) closeOverlay();
          else if (!overlay.open) openPauseMenu();
        } else if (action === 'toggleMap') {
          if (!overlay.open) setMapOpen(!mapOpen);
        } else if (action === 'toggleMapScope') {
          if (!overlay.open && mapOpen && mapControls.frame) mapView.toggleScope(mapControls.frame);
        } else if (action === 'cycleCamera') {
          if (!overlay.open && !mapOpen) messages.show(`Camera: ${scene.cycleCamera()}`);
        } else if (action === 'zoomToFit') {
          if (!overlay.open && !mapOpen) scene.zoomToFit();
        } else if (action === 'togglePumpPanel') {
          if (!overlay.open && activeVessel(scene.state)) {
            if (pumpPanel.open) pumpPanel.hide();
            else pumpPanel.show();
          }
        } else if (action === 'deleteSelected') {
          if (!overlay.open && mapOpen) {
            scene.removeNode();
            mapControls.nodeSelected = false;
          }
        } else if (!overlay.open) {
          pressedForStep.push(action);
        }
      }
      if (pauseMenuOpen) {
        pressedForStep = [];
        return;
      }
      const startMs = performance.now();
      const startS = scene.state.timeS;
      const worldBefore = scene.state;
      scene.step(overlay.open ? new Set() : input.held(), pressedForStep);
      // Milestone A: antimatter made anywhere in the game, for the records.
      records = withAntimatterMade(records, antimatterMadeKg(worldBefore, scene.state, sim), scene.state.timeS);
      simMsThisFrame += performance.now() - startMs;
      gameSThisFrame += scene.state.timeS - startS;
      pressedForStep = [];
    },
    frame(alpha, frameS) {
      /** The flown vessel's readouts, which the engine and wind sounds follow. */
      let flying: FlightReadouts | null = null;
      updateNodePanel();
      updatePumpPanel();
      updateBurnProgramPanel();
      updateExperimentPanel();
      updatePowerPanel();
      updatePartMenu();
      // Autosave at the interval set in the tuning file, counted in real time while playing.
      sinceAutosaveS += frameS;
      if (sinceAutosaveS >= sim.catalog.tuning.autosaveIntervalS && mode !== 'menu' && !overlay.open) autosave();

      const width = pixi.screen.width;
      const height = pixi.screen.height;
      if (mode === 'builder') {
        const career = scene.state.career;
        builder.setRules(onLoan() ? loanRules() : allowed(career, sim.catalog));
        // A new part stops being new once it is on the rocket.
        if (career) {
          markNewParts([], new Set(builder.blank ? [] : builder.design.parts.map((part) => part.partId)));
          builder.setNewParts(currentNewParts());
        } else builder.setNewParts([]);
        builder.setLaunchIssues(career && !onLoan() ? launchIssues(launchFunds(career, sim), launchMassLimitKg(career, sim)) : []);
        builder.frame(width, height);
        const line = career ? builderCareerText(launchFunds(career, sim), launchMassLimitKg(career, sim)) : '';
        if (builderPanel.careerLine.textContent !== line) builderPanel.careerLine.textContent = line;
      } else if (mode === 'menu') {
        // Nothing moves on the main menu.
      } else if (mode === 'spaceCentre') {
        scene.frame(1, width, height);
        spaceCentre.update(
          formatGameDate(scene.state.timeS, dayLengthS),
          scene.state.vessels.filter((vessel) => !vessel.isDebris).length,
          scene.state.career ? careerSummary(scene.state.career, scene.state.rules.scienceMode) : null,
          goalCard(),
        );
      } else {
        if (mapOpen) {
          mapControls.pullHandle(frameS);
          // 2026-12-12: zoomed back in to the flight view's scale on the flown vessel: the flight view carries on from here.
          const flown = mode === 'flight' && !overlay.open ? activeVessel(scene.state) : undefined;
          mapView.setCraftZoom(flown ? MIN_ZOOM : null);
          mapView.easeZoom(frameS);
          if (flightAfterMap && flown && mapView.followsVessel(flown.id) && mapView.zoomLevel >= MIN_ZOOM) {
            setMapOpen(false, mapView.zoomLevel, mapView.zoomTargetLevel);
            scene.frame(pauseMenuOpen ? 1 : alpha, width, height);
          } else {
            mapControls.frame = scene.mapFrame(width, height);
            mapView.update(mapControls.frame);
          }
        } else {
          scene.frame(pauseMenuOpen ? 1 : alpha, width, height);
          // 2026-12-12: zoomed out past the farthest, the map takes over once the flight view's glide gets there.
          const flownNow = mode === 'flight' && !overlay.open ? activeVessel(scene.state) : undefined;
          if (mapAfterFlight !== null && (!flownNow || !scene.atFarthestZoom)) mapAfterFlight = null;
          if (mapAfterFlight !== null && scene.drawnAtFarthestZoom) setMapOpen(true, scene.zoomLevel, mapAfterFlight);
          // Milestone LF: zooming out toward the hand-over, the map's orbits, markers and labels fade in over the flight view.
          scene.separateMap = !settings.zoomIntoMap;
          const fade = settings.zoomIntoMap ? mapFadeIn(scene.zoomLevel) : 0;
          const flown = mode === 'flight' ? activeVessel(scene.state) : undefined;
          if (mapOpen) {
            // Just handed over to the map: it draws itself now, so no frame shows the overlay (no stars, no world) in its place.
            mapControls.frame = scene.mapFrame(width, height);
            mapView.update(mapControls.frame);
          } else if (flown && fade > 0.01) {
            mapView.setOverlay(flown.bodyId);
            mapView.setFocus({ kind: 'vessel', id: flown.id });
            mapView.setZoom(scene.zoomLevel);
            mapView.update(scene.mapFrame(width, height));
            mapView.container.alpha = fade;
            mapView.container.visible = true;
          } else if (mapView.container.visible) {
            mapView.container.visible = false;
          }
        }
        if (mode === 'flight') {
          const base = scene.hudState();
          const refusal = warpRefusal && performance.now() - warpRefusal.atMs < WARP_REFUSAL_SHOWN_MS ? warpRefusal.reason : null;
          // The speed physics warp is really delivering; after a sustained shortfall, the level steps down to one that fits.
          const tuning = sim.catalog.tuning;
          const reading = readMeter(
            warpMeter,
            {
              realS: frameS,
              gameS: gameSThisFrame,
              factor: warpFactor(scene.state, tuning),
              counts: !overlay.open && !pauseMenuOpen && activeVessel(scene.state) !== undefined && !isRailsWarp(scene.state, tuning),
            },
            tuning.physicsWarpLevels,
          );
          warpMeter = reading.state;
          if (reading.stepDownTo !== null) scene.queue({ type: 'setWarp', index: tuning.physicsWarpLevels.indexOf(reading.stepDownTo) });
          const hudState = {
            ...base,
            warp: {
              ...base.warp,
              refusal,
              deliveredFactor: reading.deliveredFactor ?? base.warp.deliveredFactor ?? null,
              warpToKeys: {
                apoapsis: describeAction(settings.bindings, 'warpToApoapsis'),
                periapsis: describeAction(settings.bindings, 'warpToPeriapsis'),
                soi: describeAction(settings.bindings, 'warpToSoi'),
              },
            },
            legsKey: describeAction(settings.bindings, 'toggleLegs'),
            targetKey: describeAction(settings.bindings, 'cycleTarget'),
            sasKey: describeAction(settings.bindings, 'cycleSas'),
            ...(() => {
              const flownNow = activeVessel(scene.state);
              return flownNow && base.readouts ? hudExtras.read(flownNow, scene.state.timeS, base.readouts, sim) : {};
            })(),
          };
          const hudStartMs = performance.now();
          hud.update(hudState);
          {
            const flownNow = activeVessel(scene.state);
            hud.setRecoverable(mode === 'flight' && flownNow !== undefined && canRecover(flownNow, sim));
          }
          hudMsThisFrame += performance.now() - hudStartMs;
          flying = hudState.readouts;
          // Records (Milestone UX), from the flown vessel as the HUD sees it.
          const flown = activeVessel(scene.state);
          if (flown && hudState.readouts) {
            const homeAt = bodyRootStateAt(sim.bodies, homeId, scene.state.timeS).r;
            const bodyAt = bodyRootStateAt(sim.bodies, flown.bodyId, scene.state.timeS).r;
            const here = vesselKinematics(flown, scene.state.timeS, sim).r;
            records = withSample(records, {
              bodyId: flown.bodyId,
              altitudeM: hudState.readouts.seaLevelAltitudeM,
              orbitalSpeedMS: hudState.readouts.orbitalSpeedMS,
              fromHomeM: Math.hypot(bodyAt.x + here.x - homeAt.x, bodyAt.y + here.y - homeAt.y),
              missionTimeS: hudState.readouts.missionTimeS,
              // Milestone T: how close to the Maw (in horizon radii), and how far a crewed ship's clock is behind home.
              mawRatio: getBody(sim.bodies, flown.bodyId).compact?.kind === 'blackHole' ? Math.hypot(here.x, here.y) / schwarzschildRadiusM(getBody(sim.bodies, flown.bodyId).mu) : null,
              clockGapS: vesselAssembly(flown, sim.catalog).allParts.some((part) => part.def.command && !part.def.command.uncrewed) ? (flown.clockLagS ?? 0) : null,
            });
          }
        } else {
          const tracked: TrackedVessel[] = scene.state.vessels
            .filter((vessel) => !vessel.isDebris)
            .map((vessel) => ({
              id: vessel.id,
              name: vessel.name,
              status: describeVessel(vessel),
              canRecover: canRecover(vessel, sim),
            }));
          trackingPanel.update(clockText(), tracked, scene.state.vessels.filter((vessel) => vessel.isDebris).length);
          trackingUpcoming.update(upcomingRows(), scene.state.timeS, bodyName);
        }
      }
      audio.update({ flight: flying, paused: pauseMenuOpen });
      checkHints(flying);
      hintCard.frame();
      updateTutorial(flying);
      tutorialCard.frame();
      // Milestone LF: the menu and space-center backdrops, and the space center's hotspots over its buildings.
      backdrop.update(pixi.screen.width, pixi.screen.height, performance.now() / 1000);
      mapFilters.element.hidden = !(mapOpen && (mode === 'flight' || mode === 'tracking') && !overlay.open);
      const drawStartMs = performance.now();
      // 3D look plan, L1: with the 3D look on, the 3D view draws the flight under a see-through PixiJS canvas.
      const look3dFrame = settings.look3d && view.container.visible ? view.lastFrame : null;
      // L4: the map in 3D when it is open on its own (while it fades in over the flight, it keeps its 2D worlds).
      const look3dMap = settings.look3d && !look3dFrame && mapView.container.visible ? mapView.lastFrame : null;
      // L5: the builder in 3D.
      const look3dBench = settings.look3d && !look3dFrame && !look3dMap && builderView.container.visible ? builderView.lastFrame : null;
      view.setLook3d(look3dFrame !== null);
      mapView.setLook3d(look3dMap !== null);
      builderView.setLook3d(look3dBench !== null);
      const any3d = look3dFrame !== null || look3dMap !== null || look3dBench !== null;
      flight3d.setVisible(any3d);
      pixi.renderer.background.alpha = any3d ? 0 : 1;
      if (look3dFrame) flight3d.render(look3dFrame, view.appearanceOf(look3dFrame.body.id));
      else if (look3dMap) flight3d.renderMap(look3dMap, mapView.view3d);
      else if (look3dBench) flight3d.renderBuilder(look3dBench, builderView.view3d);
      pixi.render();
      devMenu?.recordFrame(frameS, { simMs: simMsThisFrame, drawMs: performance.now() - drawStartMs, hudMs: hudMsThisFrame });
      simMsThisFrame = 0;
      hudMsThisFrame = 0;
      gameSThisFrame = 0;
    },
  });
}
