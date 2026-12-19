import { cachedTerrainHeight } from '../render/terrainCache';
import { cloudDriftRad } from '../render/cloudField';
import { interstellarReadouts, relativityReadouts } from '../sim/world/interstellarReadouts';
import { heightAboveGroundM, terrainHeightM } from '../sim/bodies/terrain';
import { massParts, type Assembly } from '../sim/vessel/assemble';
import { nightFraction } from '../render/flightView/night';
import { VerticalAlignment, alignmentBand, DEFAULT_ZOOM, MAX_ZOOM, MIN_ZOOM, easeZoom, mapFadeIn, northUpBlend, zoomByWheel, type Camera } from '../render/camera';
import { CameraTurn } from '../render/cameraTurn';

/** The flight camera's ways of turning (Milestone UX). */
export type CameraMode = 'auto' | 'chase' | 'free';
export const CAMERA_MODE_NAMES: Readonly<Record<CameraMode, string>> = { auto: 'Auto (local vertical)', chase: 'Chase (nose up)', free: 'Free (north up)' };
import type { FlightFrame, FlightView, FrameVessel } from '../render/flightView/flightView';
import { drawingToBody } from '../render/effects/emitters';
import { drawnX } from '../render/flightView/vesselGraphic';
import { legsOutFraction } from '../render/flightView/legs';
import { legCompressionsM } from '../sim/world/standing';
import { commNetwork, STATION_ID } from '../sim/world/comms';
import type { MapBody, MapFrame, MapMarker, MapNode, MapOrbit, MapStraightPath, MapVessel } from '../render/mapView/mapView';
import { TITANUS_RINGS } from '../render/mapView/gasGiantMap';
import { burnSpanS, burnWarpMaxFactor, burnWarpOnly } from '../sim/world/burnWarp';
import { thrustPath, type ThrustPathPoint } from '../sim/world/thrustPath';
import { anchorPatches, anchorPath, legAt, pathFromNow, type PathLeg } from './pathAnchor';
import { closestOnPath, ghostsAt, pathPointAt, targetRootAt, type GhostAnchor, type GhostTarget, type MapGhost } from './ghosts';
import { planStepSpans, programPathJob, type PlanMark, type ProgramPath } from '../sim/world/programPath';
import { nodeStepMS, type PlanProgram } from '../sim/world/burnPlan';
import { programReadout, type BurnProgram } from '../sim/world/burnProgram';
import { programName } from '../ui/burnProgramPanel';
import { stepSpanWords, stepWords } from '../ui/flightPlanEditor';

import { hexToNumber } from '../render/palette';
import { elementsFromState, positionAtTrueAnomaly } from '../sim/orbit/elements';
import { surfaceCrossingNu } from '../render/mapView/conicPath';
import { propagateKepler, type StateVector } from '../sim/orbit/kepler';
import { timeSincePeriapsis } from '../sim/orbit/anomaly';
import { maneuverAxes, nodeDeltaVSize } from '../sim/orbit/maneuver';
import type { NodePrediction, Patch } from '../sim/orbit/patches';
import { burnNode, vesselChain, type VesselChain } from '../sim/world/nodes';
import { timeToPeriapsis } from '../sim/orbit/elements';
import { formatClock, formatDistance, formatSpeed } from '../ui/format';
import { airAt, airFlow } from '../sim/bodies/atmosphere';
import { bodyRotationAt, surfaceStateAt } from '../sim/bodies/rotation';
import { bodyRootStateAt, bodyStarStateAt, getBody, starOf, type Body } from '../sim/bodies/system';
import { schwarzschildRadiusM } from '../sim/math/gravDilation';
import { beamAxisRad, pulsarOf } from '../sim/world/pulsarBeam';
import { farStarColor, seenFarStar, starLightTint, type FarStar } from '../render/flightView/farStars';
import type { SkyMotion } from '../render/flightView/aberration';
import { relativisticVelocity } from '../sim/world/shipClock';
import { SPEED_OF_LIGHT_MS } from '../sim/math/units';
import { sunlightAt } from '../sim/power/sunlight';
import { FIXED_DT_S } from '../sim/constants';
import { TWO_PI, angleDelta, wrapPi } from '../sim/math/angles';
import { vlerp, vscale, type Vec2 } from '../sim/math/vec2';

const VEC_ZERO_2: Vec2 = { x: 0, y: 0 };
import { massProps } from '../sim/vessel/massProps';
import { drogueAreaM2, fullParachuteAreaM2, parachuteOpenFraction } from '../sim/flight/parachute';
import { feedPlan, rcsThrusters } from '../sim/vessel/feed';
import { engineStatus, referenceVelocity, thrusting } from '../sim/world/advanceVessel';
import { fusionShare } from '../sim/world/fusionEngine';
import { panelFractions } from './panelMotion';
import { extendedShapes, insideShape } from '../render/flightView/extendedShapes';
import { radiatorLoad } from './radiatorLoad';
import { RadiatorTemperatures } from './radiatorTemperature';
import { applyCommand, type Command } from '../sim/world/commands';
import { vesselsInRange } from '../sim/world/fleet';
import type { SimContext } from '../sim/world/context';
import type { SimEvent } from '../sim/world/events';
import { vesselKinematics } from '../sim/world/kinematics';
import { Accelerometer } from './accelerometer';
import { flightReadouts, heatLook, partHeatFractions } from '../sim/world/readouts';
import { activeVessel, findVessel, type VesselState, type WorldState } from '../sim/world/state';
import { crewGamma, isRailsWarp, tickWorld, warpFactor, warpLevels } from '../sim/world/warp';
import { topOfferedWarpIndex } from '../sim/world/deepWarp';
import type { FlightStats } from '../ui/flightSummary';
import type { HudState } from '../ui/hud/flightHud';
import type { Action } from './bindings';
import { flightCommands, warpCommands } from './flightControls';
import { allowed, sasModeUnlocks } from '../sim/career/tech';
import type { AtmosphereBarInput } from '../ui/hud/atmosphereBar';
import { planningReadouts } from '../sim/world/flightPlanning';
import { groundClearanceM } from '../sim/world/rails';
import { refineTransfer, type AimResult } from '../sim/orbit/refine';
import { planTransfer, type TransferPlan } from '../sim/orbit/transferPlan';
import { logFor, logForWorld, logTick, type FlightLog } from './flightLog';
import type { EditedNode } from './nodeEditing';
import { liveTarget, nextTargetInRange, targetReadouts } from '../sim/world/target';
import { targetApproach, type TargetApproach } from '../sim/world/targetApproach';
import type { BodyAppearance } from '../sim/data/bodySchema';
import { vesselAssembly } from '../sim/vessel/merged';
import { screenToWorld } from '../render/camera';
import { partBoxes } from '../sim/world/collision';
import { biomeArcsOf } from '../render/biomeSurface';

/** How often the map's thrust path is flown again while it is shown (ms of real time). */
const THRUST_PATH_REFRESH_MS = 1000;
/** How many warp ticks ahead the map's thrust path is flown: each is a full burn-warp tick, so this keeps a refresh to a few ms. */
const THRUST_PATH_MAX_SLICES = 240;
/**
 * Burn steps a burn program's drawn path may fly ahead (2026-12-05): a long spiral is drawn as far as this reaches. Flown a few
 * milliseconds a frame (2026-12-17), so a whole flight plan fits.
 */
const PROGRAM_PATH_MAX_STEPS = 20_000;
/** Real time a frame may spend flying the path ahead (ms). */
const PROGRAM_PATH_FRAME_MS = 4;
/** While a draft changes, the job flying its path ahead starts again with the newest draft at most this often (ms). */
const DRAFT_PATH_RESTART_MS = 250;

/** A step's events, with the vessel that was being flown when they happened. */
export type EventListener = (events: readonly SimEvent[], activeVesselId: string | null) => void;

/** Where the camera looks once the vessel it was following is gone. */
interface Wreck {
  readonly bodyId: string;
  readonly longitudeRad: number;
  /** A collision in flight (Milestone 7b): where it happened, relative to the body's center. */
  readonly at?: Vec2;
}

/**
 * How hard the controls are turning a vessel, −1 to 1, read from how its spin changed over the last step (nothing but the
 * control torque turns a vessel: there are no aerodynamic torques); three times the weakest turn rate counts as full effort. A drawing aid for the gimbal nozzles; never stored.
 */
function turnEffort(before: VesselState, now: VesselState, dtS: number, fullEffortRadS2: number): number {
  if (dtS <= 1e-6 || fullEffortRadS2 <= 0) return 0;
  const acceleration = (now.angularRateRadS - before.angularRateRadS) / dtS;
  return Math.max(-1, Math.min(1, acceleration / fullEffortRadS2));
}

/** The RCS keys held, for the jets: only for a vessel in physics with RCS blocks that have propellant to draw on (a drawing of sim state). */
function rcsIntent(vessel: VesselState, assembly: Assembly): { along: number; across: number; steer: number } | undefined {
  if (vessel.isDebris || vessel.motion.kind !== 'physics' || vessel.rcsOff) return undefined;
  if (vessel.translate.along === 0 && vessel.translate.across === 0 && vessel.steer === 0) return undefined;
  if (rcsThrusters(assembly).length === 0) return undefined;
  if (!feedPlan(assembly, vessel.propellant, true).thrusters.some((thruster) => thruster.pool !== null)) return undefined;
  return { along: vessel.translate.along, across: vessel.translate.across, steer: vessel.steer };
}

/**
 * One flight: it owns the world, steps it, and works out what the view and
 * the HUD should show each frame. It does not touch the DOM or PixiJS
 * itself; it hands plain data to the view and the HUD.
 */
/** The air the HUD's atmosphere bar draws, from the body's data; null without air. */
function atmosphereBarInput(body: Body, appearance: BodyAppearance): AtmosphereBarInput | null {
  if (!body.atmosphere) return null;
  const low = appearance.skyLowColor ?? appearance.groundColor;
  return { topAltitudeM: body.atmosphere.topAltitudeM, lowColor: low, highColor: appearance.skyHighColor ?? low };
}

/** A world kept for "revert 30 s / 3 min", with the real time it was kept at. */
interface TrailEntry {
  readonly world: WorldState;
  readonly realS: number;
}


/** A drawn orbit's patch, for ghosts on it (2026-12-18): its body, where the body is drawn, the patch's start, and its closest pass. */
interface OrbitPatchFrame {
  readonly bodyId: string;
  readonly centre: Vec2;
  readonly state: StateVector;
  readonly startS: number;
  readonly endS: number;
  readonly mu: number;
  readonly closest: { readonly atS: number; readonly childId: string } | null;
}

export class FlightScene {
  private world: WorldState;
  /** The world one step ago, for interpolating between steps. */
  private previous: WorldState;
  /** 2026-12-18: the g-force meter's reading, sampled after each step. */
  private readonly accelerometer = new Accelerometer();
  /** What "revert to launch" restores. */
  private revertPoint: WorldState;
  private liftedOff = false;
  /** Worlds kept as the flight goes (one every few seconds of flight time, the last few minutes), for "revert 30 s / 3 min". */
  /** The revert history: kept worlds, each with the real (played) time it was kept at. */
  private trail: TrailEntry[] = [];
  /** Real seconds played in this flight scene: one fixed step per main-loop tick, whatever the warp; pauses don't count. */
  private realS = 0;
  /** The world just before the most recent burn began (the throttle opening from nothing), for "revert to last burn". */
  private burnPoint: WorldState | null = null;
  private wreck: Wreck | null = null;
  /** After two vessels dock the pair's centre of mass is not the flown vessel's: the camera eases across that jump instead of snapping. */
  private dockEase: { offset: Vec2; atMs: number } | null = null;
  private queued: Command[] = [];
  private zoom = DEFAULT_ZOOM;
  /** 2026-12-12: where the wheel has sent the zoom; `zoom` glides there frame by frame. */
  private zoomTarget = DEFAULT_ZOOM;
  /** 2026-12-12: the camera's turn eased with a little inertia, and when the last frame was drawn (ms). */
  private readonly turn = new CameraTurn();
  private lastFrameMs: number | null = null;
  /** 2026-12-12: each vessel's radiator temperature, heating and cooling gradually, for the panels' glow (drawing only). */
  private readonly radiatorTemps = new RadiatorTemperatures();
  private frameDtS = 0;
  /** How the flight camera turns (Milestone UX): Auto (local vertical up near the ground), Chase (the nose up) or Free (north up). */
  private cameraMode: CameraMode = 'auto';
  /** 2026-12-13 (the user): the map is a separate screen (setting "Zoom out into the map" off): zooming out never fades into it or turns north up. */
  separateMap = false;
  /** Zoom to fit the flown vessel on the next frame (Milestone UX). */
  private fitPending = false;
  /** A short shake at lift-off and staging (Milestone UX): when it started (ms) and how big (pixels). Drawing only. */
  private shakeFrom: { readonly atMs: number; readonly px: number } | null = null;

  /** Steps the camera mode on and returns its name for a message. */
  cycleCamera(): string {
    this.cameraMode = this.cameraMode === 'auto' ? 'chase' : this.cameraMode === 'chase' ? 'free' : 'auto';
    return CAMERA_MODE_NAMES[this.cameraMode];
  }

  get cameraModeName(): string {
    return CAMERA_MODE_NAMES[this.cameraMode];
  }

  /** Zooms so the flown vessel fills about half the screen's height. */
  zoomToFit(): void {
    this.fitPending = true;
  }

  /** Starts a shake of `px` pixels that dies away in about half a second. */
  shake(px: number): void {
    this.shakeFrom = { atMs: performance.now(), px };
  }
  /** How long the last redo of the predicted path took (ms), so a burn's faster refresh stays cheap. */
  private patchesCostMs = 0;
  private viewPartId: string | null = null;
  private viewVesselId: string | null = null;
  private readonly alignment = new VerticalAlignment();
  private bodyId: string;
  private highestAltitudeM = 0;
  private topSpeedMS = 0;
  /** The predicted path with the chain of nodes on it, as last worked out for the map. */
  private chain: VesselChain | null = null;
  /** The nodes as last edited on the map, until the sim has caught up with them. */
  private plannedNodes: EditedNode[] | null = null;
  /** Which node of the chain the map's handles and the node panel edit. */
  private selected = 0;
  /** Milestone T: the game time of the last map frame, so a pulsar's beams are drawn only when time runs slowly enough to see them turn. */
  private lastMapTimeS = Number.NaN;
  private patchesKey = '';
  /** The last frame drawn, for picking a part under the mouse (the part menu, Milestone 7b). */
  private lastFrame: FlightFrame | null = null;
  /** The closest approach to the target on the path the map shows, worked out with the prediction (Milestone 7 step A4). */
  private approach: { key: string; chain: VesselChain | null; value: TargetApproach | null } = { key: '', chain: null, value: null };
  private flown: { key: string; chain: VesselChain | null; value: TargetApproach | null } = { key: '', chain: null, value: null };
  private plan: { key: string; atMs: number; value: TransferPlan | null } = { key: '', atMs: -Infinity, value: null };
  private patchesAtMs = 0;
  private patchesFor: object | null = null;
  /** Flight time when the vessel was last seen, kept for the summary after it is destroyed. */
  private lastFlightTimeS: number | null = null;
  /** Samples and marks for the flight report, from the last launch or load. */
  private log: FlightLog;

  constructor(
    private readonly sim: SimContext,
    world: WorldState,
    private readonly view: FlightView,
    private readonly onEvents: EventListener,
  ) {
    this.world = world;
    this.previous = world;
    this.revertPoint = world;
    this.bodyId = activeVessel(world)?.bodyId ?? sim.bodies.homeId;
    this.log = logFor(world);
  }

  /** The flight report's log: from the last launch, revert or load. */
  get flightLog(): FlightLog {
    return this.log;
  }

  get state(): WorldState {
    return this.world;
  }

  /** Replaces the world, as when a scenario or a save is loaded. */
  load(world: WorldState): void {
    this.world = world;
    this.previous = world;
    this.accelerometer.reset();
    this.revertPoint = world;
    this.trail = [];
    this.burnPoint = null;
    this.dockEase = null;
    this.liftedOff = false;
    this.wreck = null;
    this.queued = [];
    this.bodyId = activeVessel(world)?.bodyId ?? this.sim.bodies.homeId;
    this.alignment.reset();
    this.turn.reset();
    this.highestAltitudeM = 0;
    this.topSpeedMS = 0;
    this.lastFlightTimeS = null;
    this.log = logFor(world);
    this.plannedNodes = null;
    this.chain = null;
    this.selected = 0;
    this.patchesKey = '';
    this.view.clearEffects();
    this.viewPartId = null;
    this.viewVesselId = null;
    this.shakeFrom = null;
    this.undo = null;
  }

  /** 2026-12-16 (the user: "un revert"): the flight as it was just before the last revert, to go back to it. */
  private undo: {
    world: WorldState;
    revertPoint: WorldState;
    trail: TrailEntry[];
    realS: number;
    burnPoint: WorldState | null;
    liftedOff: boolean;
    highestAltitudeM: number;
    topSpeedMS: number;
  } | null = null;

  private keepUndo(): NonNullable<FlightScene['undo']> {
    return {
      world: this.world,
      revertPoint: this.revertPoint,
      trail: this.trail,
      realS: this.realS,
      burnPoint: this.burnPoint,
      liftedOff: this.liftedOff,
      highestAltitudeM: this.highestAltitudeM,
      topSpeedMS: this.topSpeedMS,
    };
  }

  /** Whether the last revert can be undone (nothing else has replaced the flight since). */
  get canUndoRevert(): boolean {
    return this.undo !== null;
  }

  /** Undoes the last revert: the flight returns to where it was when the revert was chosen, its history with it. */
  undoRevert(): void {
    const undo = this.undo;
    if (!undo) return;
    this.load(undo.world);
    this.revertPoint = undo.revertPoint;
    this.trail = undo.trail;
    this.realS = undo.realS;
    this.burnPoint = undo.burnPoint;
    this.liftedOff = undo.liftedOff;
    this.highestAltitudeM = undo.highestAltitudeM;
    this.topSpeedMS = undo.topSpeedMS;
  }

  /** Figures for the flight summary. */
  flightStats(): FlightStats {
    const vessel = activeVessel(this.world);
    if (vessel) {
      this.lastFlightTimeS = vessel.launchedAtS === null ? null : this.world.timeS - vessel.launchedAtS;
    }
    return {
      flightTimeS: this.lastFlightTimeS,
      highestAltitudeM: this.highestAltitudeM,
      topSpeedMS: this.topSpeedMS,
    };
  }

  /** Puts the world back to how it was when the rocket was put on the pad (or the save was loaded): science, funds and all. */
  revertToLaunch(): void {
    const world = this.revertPoint;
    const undo = this.keepUndo();
    this.load(world);
    this.revertPoint = world;
    this.undo = undo;
  }

  /** Whether there is somewhere to go back to: `burn` (before the last burn) or a number of seconds of real (played) time. */
  canRevertBack(kind: 'burn' | number): boolean {
    return kind === 'burn' ? this.burnPoint !== null : this.trailPoint(kind) !== null;
  }

  /** The newest kept world at least `seconds` older than now, or the oldest kept one if the flight is younger than that. */
  private trailPoint(seconds: number): TrailEntry | null {
    if (this.trail.length === 0) return null;
    // Real time, not game time (2026-12-04): "30 s ago" under 1000× warp is 30 s of play, not 30 s of flight.
    const limit = this.realS - seconds;
    const older = this.trail.filter((entry) => entry.realS <= limit);
    return older.length > 0 ? older[older.length - 1]! : this.trail[0]!;
  }

  /**
   * Puts the flight back: before the last burn, or `kind` seconds ago (as far as the kept history goes). Everything that
   * happened since is undone; "revert to launch" still returns to lift-off.
   */
  revertBack(kind: 'burn' | number): void {
    const point = kind === 'burn' ? null : this.trailPoint(kind);
    const target = kind === 'burn' ? this.burnPoint : point?.world;
    if (!target) return;
    const launchPoint = this.revertPoint;
    const lifted = this.liftedOff;
    const kept = this.trail.filter((entry) => entry.world.timeS < target.timeS);
    // Real time goes back with the flight, so the next "30 s ago" counts from the point returned to.
    const realS = point ? point.realS : (kept.at(-1)?.realS ?? this.realS);
    const undo = this.keepUndo();
    this.load(target);
    this.undo = undo;
    this.revertPoint = launchPoint;
    this.liftedOff = lifted;
    this.trail = kept;
    this.realS = realS;
  }

  /** The world and the point "revert to launch" returns to, for saving. */
  snapshot(): { world: WorldState; revertToLaunch: WorldState | null } {
    return { world: this.world, revertToLaunch: activeVessel(this.world) ? this.revertPoint : null };
  }

  /** Restores a saved world and its revert point. */
  restore(world: WorldState, revertToLaunch: WorldState | null): void {
    this.load(world);
    if (revertToLaunch) this.revertPoint = revertToLaunch;
    // A vessel that has already lifted off keeps the revert point it was saved with.
    this.liftedOff = activeVessel(world)?.launchedAtS != null;
  }

  /** Keeps `before` in the revert history: one world every 5 s of real time, the last 200 s; and the start of each burn. */
  private keepTrail(before: WorldState): void {
    const flown = activeVessel(before);
    if (!flown) return;
    const realS = this.realS;
    const last = this.trail[this.trail.length - 1];
    if (!last || realS - last.realS >= 5) {
      this.trail.push({ world: before, realS });
      while (this.trail.length > 0 && realS - this.trail[0]!.realS > 200) this.trail.shift();
    }
    const after = activeVessel(this.world);
    if (after && after.id === flown.id && flown.throttle === 0 && after.throttle > 0) this.burnPoint = before;
  }

  /** Applies a command at once, without advancing time. For actions taken from menus. */
  applyNow(command: Command): void {
    const before = this.world;
    const result = applyCommand(before, command, this.sim);
    this.world = result.world;
    this.previous = result.world;
    this.log = logForWorld(this.log, this.world);
    this.log.events(result.events, before.activeVesselId);
    if (result.events.length > 0) this.onEvents(result.events, before.activeVesselId);
  }

  /** Replaces the world but keeps the flight's revert point and statistics. */
  replaceWorld(world: WorldState): void {
    this.world = world;
    this.previous = world;
    this.accelerometer.reset();
  }

  /** Adds a command to be applied on the next step. */
  queue(command: Command): void {
    this.queued.push(command);
  }

  /** Centers the flight view on a part of the flown vessel, or back on the vessel when `partId` is null. Cleared when another vessel is flown. */
  viewOnPart(partId: string | null): void {
    this.viewPartId = partId;
    this.viewVesselId = partId === null ? null : this.world.activeVesselId;
  }

  /** A wheel step: the zoom glides to the new level over the next frames (2026-12-12). */
  zoomBy(wheelDeltaY: number): void {
    this.zoomTarget = zoomByWheel(this.zoomTarget, wheelDeltaY);
  }

  /** The flight camera's zoom as drawn now (pixels per metre), for the smooth hand-over to the map (Milestone LF). */
  get zoomLevel(): number {
    return this.zoom;
  }

  /** Sets the zoom at once. With a target, the zoom then glides on to it (a hand-over from the map mid-glide). */
  setZoom(zoom: number, target = zoom): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, target));
  }

  /** Whether the wheel has sent the flight camera as far out as it goes: zooming out further hands over to the map. */
  get atFarthestZoom(): boolean {
    return this.zoomTarget <= MIN_ZOOM * 1.0001;
  }

  /** Whether the zoom as drawn has reached the farthest, so the map can take over without a visible change. */
  get drawnAtFarthestZoom(): boolean {
    return this.zoom <= MIN_ZOOM * 1.001;
  }

  /** Advances the world by one fixed step, with the keys held and pressed during it. */
  step(held: ReadonlySet<Action>, pressed: readonly Action[]): void {
    const flown0 = activeVessel(this.world);
    const controls = flown0
      ? {
          ...flown0,
          warpIndex: this.world.warpIndex,
          hasNode: burnNode(flown0) !== null,
          hasTarget: liveTarget(this.world) !== null,
          sasModes: allowed(this.world.career, this.sim.catalog).sasModes,
        }
      : undefined;
    const keyed = controls
      ? flightCommands(held, pressed, controls, FIXED_DT_S)
      : warpCommands(pressed, this.world.warpIndex);
    // [ and ] step through the other vessels close enough to switch to.
    for (const action of pressed) {
      if (action !== 'previousVessel' && action !== 'nextVessel') continue;
      const others = vesselsInRange(this.world, this.sim);
      const target = action === 'nextVessel' ? others[0] : others.at(-1);
      if (target) keyed.push({ type: 'switchVessel', vesselId: target.id });
    }
    // Y aims at the next vessel in range, then at nothing.
    if (controls && pressed.includes('cycleTarget')) {
      const next = nextTargetInRange(this.world, this.sim);
      keyed.push(next ? { type: 'setTarget', ...next } : { type: 'setTarget', kind: null });
    }
    const commands = [...this.queued, ...keyed];
    this.queued = [];

    const before = this.world;
    const result = tickWorld(before, commands, this.sim);
    this.previous = before;
    this.world = result.world;

    const flown = activeVessel(this.world);
    if (flown) {
      const readouts = flightReadouts(flown, this.world.timeS, this.sim, this.world.rules.heatMultiplier);
      this.highestAltitudeM = Math.max(this.highestAltitudeM, readouts.altitudeM);
      this.topSpeedMS = Math.max(this.topSpeedMS, readouts.surfaceSpeedMS);
      this.lastFlightTimeS = readouts.missionTimeS;
      this.accelerometer.sample(this.world, this.sim, readouts, FIXED_DT_S);
    } else {
      this.accelerometer.reset();
    }

    this.log = logForWorld(this.log, this.world);
    logTick(this.log, before, this.world, result.events, this.sim);
    this.keepTrail(before);
    this.realS += FIXED_DT_S;

    // Once the sim has the node the player set (or has finished or dropped it), stop overriding it.
    if (this.plannedNodes && commands.length === 0) this.plannedNodes = null;

    /** Where each vessel destroyed this step blew up, when that was in the air rather than on the ground. */
    const blewUpAt = new Map<string, Vec2>();
    for (const event of result.events) {
      // Milestone A (A10): a trap's blast, drawn where it happened, out to its reach (only round the body in view).
      if (event.type === 'trapFailed') this.view.blast(event.r, event.timeS, event.radiusM);
      if (event.type === 'destroyed') {
        const lost = findVessel(before, event.vesselId);
        const sizeM = lost ? vesselAssembly(lost, this.sim.catalog).heightM : 4;
        // Milestone LF: a vessel torn apart by heat or air load high above the ground explodes where it was, not on the
        // ground below it (where the camera would follow).
        let at = event.collision?.at;
        if (!at && lost && event.bodyId === lost.bodyId) {
          const r = vesselKinematics(lost, before.timeS, this.sim).r;
          const lostBody = getBody(this.sim.bodies, lost.bodyId);
          if (heightAboveGroundM(lostBody, r, before.timeS) > Math.max(25, sizeM * 2)) at = r;
        }
        if (at) blewUpAt.set(event.vesselId, at);
        this.view.explode(event.longitudeRad, event.timeS, Math.max(3, sizeM * 0.55), at);
      }
      // 2026-12-13: a part crushed by a gas giant's air caves in where it was.
      if (event.type === 'partLost' && event.cause === 'pressure' && event.partId) {
        const lost = findVessel(before, event.vesselId);
        if (lost) {
          const assembly = vesselAssembly(lost, this.sim.catalog);
          const part = assembly.allParts.find((candidate) => candidate.instanceId === event.partId);
          if (part) {
            const props = massProps(assembly, lost.propellant);
            const { r, angleRad } = vesselKinematics(lost, before.timeS, this.sim);
            const alongM = part.centreM - props.comM;
            const acrossM = part.acrossM - props.comAcrossM;
            const at = { x: r.x + Math.cos(angleRad) * alongM - Math.sin(angleRad) * acrossM, y: r.y + Math.sin(angleRad) * alongM + Math.cos(angleRad) * acrossM };
            this.view.crush(at, Math.max(part.diameterM, part.heightM * 0.6));
          }
        }
      }
      if (event.vesselId !== before.activeVesselId) continue;
      if (event.type === 'liftoff' && !this.liftedOff) {
        // "Revert to launch" returns to the rocket as it was put on the pad, not to lift-off (2026-12-16, the user: "when
        // reverting to launch science collected does not reset"): experiments run on the pad are undone too.
        this.liftedOff = true;
      }
      if (event.type === 'docked') {
        // Where the camera was looking (the flown vessel's centre a step on) against where the pair's centre now is.
        const was = findVessel(before, event.vesselId);
        const now = findVessel(this.world, event.vesselId);
        if (was && now && was.motion.kind === 'physics' && now.motion.kind === 'physics') {
          const dtS = this.world.timeS - before.timeS;
          this.dockEase = { offset: { x: was.motion.r.x + was.motion.v.x * dtS - now.motion.r.x, y: was.motion.r.y + was.motion.v.y * dtS - now.motion.r.y }, atMs: performance.now() };
        }
      }
      if (event.type === 'destroyed') {
        const at = blewUpAt.get(event.vesselId);
        this.wreck = { bodyId: event.bodyId, longitudeRad: event.longitudeRad, ...(at ? { at } : {}) };
      }
    }
    if (result.events.length > 0) this.onEvents(result.events, before.activeVesselId);
  }

  /**
   * Points the view at a world's launch site with nothing flown (Milestone LF: the SFS-style space center, which shows the
   * live pad, terrain and sky behind its buttons). Forgets any wreck being looked at.
   */
  showLaunchSite(bodyId: string): void {
    this.bodyId = bodyId;
    this.wreck = null;
    this.zoom = this.zoomTarget = 4.5;
    this.turn.reset();
  }

  /** Parts of the flown vessel outlined because the staging list points at them (2026-12-05). */
  private highlighted: readonly string[] | null = null;

  /** Outlines a part of the flown vessel and its mirror twin (null clears it). */
  highlightPart(partId: string | null): void {
    const vessel = activeVessel(this.world);
    const part = partId && vessel ? vessel.blueprint.parts.find((candidate) => candidate.id === partId) : undefined;
    this.highlighted = part ? [part.id, ...(part.mirror ? [part.mirror] : [])] : null;
  }

  /** Draws the world as it is `alpha` of the way from the previous step to the current one. */
  frame(alpha: number, screenWidth: number, screenHeight: number): void {
    // 2026-12-12: real time since the last drawn frame, for the zoom's glide and the camera's eased turn.
    const nowMs = performance.now();
    this.frameDtS = this.lastFrameMs === null ? 0 : (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    this.zoom = easeZoom(this.zoom, this.zoomTarget, this.frameDtS);
    const timeS = this.previous.timeS + alpha * (this.world.timeS - this.previous.timeS);
    const active = activeVessel(this.world);
    if (active) this.bodyId = active.bodyId;
    const body = getBody(this.sim.bodies, this.wreck && !active ? this.wreck.bodyId : this.bodyId);

    const vessels: FrameVessel[] = [];
    this.radiatorTemps.beginFrame();
    // Milestone LF lighting: where the star is from this body, once per frame (its centre, in the body's frame). Milestone N: the
    // body's own star (Cinder for Gloam); between the stars, the nearest star.
    const ownStar = body.isSpace ? this.nearestStar(activeVessel(this.world) ?? null) : starOf(this.sim.bodies, body.id);
    const hostRoot = body.isSpace
      ? (ownStar ? vscale(bodyRootStateAt(this.sim.bodies, ownStar.id, timeS).r, -1) : VEC_ZERO_2)
      : bodyStarStateAt(this.sim.bodies, body.id, timeS).r;
    let focus: Vec2 | null = null;
    let flownAngleRad: number | null = null;
    for (const vessel of this.world.vessels) {
      if (vessel.bodyId !== body.id) continue;
      const now = vesselKinematics(vessel, this.world.timeS, this.sim);
      const earlier = findVessel(this.previous, vessel.id);
      // Interpolate only between two steps of the same kind of motion.
      const before =
        earlier && earlier.motion.kind === vessel.motion.kind && earlier.bodyId === vessel.bodyId
          ? vesselKinematics(earlier, this.previous.timeS, this.sim)
          : now;
      const r = vlerp(before.r, now.r, alpha);
      const assembly = vesselAssembly(vessel, this.sim.catalog);
      const mainOpen = parachuteOpenFraction(vessel.parachute, timeS, this.sim.catalog.tuning.parachuteOpeningTimeS);
      // A drogue (Milestone 10) is drawn as a small canopy until the main opens.
      const drogueAt = vessel.parachute.status === 'armed' || vessel.parachute.status === 'deployed' ? vessel.parachute.drogueAtS : undefined;
      const drogueOpen = drogueAt === undefined ? 0 : Math.min(1, Math.max(0, (timeS - drogueAt) / this.sim.catalog.tuning.parachuteOpeningTimeS));
      const open = mainOpen > 0 ? mainOpen : drogueOpen;
      const canopyAreaM2 = mainOpen > 0 ? fullParachuteAreaM2(assembly) : drogueAreaM2(assembly);
      const air = referenceVelocity(body, now.r, now.v, 'surface');
      const props = massProps(assembly, vessel.propellant);
      const look = heatLook(vessel, assembly, timeS, this.sim);
      const burningNow = engineStatus(vessel, assembly).burningEngines;
      // Lights (Milestone UX): the longest reach of its lights, while they are on.
      const lightRangeM = vessel.lightsOn ? Math.max(0, ...massParts(assembly).map((part) => part.def.light?.rangeM ?? 0)) : 0;
      vessels.push({
        id: vessel.id,
        blueprint: vessel.blueprint,
        ...(lightRangeM > 0 ? { lightRangeM } : {}),
        heatGlow: look.glow,
        // Heat bars (2026-12-01): only the flown vessel's parts.
        ...(vessel.id === this.world.activeVesselId && vessel.heat ? { partHeat: partHeatFractions(vessel, assembly, timeS, this.sim) } : {}),
        scorch: look.scorch,
        assembly,
        r,
        angleRad: before.angleRad + alpha * angleDelta(before.angleRad, now.angleRad),
        comM: props.comM,
        comAcrossM: props.comAcrossM,
        label: vessel.id !== this.world.activeVesselId && !vessel.isDebris ? vessel.name : null,
        engines: burningNow.map(({ engine, output }) => ({
          id: engine.part.instanceId,
          output,
          // 2026-12-12: a fusion engine's spool-up, for the plume's spool-up look.
          ...(engine.part.def.engine?.fusion ? { spool: fusionShare(vessel.fusion, engine.part.instanceId) } : {}),
        })),
        gimbalCommand: earlier && earlier.motion.kind === 'physics' && vessel.motion.kind === 'physics' ? turnEffort(earlier, vessel, this.world.timeS - this.previous.timeS, this.sim.catalog.tuning.turnAcceleration.minRadS2 * 3) : 0,
        debris: vessel.isDebris,
        rcs: rcsIntent(vessel, assembly),
        legsOut: legsOutFraction(vessel.legs, timeS, this.sim.catalog.tuning.legs.deployTimeS),
        // 2026-12-12: legs on the ground drawn squashed as far as their struts are pushed in.
        ...((pushed) => (pushed ? { legCompression: pushed } : {}))(
          legsOutFraction(vessel.legs, timeS, this.sim.catalog.tuning.legs.deployTimeS) === 1
            ? legCompressionsM(body, assembly, props, true, r, before.angleRad + alpha * angleDelta(before.angleRad, now.angleRad), timeS, this.sim.catalog.tuning)
            : undefined,
        ),
        panels: panelFractions(vessel.panels, timeS),
        // 2026-12-12: radiators glow with the heat they carry, warming and cooling gradually.
        ...(vessel.panels
          ? { radiatorTempK: this.radiatorTemps.sample(vessel.id, radiatorLoad(vessel, assembly, burningNow, body.atmosphere ? airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa : 0), timeS) }
          : {}),
        sunRad: Math.atan2(-hostRoot.y - r.y, -hostRoot.x - r.x),
        airflowRad: Math.atan2(air.y, air.x),
        airSpeedMS: Math.hypot(air.x, air.y),
        // 2026-12-01: Mach number and dynamic pressure, for the vapor cone, shock lines and speed streaks.
        ...(body.atmosphere ? (({ machNumber, dynamicPressurePa }) => ({ mach: machNumber ?? 0, dynamicPressurePa }))(airFlow(body, Math.hypot(r.x, r.y) - body.radiusM, Math.hypot(air.x, air.y))) : {}),
        sunlit: sunlightAt(this.sim.bodies, vessel.bodyId, r, timeS, 1).lit,
        pressureFraction: body.atmosphere
          ? airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa / body.atmosphere.seaLevelPressurePa
          : 0,
        // Once it is standing on the ground the canopy has collapsed, so it is not drawn.
        parachute:
          open > 0 && vessel.motion.kind !== 'landed'
            ? {
                open,
                dragAreaM2: canopyAreaM2,
                // It streams out behind the motion through the air; at rest it hangs straight up.
                trailRad: Math.hypot(air.x, air.y) > 1 ? Math.atan2(-air.y, -air.x) : Math.atan2(now.r.y, now.r.x),
              }
            : null,
      });
      if (vessel.id === this.world.activeVesselId) {
        focus = r;
        flownAngleRad = vessels[vessels.length - 1]!.angleRad;
        if (this.fitPending) {
          this.fitPending = false;
          const parts = assembly.allParts;
          const spanM = Math.max(4, Math.max(...parts.map((part) => part.bottomM + part.heightM)) - Math.min(...parts.map((part) => part.bottomM)), Math.max(...parts.map((part) => Math.abs(part.acrossM) * 2 + part.diameterM)));
          this.zoom = this.zoomTarget = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (screenHeight * 0.5) / spanM));
        }
        // "Center view on this part": the camera follows one part instead of the center of mass (a drawing choice only).
        if (this.viewVesselId !== vessel.id) this.viewPartId = null;
        if (this.viewPartId !== null) {
          const part = assembly.allParts.find((candidate) => candidate.instanceId === this.viewPartId);
          if (part) focus = drawingToBody(vessels[vessels.length - 1]!, drawnX(part), part.centreM);
          else this.viewPartId = null;
        }
      }
    }

    if (!focus) {
      focus = this.wreck
        ? (this.wreck.at ?? surfaceStateAt(body, this.wreck.longitudeRad, timeS, 4 + terrainHeightM(body, this.wreck.longitudeRad)).r)
        : surfaceStateAt(body, body.launchSite?.longitudeRad ?? Math.PI / 2, timeS, 4).r;
    }

    const camera = this.cameraFor(this.shaken(this.dockEased(focus)), body, screenWidth, screenHeight, flownAngleRad);
    // Milestone UX: flags planted here, and how dark it is at the focus (the star's direction from this body).
    const star = body.isStar || body.isSpace ? null : bodyStarStateAt(this.sim.bodies, body.id, timeS).r;
    const night = nightFraction(focus, star ? { x: -star.x, y: -star.y } : null, Math.hypot(focus.x, focus.y) - body.radiusM, Math.max(50_000, (body.atmosphere?.topAltitudeM ?? 0) * 0.7));
    const flags = (this.world.flags ?? []).filter((flag) => flag.bodyId === body.id);
    const frame: FlightFrame = {
      camera,
      mapFade: this.separateMap ? 0 : mapFadeIn(this.zoom),
      body,
      bodyRotationRad: bodyRotationAt(body, timeS),
      timeS,
      vessels,
      ...(this.highlighted && active ? { highlightPartIds: this.highlighted, highlightVesselId: active.id } : {}),
      ...(flags.length > 0 ? { flags } : {}),
      night,
      ...(star ? { sunFromBodyRad: Math.atan2(-star.y, -star.x) } : {}),
      ...this.starSky(body, focus, ownStar, timeS, active ? this.skyMotion(active, timeS) : null),
    };
    this.view.update(frame);
    this.lastFrame = frame;
  }

  /** Milestone N: between the stars, the star nearest the vessel (or Halcyon's position as root, if none). */
  private nearestStar(vessel: VesselState | null): Body | null {
    const at = vessel ? vesselKinematics(vessel, this.world.timeS, this.sim).r : VEC_ZERO_2;
    let best: Body | null = null;
    for (const body of this.sim.bodies.list) {
      if (!body.isStar) continue;
      // Milestone T: Spark moves round Kindle, so a star's place is worked out (the fixed stars' is their fixed position).
      const p = bodyRootStateAt(this.sim.bodies, body.id, this.world.timeS).r;
      const q = best ? bodyRootStateAt(this.sim.bodies, best.id, this.world.timeS).r : VEC_ZERO_2;
      if (!best || Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(q.x - at.x, q.y - at.y)) best = body;
    }
    return best;
  }

  /**
   * Milestone N: the other stars as points in the sky (in their real direction, brighter when near and luminous), and the light of
   * the vessel's own star. Around Halcyon its light is left as it was (no tint) so nothing there changes.
   */
  private starSky(
    body: Body,
    focus: Vec2,
    ownStar: Body | null,
    timeS: number,
    motion: SkyMotion | null,
  ): Pick<FlightFrame, 'farStars' | 'starLightTint' | 'starGlowColor' | 'skyMotion'> {
    const bodyRoot = bodyRootStateAt(this.sim.bodies, body.id, timeS).r;
    const here = { x: bodyRoot.x + focus.x, y: bodyRoot.y + focus.y };
    const farStars: FarStar[] = [];
    for (const star of this.sim.bodies.list) {
      if (!star.isStar || (star === ownStar && !body.isSpace)) continue;
      const at = bodyRootStateAt(this.sim.bodies, star.id, timeS).r;
      const dx = at.x - here.x;
      const dy = at.y - here.y;
      farStars.push(seenFarStar(Math.atan2(dy, dx), Math.hypot(dx, dy), star.luminosity, star.temperatureK ?? 5_800, motion));
    }
    const tinted = ownStar && !body.isSpace && ownStar.temperatureK !== undefined && ownStar.id !== 'halcyon';
    return {
      ...(farStars.length > 0 ? { farStars } : {}),
      ...(motion ? { skyMotion: motion } : {}),
      ...(tinted ? { starLightTint: starLightTint(ownStar.temperatureK!), starGlowColor: farStarColor(ownStar.temperatureK!) } : {}),
    };
  }

  /**
   * Milestone R: the flown vessel's motion as the sky sees it (direction and β), or null below the relativity threshold, where the
   * sky is drawn exactly as before.
   */
  private skyMotion(vessel: VesselState, timeS: number): SkyMotion | null {
    const v = relativisticVelocity(vessel, timeS, this.sim);
    if (v === null) return null;
    return { directionRad: Math.atan2(v.y, v.x), beta: Math.min(0.999_999_999, Math.hypot(v.x, v.y) / SPEED_OF_LIGHT_MS) };
  }

  /** Everything the map should show right now. */
  mapFrame(screenWidth: number, screenHeight: number): MapFrame {
    const timeS = this.world.timeS;
    const target = liveTarget(this.world);
    // Milestone N: the Neighborhood itself is no place on the map; its stars are.
    // Milestone T: a pulsar's beams turn once a second, so they are drawn only while time runs slowly enough to see them turn
    // (less than about a tenth of a turn a frame); at warp they would only flash about.
    const beamsSeen = Number.isFinite(this.lastMapTimeS) && Math.abs(timeS - this.lastMapTimeS) < 0.1;
    const compactLook = (body: Body): MapBody['compact'] | undefined => {
      if (!body.compact) return undefined;
      if (body.compact.kind === 'blackHole') return { kind: 'blackHole', schwarzschildM: schwarzschildRadiusM(body.mu) };
      const pulsar = pulsarOf(body);
      return {
        kind: 'neutronStar',
        beamAxisRad: pulsar && beamsSeen ? beamAxisRad(body, pulsar, timeS) : null,
        beamHalfWidthRad: pulsar ? pulsar.beamHalfWidthDeg * (Math.PI / 180) : 0,
        beamReachM: pulsar ? pulsar.reachM : 0,
      };
    };
    const bodies: MapBody[] = this.sim.bodies.list.filter((body) => !body.isSpace).map((body) => {
      const compactLookOf = compactLook(body);
      const star = starOf(this.sim.bodies, body.id);
      const appearance = this.sim.catalog.bodies[body.id]!.appearance;
      const parentPosition = body.parentId ? bodyRootStateAt(this.sim.bodies, body.parentId, timeS).r : { x: 0, y: 0 };
      return {
        id: body.id,
        name: body.name,
        position: bodyRootStateAt(this.sim.bodies, body.id, timeS).r,
        radiusM: body.radiusM,
        color: hexToNumber(appearance.groundColor),
        atmosphereM: body.atmosphere?.topAltitudeM ?? 0,
        skyColor: hexToNumber(appearance.skyLowColor ?? appearance.groundColor),
        skyHighColor: hexToNumber(appearance.skyHighColor ?? appearance.skyLowColor ?? appearance.groundColor),
        scaleHeightM: body.atmosphere?.scaleHeightM ?? 1,
        soiRadiusM: body.soiRadiusM,
        orbit: body.orbit ? elementsFromState(body.orbit.epochState, body.orbit.parentMu) : null,
        orbitCentre: parentPosition,
        target: target?.kind === 'body' && target.id === body.id,
        home: body.id === this.sim.bodies.homeId,
        // Milestone LF: the world's look from space.
        ...(appearance.surface ? { surface: appearance.surface } : {}),
        ...(appearance.seaColor ? { seaColor: hexToNumber(appearance.seaColor) } : {}),
        biomes: biomeArcsOf(this.sim.catalog.career.science.bodies[body.id]?.regions),
        ...(appearance.clouds ? { cloudColor: hexToNumber(appearance.clouds) } : {}),
        rotationRad: bodyRotationAt(body, timeS),
        soilColor: hexToNumber(appearance.soilColor),
        ...(body.terrain ? { heightAt: cachedTerrainHeight(body) } : {}),
        padLongitudeRad: body.launchSite?.longitudeRad ?? null,
        cloudTurnRad: bodyRotationAt(body, timeS) + cloudDriftRad(timeS, body.radiusM),
        // Gas giants (Milestone F): cloud bands instead of a surface, and Titanus's rings.
        ...(body.gasGiant ? { gasGiant: true, floorDepthM: body.gasGiant.floorDepthM } : {}),
        ...(body.id === 'titanus' ? { rings: TITANUS_RINGS } : {}),
        // Milestone N: stars in their own colour, and each world lit by its own star.
        ...(body.isStar ? { isStar: true, temperatureK: body.temperatureK ?? 5_800 } : {}),
        starPosition: body.isStar || !star ? null : bodyRootStateAt(this.sim.bodies, star.id, timeS).r,
        ...(compactLookOf ? { compact: compactLookOf } : {}),
      };
    });
    this.lastMapTimeS = timeS;

    const vessels: MapVessel[] = [];
    const orbits: MapOrbit[] = [];
    let node: MapNode | null = null;
    let otherNodes: MapFrame['otherNodes'] = [];
    let approach: MapFrame['approach'] = null;
    let targetOrbit: MapFrame['targetOrbit'] = null;
    let straightPaths: MapStraightPath[] = [];
    for (const vessel of this.world.vessels) {
      const body = getBody(this.sim.bodies, vessel.bodyId);
      const centre = bodyRootStateAt(this.sim.bodies, body.id, timeS).r;
      const { r, v, angleRad } = vesselKinematics(vessel, timeS, this.sim);
      const active = vessel.id === this.world.activeVesselId;
      vessels.push({
        id: vessel.id,
        name: vessel.name,
        position: { x: centre.x + r.x, y: centre.y + r.y },
        angleRad,
        active,
        debris: vessel.isDebris,
        target: target?.kind === 'vessel' && target.id === vessel.id,
      });
      if (target?.kind === 'vessel' && target.id === vessel.id && vessel.motion.kind !== 'landed' && body.mu > 0) {
        targetOrbit = { shape: elementsFromState({ r, v }, body.mu), centre, maxRadiusM: body.soiRadiusM };
      }
      if (!active || vessel.motion.kind === 'landed') continue;
      const predicted = this.predictedOrbits(vessel, { r, v }, timeS);
      // The planner's next window (Milestone 12p), marked on the orbit being flown.
      const transfer = this.transferPlan();
      const [first, ...rest] = predicted.orbits;
      if (first && transfer?.kind === 'window') {
        const at = propagateKepler({ r, v }, body.mu, transfer.burnAtS - timeS).r;
        orbits.push({ ...first, markers: [...first.markers, { kind: 'transfer', local: at, label: `${getBody(this.sim.bodies, transfer.plannedId).name} window ${formatSpeed(transfer.progradeMS)}` }] }, ...rest);
      } else {
        orbits.push(...predicted.orbits);
      }
      node = predicted.node;
      otherNodes = predicted.otherNodes;
      straightPaths = predicted.straight;
      const closest = this.targetApproach;
      if (closest?.kind === 'approach') {
        const centre = this.drawnCentre(closest.bodyId, closest.atS, timeS);
        approach = {
          vessel: { x: centre.x + closest.vesselR.x, y: centre.y + closest.vesselR.y },
          target: { x: centre.x + closest.targetR.x, y: centre.y + closest.targetR.y },
          label: `Closest to target ${formatDistance(closest.distanceM)} in ${formatClock(closest.atS - timeS)}`,
        };
      }
    }
    // The comm network (Milestone 9): each link in use, as a line between the two radios.
    const network = commNetwork(this.world, this.sim);
    const placeOf = new Map<string, Vec2>(network.nodes.map((entry) => [entry.id, entry.rootR]));
    placeOf.set(STATION_ID, bodyRootStateAt(this.sim.bodies, this.sim.bodies.homeId, timeS).r);
    const commLinks = network.links.flatMap((link) => {
      const a = placeOf.get(link.a);
      const b = placeOf.get(link.b);
      return a && b ? [{ a, b }] : [];
    });
    // Planted flags (Milestone UX): where each stands on its body now, relative to the root.
    const flags = (this.world.flags ?? []).map((flag) => {
      const at = surfaceStateAt(getBody(this.sim.bodies, flag.bodyId), flag.longitudeRad, timeS, 0).r;
      const centre = bodyRootStateAt(this.sim.bodies, flag.bodyId, timeS).r;
      return { position: { x: centre.x + at.x, y: centre.y + at.y }, label: flag.name };
    });
    // A burn program's path (2026-12-05) when one runs or the node panel asks for it; otherwise burn warp's own path.
    const planned = this.programPathNow();
    const { thrust, after } = this.anchoredPath(planned ? planned.burn : this.thrustPathNow(), planned?.after ?? [], bodies, timeS);
    const ghostFrame = this.ghostFrame(planned, [...thrust, ...after], bodies, timeS);
    if (ghostFrame.approach) approach = ghostFrame.approach;
    // A flight plan being drawn up (2026-12-17): its burns marked on the path, and the chosen node burn with its handles.
    const planMarks = this.planMapMarks(planned, bodies);
    otherNodes = [...(otherNodes ?? []), ...planMarks.marks];
    // Milestone R: above 1% of c, the distance to the trip's star both ways (home measure, and as seen from the ship).
    const flownNow = activeVessel(this.world);
    const relativity = flownNow ? relativityReadouts(flownNow, timeS, this.sim) : null;
    const seenStar = relativity?.star && relativity.gamma > 1 ? { starId: relativity.star.id, homeM: relativity.star.homeM, seenM: relativity.star.seenM } : null;
    return {
      ...(seenStar ? { seenStar } : {}),
      screenWidth, screenHeight, bodies, vessels, orbits, node, otherNodes, approach, targetOrbit, commLinks,
      ...(straightPaths.length > 0 ? { straightPaths } : {}),
      ...(flags.length > 0 ? { flags } : {}),
      ...(thrust.length > 1 ? { thrustPath: thrust } : {}),
      ...(after.length > 1 ? { thrustPathAfter: after } : {}),
      planNode: planMarks.node,
      ...(ghostFrame.ghosts.length > 0 ? { ghosts: ghostFrame.ghosts } : {}),
      ...(ghostFrame.mark ? { ghostMark: ghostFrame.mark } : {}),
      ...(planMarks.burns.length > 0 ? { planBurns: planMarks.burns } : {}),
    };
  }

  /** The drawn path's stretches, one per sphere, with where each body's centre is drawn (2026-12-18). */
  private pathLegs: PathLeg[] = [];

  /**
   * The drawn path from the vessel on, put together across spheres (2026-12-18): what is already flown is dropped every frame (the
   * path is worked out again only every second or so), and each stretch in another sphere is drawn joined to the one before it.
   */
  private anchoredPath(
    burn: readonly ThrustPathPoint[],
    after: readonly ThrustPathPoint[],
    bodies: readonly MapBody[],
    timeS: number,
  ): { thrust: ThrustPathPoint[]; after: ThrustPathPoint[] } {
    const vessel = activeVessel(this.world);
    const kinematics = vessel && vessel.motion.kind !== 'landed' ? vesselKinematics(vessel, timeS, this.sim) : null;
    const here: ThrustPathPoint | null = vessel && kinematics ? { x: kinematics.r.x, y: kinematics.r.y, bodyId: vessel.bodyId, timeS } : null;
    let trimmed = pathFromNow(burn, timeS, here);
    let rest: ThrustPathPoint[];
    if (trimmed.length >= 2) {
      rest = after.filter((point) => point.timeS === undefined || point.timeS >= timeS);
    } else {
      trimmed = [];
      rest = pathFromNow(after, timeS, here);
    }
    const rootNow = new Map<string, Vec2>();
    const bodyNow = (bodyId: string): Vec2 => {
      let at = rootNow.get(bodyId);
      if (!at) {
        at = bodies.find((body) => body.id === bodyId)?.position ?? bodyRootStateAt(this.sim.bodies, bodyId, timeS).r;
        rootNow.set(bodyId, at);
      }
      return at;
    };
    const joined = anchorPath([...trimmed, ...rest], bodyNow);
    this.pathLegs = joined.legs;
    return { thrust: joined.points.slice(0, trimmed.length), after: joined.points.slice(Math.max(0, trimmed.length - 1)) };
  }

  /** The node step of the plan being drawn up whose handles the map shows (set by the burn program window), or null. */
  planNodeStep: number | null = null;

  /** The plan being drawn up (not yet started): the window's choice, when it is a plan and nothing runs. */
  private draftPlan(): PlanProgram | null {
    const vessel = activeVessel(this.world);
    const program = this.previewProgram;
    return vessel && !vessel.burnProgram && program?.kind === 'plan' ? program : null;
  }

  /** The draft plan's last drawn path, for clicks on it: where each step began and the points with their times; null when none. */
  draftPlanPath(): ProgramPath | null {
    return this.draftPlan() ? (this.programPathCache?.path ?? null) : null;
  }

  private planMapMarks(
    planned: ProgramPath | null,
    bodies: readonly MapBody[],
  ): { marks: { position: Vec2; label: string }[]; node: MapNode | null; burns: { position: Vec2; step: number }[] } {
    const plan = this.draftPlan();
    const burns: { position: Vec2; step: number }[] = [];
    if (!plan || !planned) return { marks: [], node: null, burns };
    const at = (mark: PlanMark): Vec2 => {
      // Drawn on the joined path (2026-12-18): around where the mark's body is drawn on that stretch.
      const centre = legAt(this.pathLegs, mark.timeS, mark.bodyId)?.origin ?? bodies.find((body) => body.id === mark.bodyId)?.position ?? { x: 0, y: 0 };
      return { x: centre.x + mark.r.x, y: centre.y + mark.r.y };
    };
    const marks: { position: Vec2; label: string }[] = [];
    let node: MapNode | null = null;
    // Each step's time on the path, and its engine's (2026-12-17, the user: "show the duration of each step with flip and burn").
    const spans = new Map(planStepSpans(planned).map((span) => [span.index, span]));
    const seen = new Set<number>();
    for (const mark of planned.marks) {
      const step = plan.steps[mark.index];
      if (!step || seen.has(mark.index)) continue;
      seen.add(mark.index);
      const span = spans.get(mark.index);
      const time = span ? stepSpanWords(span.spanS, span.burnS) : '';
      const words = step.kind === 'node'
        ? `Burn ${mark.index + 1}: ${formatSpeed(nodeStepMS(step))}${time ? `, ${time}` : ''}`
        : `${mark.index + 1}. ${stepWords(step)}${time ? `, ${time}` : ''}`;
      if (step.kind === 'node' && mark.index === this.planNodeStep) {
        const speed = Math.hypot(mark.v.x, mark.v.y) || 1;
        const distance = Math.hypot(mark.r.x, mark.r.y) || 1;
        node = {
          position: at(mark),
          prograde: { x: mark.v.x / speed, y: mark.v.y / speed },
          radial: { x: mark.r.x / distance, y: mark.r.y / distance },
          label: words,
        };
      } else {
        marks.push({ position: at(mark), label: words });
        if (step.kind === 'node') burns.push({ position: at(mark), step: mark.index });
      }
    }
    return { marks, node, burns };
  }

  /** The node panel's "Show real path" (2026-12-05): draw the path a "Burn the node" program would fly. */
  showRealPath = false;
  /** The burn program window's choice before it starts (2026-12-17): its path is drawn while nothing runs. */
  previewProgram: BurnProgram | null = null;
  /** The last finished path and what it was for; the job flying the next one ahead, a little each frame (2026-12-17). */
  private programPathCache: { key: string; path: ProgramPath | null } | null = null;
  private programPathWork: { key: string; startedMs: number; job: Generator<void, ProgramPath | null> } | null = null;

  /**
   * The burn program's path, or the window's choice before it starts, or the node's real path when asked for. The path is flown
   * ahead by a job that runs a few milliseconds a frame, and started again at most every second once done; the last finished path
   * is drawn meanwhile (none while the program itself changed).
   */
  private programPathNow(): ProgramPath | null {
    const vessel = activeVessel(this.world);
    const program = vessel?.burnProgram ?? this.previewProgram ?? (vessel && this.showRealPath && burnNode(vessel) ? ({ kind: 'node' } as const) : null);
    if (!vessel || !program || vessel.motion.kind === 'landed') {
      this.programPathCache = null;
      this.programPathWork = null;
      return null;
    }
    const nowMs = performance.now();
    const node = burnNode(vessel);
    // A running program's own counters change every step: its path is keyed by what it was asked to do (a plan, by its step).
    const running = vessel.burnProgram;
    const asked = !running
      ? `draft:${JSON.stringify(program)}`
      : running.kind === 'plan'
        ? `plan:${running.targetId ?? ''}:${running.index}:${JSON.stringify(running.steps)}`
        : running.kind === 'flipBurn'
          ? `flipBurn:${running.bodyId}:${running.cruiseMS ?? ''}:${running.accelMS2 ?? ''}`
          : `${running.kind}`;
    const key = `${vessel.id}|${asked}|${node ? `${node.timeS}|${node.progradeMS}|${node.radialMS}` : ''}|${this.world.warpIndex}`;
    // A draft being edited (handles pulled on the map, 2026-12-17) keeps its last path drawn until the new one is done, and a job
    // for an older draft runs on for a moment rather than starting again every frame; a running program that changed drops its path.
    const draft = !running;
    if (this.programPathCache && this.programPathCache.key !== key && !draft) this.programPathCache = null;
    let work = this.programPathWork;
    if (work && work.key !== key && (!draft || nowMs - work.startedMs > DRAFT_PATH_RESTART_MS)) work = null;
    if (!work && (!this.programPathCache || this.programPathCache.key !== key || nowMs - this.programPathLastMs >= THRUST_PATH_REFRESH_MS)) {
      work = { key, startedMs: nowMs, job: programPathJob(this.world, this.sim, program, PROGRAM_PATH_MAX_STEPS) };
    }
    if (work) {
      for (;;) {
        const next = work.job.next();
        if (next.done) {
          this.programPathCache = { key: work.key, path: next.value };
          this.programPathLastMs = nowMs;
          work = null;
          break;
        }
        if (performance.now() - nowMs > PROGRAM_PATH_FRAME_MS) break;
      }
    }
    this.programPathWork = work;
    return this.programPathCache?.path ?? null;
  }

  private programPathLastMs = 0;

  /** Milestone F: the burn-warp thrust path, worked out again at most every `THRUST_PATH_REFRESH_MS` of real time (it flies the burn ahead). */
  private thrustPathCache: { atMs: number; key: string; points: readonly ThrustPathPoint[] } | null = null;

  private thrustPathNow(): readonly ThrustPathPoint[] {
    const vessel = activeVessel(this.world);
    if (!vessel || vessel.motion.kind !== 'physics' || !burnWarpOnly(vessel, this.sim)) {
      this.thrustPathCache = null;
      return [];
    }
    const nowMs = performance.now();
    // Recomputed at once when the warp level, throttle or SAS mode changes.
    const key = `${vessel.id}|${this.world.warpIndex}|${vessel.throttle}|${vessel.sasMode}`;
    const cached = this.thrustPathCache;
    if (cached && cached.key === key && nowMs - cached.atMs < THRUST_PATH_REFRESH_MS) return cached.points;
    const points = thrustPath(this.world, this.sim, undefined, THRUST_PATH_MAX_SLICES);
    this.thrustPathCache = { atMs: nowMs, key, points };
    return points;
  }

  /**
   * The active vessel's predicted path as map orbits, one per patch: the
   * path as it is, and the path planned after the maneuver node. The
   * prediction is the expensive part, so it is redone a few times a second
   * rather than every frame (and at once when the vessel's motion or node changes).
   */
  private predictedOrbits(
    vessel: VesselState,
    state: StateVector,
    timeS: number,
  ): { orbits: MapOrbit[]; node: MapNode | null; otherNodes: NonNullable<MapFrame['otherNodes']>; straight: MapStraightPath[] } {
    const nodes = this.chainNodes(vessel);
    const key = `${vessel.id}/${vessel.bodyId}/${vessel.motion.kind}/${nodes.map((node) => `${node.timeS},${node.progradeMS},${node.radialMS},${node.remaining ? 1 : 0}`).join(';')}`;
    const age = performance.now() - this.patchesAtMs;
    const onRails = vessel.motion.kind === 'rails';
    // While an engine or RCS thrusts the path changes every step, so it is redone every couple of frames (33 ms), but never
    // so often that the redo takes more than about a half of the time (the interval follows the measured cost: a path that
    // crosses into other spheres costs more, and so waits longer, but never three times its cost as before).
    const refreshMs = thrusting(vessel, this.sim) ? Math.max(33, this.patchesCostMs * 2) : 250;
    if (key !== this.patchesKey || (!onRails && age > refreshMs) || (onRails && this.patchesFor !== vessel.motion)) {
      // A first node whose burn has started no longer describes the path ahead: the chain leaves it out.
      const startedMs = performance.now();
      this.chain = vesselChain(vessel, nodes, timeS, this.sim);
      this.patchesKey = key;
      this.patchesAtMs = performance.now();
      this.patchesCostMs = this.patchesAtMs - startedMs;
      this.patchesFor = vessel.motion;
    }
    const chain = this.chain;
    if (!chain) return { orbits: [], node: null, otherNodes: [], straight: [] };
    const prediction = chain.prediction;

    const timings: ((nu: number) => number | null)[] = [];
    const patchFrames: OrbitPatchFrame[] = [];
    // Where each patch is drawn, joined across spheres (2026-12-19), in path order: leg by leg, patch by patch.
    const flat = prediction.legs.flatMap((leg, legIndex) => leg.map((patch, index) => ({ patch, fromNow: legIndex === 0 && index === 0 })));
    const origins = anchorPatches(
      flat.map(({ patch, fromNow }) => {
        const mu = getBody(this.sim.bodies, patch.bodyId).mu;
        const start = fromNow ? state : patch.state;
        const startS = fromNow ? timeS : patch.startS;
        let endR: Vec2 | null = null;
        if (mu > 0 && Number.isFinite(patch.endS)) {
          try {
            endR = propagateKepler(start, mu, patch.endS - startS).r;
          } catch {
            endR = null;
          }
        }
        return { bodyId: patch.bodyId, startR: patch.state.r, endR, ...(mu === 0 ? { fixed: true } : {}) };
      }),
      (bodyId) => bodyRootStateAt(this.sim.bodies, bodyId, timeS).r,
    );
    const originOf = new Map(flat.map(({ patch }, index) => [patch, origins[index]!]));
    const toOrbit = (patch: Patch, style: MapOrbit['style'], fromNow: boolean): MapOrbit | null => {
      const body = getBody(this.sim.bodies, patch.bodyId);
      const centre = originOf.get(patch) ?? bodyRootStateAt(this.sim.bodies, body.id, timeS).r;
      // The patch being flown is drawn from where the vessel is now, so it never trails behind it.
      const startState = fromNow ? state : patch.state;
      const startS = fromNow ? timeS : patch.startS;
      const elements = elementsFromState(startState, body.mu);
      // When the vessel reaches a point of this patch (a click on the map warps there), or null if not within it.
      const sinceP = (nu: number): number => timeSincePeriapsis(elements.semiLatusRectumM, elements.eccentricity, body.mu, wrapPi(nu));
      timings.push((nu: number) => {
        let waitS = sinceP(nu) - sinceP(elements.trueAnomalyRad);
        if (Number.isFinite(elements.periodS)) while (waitS < 0) waitS += elements.periodS;
        const atS = startS + waitS;
        return waitS >= 0 && atS <= patch.endS && atS > this.world.timeS ? atS : null;
      });
      patchFrames.push({ bodyId: body.id, centre, state: startState, startS, endS: patch.endS, mu: body.mu, closest: patch.closest ? { atS: patch.closest.atS, childId: patch.closest.childId } : null });
      const closed = Number.isFinite(elements.apoapsisRadiusM);
      const markers: MapMarker[] = [];

      let range: MapOrbit['range'] = null;
      if (Number.isFinite(patch.endS)) {
        const endState = propagateKepler(startState, body.mu, patch.endS - startS);
        let toNu = elementsFromState(endState, body.mu).trueAnomalyRad;
        // True anomaly only grows along the path; step it forward past the start. An open conic has no second lap: a leg that
        // ends where it starts (an event at once, as inside the air) runs on to where the conic leaves the sphere, never around
        // through the other branch of the hyperbola (2026-12-01: the "X" drawn through a world).
        if (closed) while (toNu <= elements.trueAnomalyRad) toNu += TWO_PI;
        else if (toNu <= elements.trueAnomalyRad) toNu = Infinity;
        range = { fromNu: elements.trueAnomalyRad, toNu };
        const names = { soiExit: `Leave ${body.name}`, soiEntry: 'Encounter', atmosphereEntry: 'Atmosphere', impact: 'Impact' };
        if (patch.end !== 'none' && patch.end !== 'maneuver') {
          markers.push({
            kind: patch.end === 'atmosphereEntry' ? 'atmosphere' : patch.end === 'impact' ? 'impact' : 'soi',
            local: endState.r,
            // The time to it (Milestone UX), while it is ahead.
            label: patch.endS > timeS ? `${names[patch.end]} in ${formatClock(patch.endS - timeS)}` : names[patch.end],
          });
        }
      }
      if (patch.closest && patch.closest.atS >= timeS) {
        const child = getBody(this.sim.bodies, patch.closest.childId);
        markers.push({
          kind: 'closest',
          local: propagateKepler(startState, body.mu, patch.closest.atS - startS).r,
          label: `Closest to ${child.name} ${formatDistance(patch.closest.distanceM - child.radiusM)}`,
        });
      }

      // 2026-12-01: a path never runs through the ground. Where the conic comes down to the surface, it ends there; a
      // vessel already below the surface (in the air near the ground, or crashing) shows no path at all.
      if (Math.hypot(startState.r.x, startState.r.y) < body.radiusM) return null;
      if (elements.periapsisRadiusM < body.radiusM) {
        const ground = surfaceCrossingNu(elements.semiLatusRectumM, elements.eccentricity, body.radiusM, elements.trueAnomalyRad);
        if (ground !== null && (!range || ground < range.toNu)) {
          range = { fromNu: elements.trueAnomalyRad, toNu: ground };
          if (!markers.some((marker) => marker.kind === 'impact')) {
            markers.push({ kind: 'impact', local: positionAtTrueAnomaly(elements, ground), label: 'Impact' });
          }
        }
      }

      const inRange = (nu: number): boolean => {
        if (!range) return true;
        let shifted = nu;
        if (closed) while (shifted < range.fromNu) shifted += TWO_PI;
        return shifted >= range.fromNu && shifted <= range.toNu;
      };
      return {
        shape: elements,
        centre,
        maxRadiusM: body.soiRadiusM,
        range,
        style,
        apoapsis:
          closed && elements.apoapsisRadiusM < body.soiRadiusM && inRange(Math.PI)
            ? { label: `Ap ${formatDistance(elements.apoapsisRadiusM - body.radiusM)}` }
            : null,
        periapsis: inRange(0) ? { label: `Pe ${formatDistance(elements.periapsisRadiusM - body.radiusM)}` } : null,
        markers,
      };
    };

    // Nothing is drawn after the path meets the ground: later patches of that leg, and the legs after it.
    const orbits: MapOrbit[] = [];
    const straight: MapStraightPath[] = [];
    this.orbitTimings = [];
    this.orbitPatches = [];
    this.orbitLegs = [];
    let crashed = false;
    for (const [legIndex, leg] of prediction.legs.entries()) {
      if (crashed) break;
      for (const [index, patch] of leg.entries()) {
        const style: MapOrbit['style'] = legIndex > 0 ? 'planned' : index === 0 ? 'current' : 'later';
        if (getBody(this.sim.bodies, patch.bodyId).mu === 0) {
          // Milestone N: between the stars a path is a straight line, from where it starts (or the vessel now) to where it enters
          // a star's sphere, or on and on with no end.
          straight.push(this.straightPath(patch, style, legIndex === 0 && index === 0 ? state : patch.state, leg[index + 1]?.bodyId ?? null, timeS));
          continue;
        }
        const orbit = toOrbit(patch, legIndex > 0 ? 'planned' : index === 0 ? 'current' : 'later', legIndex === 0 && index === 0);
        if (!orbit) {
          crashed = true;
          break;
        }
        orbits.push(orbit);
        this.orbitTimings[orbits.length - 1] = timings[timings.length - 1]!;
        this.orbitPatches[orbits.length - 1] = patchFrames[patchFrames.length - 1]!;
        this.orbitLegs[orbits.length - 1] = legIndex === prediction.legs.length - 1 && legIndex > 0 ? 'last' : legIndex;
        if (patch.end === 'impact' || orbit.markers.some((marker) => marker.kind === 'impact')) {
          crashed = true;
          break;
        }
      }
    }

    // One mark per node the path reaches: the selected one with its handles, the others plain and numbered.
    let mapNode: MapNode | null = null;
    const otherNodes: { position: Vec2; label: string }[] = [];
    const selected = this.selectedIndex;
    prediction.nodes.forEach((reached, at) => {
      const index = at + chain.skipped;
      const node = nodes[index];
      if (!node) return;
      // On the joined path: around where the leg that ends at this node is drawn (2026-12-19).
      const endingLeg = prediction.legs[at];
      const cut = endingLeg?.[endingLeg.length - 1];
      const centre = (cut && originOf.get(cut)) ?? bodyRootStateAt(this.sim.bodies, reached.bodyId, timeS).r;
      const position = { x: centre.x + reached.state.r.x, y: centre.y + reached.state.r.y };
      const label = `${nodes.length > 1 ? `Node ${index + 1} · ` : ''}Δv ${formatSpeed(nodeDeltaVSize(node))}`;
      if (index === selected) {
        const axes = maneuverAxes(reached.state);
        mapNode = { position, prograde: axes.prograde, radial: axes.radial, label };
      } else {
        otherNodes.push({ position, label });
      }
    });
    return { orbits, node: mapNode, otherNodes, straight };
  }

  /**
   * Milestone N: a patch between the stars as a straight line on the map (relative to the root: the Neighborhood's centre is
   * Halcyon's), with the time to the next star's sphere. A line with no end is drawn far past any screen (clipped when drawn).
   */
  private straightPath(patch: Patch, style: MapStraightPath['style'], from: StateVector, nextBodyId: string | null, timeS: number): MapStraightPath {
    const startS = from === patch.state ? patch.startS : timeS;
    const speed = Math.hypot(from.v.x, from.v.y);
    let to: Vec2;
    if (Number.isFinite(patch.endS)) {
      to = propagateKepler(from, 0, patch.endS - startS).r;
    } else {
      const reachM = 1e20;
      to = speed > 0 ? { x: from.r.x + (from.v.x / speed) * reachM, y: from.r.y + (from.v.y / speed) * reachM } : from.r;
    }
    let endLabel: string | null = null;
    if (patch.end === 'soiEntry' && nextBodyId) {
      const name = getBody(this.sim.bodies, nextBodyId).name;
      endLabel = patch.endS > timeS ? `Enter ${name}'s system in ${formatClock(patch.endS - timeS)}` : `Enter ${name}'s system`;
    }
    return { from: from.r, to, style, endLabel };
  }

  /**
   * The closest approach to the target vessel on the path the map shows: the
   * path after the selected node's burn when a node is selected and reached,
   * else the path as it is. Worked out again only when the prediction, the
   * target or the selected node changes. Null with no target vessel or
   * before the map has been drawn.
   */
  get targetApproach(): TargetApproach | null {
    const chain = this.chain;
    const vessel = activeVessel(this.world);
    const target = liveTarget(this.world);
    if (!chain || !vessel || target?.kind !== 'vessel') return null;
    const at = this.selectedIndex - chain.skipped;
    const legIndex = vessel.nodes.length > 0 || this.plannedNodes ? (chain.prediction.nodes[at] ? at + 1 : 0) : 0;
    const key = `${target.id}/${legIndex}`;
    // A closest approach that has passed (during rails warp the prediction is not redone) is searched again.
    const passed = this.approach.value?.kind === 'approach' && this.approach.value.atS <= this.world.timeS;
    if (this.approach.chain !== chain || this.approach.key !== key || passed) {
      const path = chain.prediction.legs[legIndex]?.[0] ?? null;
      this.approach = { key, chain, value: path ? targetApproach(this.world, this.sim, path) : null };
    }
    return this.approach.value;
  }

  /**
   * The closest approach to the target on the path as flown (no node's burn),
   * for the list of upcoming events: a node's path may never be flown. Null
   * without a target vessel or before the map has been drawn.
   */
  get flownApproach(): TargetApproach | null {
    const chain = this.chain;
    const target = liveTarget(this.world);
    if (!chain || target?.kind !== 'vessel') return null;
    const passed = this.flown.value?.kind === 'approach' && this.flown.value.atS <= this.world.timeS;
    if (this.flown.chain !== chain || this.flown.key !== target.id || passed) {
      const path = chain.prediction.legs[0]?.[0] ?? null;
      this.flown = { key: target.id, chain, value: path ? targetApproach(this.world, this.sim, path) : null };
    }
    return this.flown.value;
  }

  /**
   * The part of the flown vessel under a screen point in the flight view, as
   * it was last drawn (by its merged id), or null. A side part over a tank is
   * found before the tank: the smallest box under the point wins.
   */
  partAt(screenX: number, screenY: number): string | null {
    const frame = this.lastFrame;
    const flown = frame?.vessels.find((vessel) => vessel.id === this.world.activeVesselId);
    if (!frame || !flown) return null;
    const point = screenToWorld(frame.camera, { x: screenX, y: screenY });
    const dx = point.x - flown.r.x;
    const dy = point.y - flown.r.y;
    const c = Math.cos(flown.angleRad);
    const s = Math.sin(flown.angleRad);
    const along = dx * c + dy * s + flown.comM;
    const across = -dx * s + dy * c + flown.comAcrossM;
    // Surface-mounted parts (instruments, cells, antennas) are in front of their host, and small: they win where they are.
    const slackM = 6 / this.zoom;
    for (const part of flown.assembly.overlays ?? []) {
      if (Math.abs(along - part.centreM) <= part.heightM / 2 + slackM && Math.abs(across - part.acrossM) <= part.diameterM / 2 + slackM) return part.instanceId;
    }
    let best: { id: string; area: number } | null = null;
    for (const box of partBoxes(flown.assembly)) {
      if (along < box.alongMinM || along > box.alongMaxM || across < box.acrossMinM || across > box.acrossMaxM) continue;
      const area = (box.alongMaxM - box.alongMinM) * (box.acrossMaxM - box.acrossMinM);
      if (!best || area < best.area) best = { id: box.partId, area };
    }
    if (best) return best.id;
    // 2026-12-12: an open solar array, radiator, magnetic scoop or dish is found by its open shape too, not only by its base.
    const drawn = { x: -across, y: along };
    return extendedShapes(flown.assembly, flown.panels).find((shape) => insideShape(shape, drawn))?.partId ?? null;
  }

  /**
   * Another vessel under a screen point in the flight view (not debris, not the flown one), by id, or null: for the right-click
   * menu that switches to it.
   */
  otherVesselAt(screenX: number, screenY: number): string | null {
    const frame = this.lastFrame;
    if (!frame) return null;
    const point = screenToWorld(frame.camera, { x: screenX, y: screenY });
    for (const other of frame.vessels) {
      if (other.id === this.world.activeVesselId) continue;
      const state = this.world.vessels.find((vessel) => vessel.id === other.id);
      if (!state || state.isDebris) continue;
      const dx = point.x - other.r.x;
      const dy = point.y - other.r.y;
      const c = Math.cos(other.angleRad);
      const s = Math.sin(other.angleRad);
      const along = dx * c + dy * s + other.comM;
      const across = -dx * s + dy * c + other.comAcrossM;
      if (partBoxes(other.assembly).some((box) => along >= box.alongMinM && along <= box.alongMaxM && across >= box.acrossMinM && across <= box.acrossMaxM)) return other.id;
    }
    return null;
  }

  /** The chain as the map predicts it: the player's edit if one is waiting for the sim, else the sim's own nodes. */
  private chainNodes(vessel: VesselState): readonly (EditedNode & { remaining?: unknown; bodyId?: string; spheresAhead?: number })[] {
    if (!this.plannedNodes) return vessel.nodes;
    // An edit is found on the path by its time alone; a first node already burning is still left out.
    return this.plannedNodes.map((node, index) => (index === 0 ? { ...node, remaining: vessel.nodes[0]?.remaining ?? null } : node));
  }

  /**
   * The body the transfer planner aims at: the targeted body, or with none Lumen while orbiting its planet (Milestone 4's
   * helper, which this grew from). Null: nothing to plan for.
   */
  plannerTargetId(): string | null {
    const vessel = activeVessel(this.world);
    if (!vessel) return null;
    const target = liveTarget(this.world);
    if (target?.kind === 'body') return target.id;
    if (target?.kind === 'vessel') return null;
    return getBody(this.sim.bodies, vessel.bodyId).childIds.includes('lumen') ? 'lumen' : null;
  }

  /**
   * The transfer planner's answer (Milestone 12p) for the flown vessel and the planner's target, or why there is none; null with
   * no vessel in flight or nothing to aim at. Worked out again when the vessel, its body or the target changes, and otherwise at
   * most every quarter of a second of real time (a planet's window search is too slow for every frame).
   */
  /**
   * The planner's window aimed at its body against the real prediction (Milestone 12p step 3), for "Place node". Null when there is
   * no window. Takes up to a few tenths of a second, so only on a click.
   */
  aimTransfer(): (AimResult & { readonly plannedId: string }) | null {
    const vessel = activeVessel(this.world);
    const plan = this.transferPlan();
    if (!vessel || plan?.kind !== 'window') return null;
    const body = getBody(this.sim.bodies, vessel.bodyId);
    const { r, v } = vesselKinematics(vessel, this.world.timeS, this.sim);
    const periodS = elementsFromState({ r, v }, body.mu).periodS;
    const tuning = this.sim.catalog.tuning;
    const aim = refineTransfer(
      { r, v },
      vessel.bodyId,
      this.world.timeS,
      plan.plannedId,
      { timeS: plan.burnAtS, progradeMS: plan.progradeMS },
      this.sim.bodies,
      { clearanceM: groundClearanceM(vessel, this.sim), searchOrbits: tuning.encounterSearchOrbits, maxPatches: tuning.maxPredictedPatches },
      Number.isFinite(periodS) ? periodS / 16 : 60,
      2 * (plan.arriveAtS - plan.burnAtS),
    );
    return { ...aim, plannedId: plan.plannedId };
  }

  transferPlan(): TransferPlan | null {
    const vessel = activeVessel(this.world);
    const targetId = this.plannerTargetId();
    if (!vessel || vessel.motion.kind === 'landed' || targetId === null) return null;
    const key = `${vessel.id}/${vessel.bodyId}/${targetId}`;
    const nowMs = performance.now();
    if (this.plan.key === key && nowMs - this.plan.atMs < 250) return this.plan.value;
    const { r, v } = vesselKinematics(vessel, this.world.timeS, this.sim);
    const value = planTransfer({ r, v }, vessel.bodyId, targetId, this.world.timeS, this.sim.bodies, {
      maxEccentricity: this.sim.catalog.tuning.transferHelperMaxEccentricity,
    });
    this.plan = { key, atMs: nowMs, value };
    return value;
  }

  /** The chain of nodes as the player is editing it, which may be a step ahead of the sim. */
  get editedNodes(): readonly EditedNode[] {
    if (this.plannedNodes) return this.plannedNodes;
    const vessel = activeVessel(this.world);
    return vessel ? vessel.nodes.map((node) => ({ timeS: node.timeS, progradeMS: node.progradeMS, radialMS: node.radialMS })) : [];
  }

  /** Which node is selected, kept within the chain as nodes come and go. */
  get selectedIndex(): number {
    return Math.max(0, Math.min(this.selected, this.editedNodes.length - 1));
  }

  /** Selects the node `by` places later (or earlier) in the chain. */
  selectNode(by: number): void {
    this.selected = Math.max(0, Math.min(this.selectedIndex + by, this.editedNodes.length - 1));
  }

  /** The selected node as the player is editing it, or null with no node. */
  get editedNode(): EditedNode | null {
    return this.editedNodes[this.selectedIndex] ?? null;
  }

  /**
   * Places the first node at a point on the orbit being flown, given by its
   * true anomaly, keeping any Δv already set. With a later node selected
   * nothing moves: later nodes lie on the planned path and are moved in time
   * from the node panel.
   */
  placeNodeAt(nu: number): void {
    const atS = this.timeAtTrueAnomaly(nu);
    if (atS === null) return;
    const nodes = this.editedNodes;
    if (nodes.length > 0 && this.selectedIndex !== 0) return;
    this.setNode(0, { timeS: atS, progradeMS: nodes[0]?.progradeMS ?? 0, radialMS: nodes[0]?.radialMS ?? 0 });
  }

  /** Whether a click on the orbit being flown can place or move a node: only the first node lies on it. */
  get canPlaceOnOrbit(): boolean {
    return this.editedNodes.length === 0 || this.selectedIndex === 0;
  }

  /** For each orbit of the last map frame, when the vessel reaches a point of it (2026-12-01: warp to a later patch). */
  private orbitTimings: ((nu: number) => number | null)[] = [];
  /** For each orbit of the last map frame, the patch it draws: its body, where it is drawn, and its start (2026-12-18, for ghosts). */
  private orbitPatches: OrbitPatchFrame[] = [];
  /** Where the pointer rests on the plan's path or a node's orbit (a time on it), for ghosts there; null when on neither. */
  private ghostHover: { readonly timeS: number; readonly orbit: number | null } | null = null;
  /** The plan path's closest pass by its target, kept for the path it was worked out on. */
  private planClosest: { readonly path: ProgramPath; readonly targetId: string; readonly value: { timeS: number; distanceM: number } | null } | null = null;

  /**
   * The pointer rests on the plan's drawn path at `timeS` (orbit null), or on map orbit `orbit` at `timeS`, or on neither (null):
   * the map shows where everything else will be then (2026-12-18).
   */
  setGhostHover(hover: { timeS: number; orbit: number | null } | null): void {
    this.ghostHover = hover;
  }

  /** Whether ghosts are shown at all: while a plan is drawn up or nodes are planned. */
  ghostsWanted(): boolean {
    return this.draftPlan() !== null || this.editedNodes.length > 0;
  }

  /**
   * The ghosts for this frame (2026-12-18): at the pointer's time on the plan path or a node's orbit; otherwise, for a plan, at its
   * closest pass by the target, and for nodes at the closest pass the chain shows. The plan's closest pass also gives the approach
   * marks (the path's point and the target's ghost, joined).
   */
  private ghostFrame(
    planned: ProgramPath | null,
    anchored: readonly ThrustPathPoint[],
    bodies: readonly MapBody[],
    timeS: number,
  ): { ghosts: MapGhost[]; mark: { position: Vec2; label: string } | null; approach: MapFrame['approach'] } {
    const none = { ghosts: [], mark: null, approach: null };
    if (!this.ghostsWanted()) return none;
    const plan = this.draftPlan();
    const target: GhostTarget | null = plan?.targetId ? { kind: 'body', id: plan.targetId } : liveTarget(this.world);
    const colorOf = (bodyId: string): number => bodies.find((body) => body.id === bodyId)?.color ?? 0xffffff;
    const fromPath = (atS: number): { anchor: GhostAnchor; at: Vec2 | null } | null => {
      const leg = legAt(this.pathLegs, atS);
      return leg ? { anchor: { bodyId: leg.bodyId, origin: leg.origin }, at: pathPointAt(anchored, atS) } : null;
    };
    const fromOrbit = (orbit: number, atS: number): { anchor: GhostAnchor; at: Vec2 | null } | null => {
      const frame = this.orbitPatches[orbit];
      if (!frame) return null;
      let at: Vec2 | null = null;
      try {
        const local = propagateKepler(frame.state, frame.mu, atS - frame.startS).r;
        at = { x: frame.centre.x + local.x, y: frame.centre.y + local.y };
      } catch {
        at = null;
      }
      return { anchor: { bodyId: frame.bodyId, origin: frame.centre }, at };
    };
    let atS: number | null = null;
    let where: { anchor: GhostAnchor; at: Vec2 | null } | null = null;
    let approach: MapFrame['approach'] = null;
    const hover = this.ghostHover;
    if (hover && hover.timeS > timeS) {
      atS = hover.timeS;
      where = hover.orbit === null ? fromPath(atS) : fromOrbit(hover.orbit, atS);
    } else if (plan && planned) {
      if (target) {
        const key = `${target.kind}:${target.id}`;
        if (!this.planClosest || this.planClosest.path !== planned || this.planClosest.targetId !== key) {
          const value = closestOnPath(
            [...planned.burn, ...planned.after],
            (at) => targetRootAt(target, this.world, timeS, at, this.sim),
            (bodyId, at) => bodyRootStateAt(this.sim.bodies, bodyId, at).r,
          );
          this.planClosest = { path: planned, targetId: key, value };
        }
        const closest = this.planClosest.value;
        if (closest && closest.timeS > timeS) {
          atS = closest.timeS;
          where = fromPath(atS);
        }
      }
    } else {
      const closest = this.targetApproach;
      if (closest?.kind === 'approach' && closest.atS > timeS) {
        atS = closest.atS;
        where = { anchor: { bodyId: closest.bodyId, origin: this.drawnCentre(closest.bodyId, closest.atS, timeS) }, at: null };
      } else {
        const index = this.orbitPatches.findIndex((frame) => frame.closest && frame.closest.atS > timeS && (target?.kind !== 'body' || frame.closest.childId === target.id));
        const frame = this.orbitPatches[index];
        if (frame?.closest) {
          atS = frame.closest.atS;
          where = fromOrbit(index, atS);
        }
      }
    }
    if (atS === null || !where) return none;
    const ghosts = ghostsAt(this.world, this.sim, atS, where.anchor, colorOf, target);
    const inWords = `in ${formatClock(atS - timeS)}`;
    const labelled = ghosts.map((ghost) => (ghost.target ? { ...ghost, label: `${this.ghostName(ghost)} ${inWords}` } : ghost));
    if (!hover && plan && where.at) {
      const theirs = labelled.find((ghost) => ghost.target);
      const closest = this.planClosest?.value;
      if (theirs && closest) {
        approach = { vessel: where.at, target: theirs.position, label: `Closest to target ${formatDistance(closest.distanceM)} ${inWords}` };
      }
    }
    return { ghosts: approach ? ghosts : labelled, mark: hover && where.at ? { position: where.at, label: inWords } : null, approach };
  }

  private ghostName(ghost: MapGhost): string {
    if (ghost.kind === 'body') return getBody(this.sim.bodies, ghost.id).name;
    return this.world.vessels.find((vessel) => vessel.id === ghost.id)?.name ?? 'Target';
  }

  /**
   * Where body `bodyId` is drawn as the centre of the node path at `atS` (2026-12-19: a patch in a later sphere is drawn joined to the
   * one before it, around where its body will be then), or where the body is now when no drawn patch fits.
   */
  private drawnCentre(bodyId: string, atS: number, timeS: number): Vec2 {
    const frame = this.orbitPatches.find((patch) => patch.bodyId === bodyId && patch.startS <= atS && atS <= patch.endS);
    return frame?.centre ?? bodyRootStateAt(this.sim.bodies, bodyId, timeS).r;
  }

  /** When the flown vessel reaches the point at true anomaly `nu` of the map's orbit `orbit`; null if it will not. */
  timeOnMapOrbit(orbit: number, nu: number): number | null {
    return this.orbitTimings[orbit]?.(nu) ?? null;
  }

  /** For each orbit of the last map frame, its leg of the chain ('last': the path after the final node). */
  private orbitLegs: (number | 'last')[] = [];

  /** Whether a click on the map's orbit `orbit` can add a node there: the path after the chain's last node (2026-12-16). */
  canAddNodeOnMapOrbit(orbit: number): boolean {
    return this.orbitLegs[orbit] === 'last' && this.editedNodes.length > 0;
  }

  /**
   * Adds a node after the chain's last one where the planned path reaches the point `nu` of the map's orbit `orbit`, and
   * selects it (2026-12-16, the user: "chain multiple nodes"). Returns false if the path does not reach that point.
   */
  addNodeOnMapOrbit(orbit: number, nu: number): boolean {
    if (!this.canAddNodeOnMapOrbit(orbit)) return false;
    const atS = this.timeOnMapOrbit(orbit, nu);
    const nodes = this.editedNodes;
    const last = nodes[nodes.length - 1];
    if (atS === null || !last || atS <= last.timeS) return false;
    this.setNode(nodes.length, { timeS: atS, progradeMS: 0, radialMS: 0 });
    if (this.editedNodes.length !== nodes.length + 1) return false;
    this.selected = nodes.length;
    return true;
  }

  /** When the flown vessel next reaches a point of its orbit, given by its true anomaly; null if it will not. */
  timeAtTrueAnomaly(nu: number): number | null {
    const vessel = activeVessel(this.world);
    if (!vessel || vessel.motion.kind === 'landed') return null;
    const body = getBody(this.sim.bodies, vessel.bodyId);
    const { r, v } = vesselKinematics(vessel, this.world.timeS, this.sim);
    const el = elementsFromState({ r, v }, body.mu);
    const time = (at: number): number => timeSincePeriapsis(el.semiLatusRectumM, el.eccentricity, body.mu, wrapPi(at));
    let waitS = time(nu) - time(el.trueAnomalyRad);
    if (waitS <= 0 && Number.isFinite(el.periodS)) waitS += el.periodS;
    return waitS > 0 ? this.world.timeS + waitS : null;
  }

  /** The selected node's Δv size (m/s), 0 with none (2026-12-18: its handles change it faster the bigger it is). */
  editedNodeDeltaV(): number {
    const current = this.editedNode;
    return current ? Math.hypot(current.progradeMS, current.radialMS) : 0;
  }

  /** Changes the selected node's Δv by the given amounts. */
  adjustNode(progradeMS: number, radialMS: number): void {
    const current = this.editedNode;
    if (!current) return;
    this.setNode(this.selectedIndex, { ...current, progradeMS: current.progradeMS + progradeMS, radialMS: current.radialMS + radialMS });
  }

  /** Sets the selected node to `node` (the node panel's buttons); with no node yet, places the first. */
  editNode(node: EditedNode): void {
    if (!activeVessel(this.world)) return;
    this.setNode(this.editedNodes.length === 0 ? 0 : this.selectedIndex, node);
  }

  /**
   * Adds a node after the selected one and selects it. It starts with no Δv,
   * at the low point of the first patch around another body on the path the
   * selected node leaves (where a capture burn belongs); failing that half an
   * orbit later, or ten minutes later on an open path. Returns false when
   * the path does not reach the selected node, so nothing can follow it.
   */
  addNodeAfter(): boolean {
    const chain = this.chain;
    const nodes = this.editedNodes;
    const index = this.selectedIndex;
    const node = nodes[index];
    const at = chain ? index - chain.skipped : -1;
    const reached = chain?.prediction.nodes[at];
    const leg = chain?.prediction.legs[at + 1];
    if (!node || !reached || !leg || index !== nodes.length - 1) return false;
    let timeS = node.timeS + 600;
    const elsewhere = leg.find((patch) => patch.bodyId !== reached.bodyId);
    if (elsewhere) {
      const lowS = timeToPeriapsis(elementsFromState(elsewhere.state, getBody(this.sim.bodies, elsewhere.bodyId).mu));
      const lastS = Number.isFinite(elsewhere.endS) ? elsewhere.endS : Infinity;
      timeS = lowS !== null && lowS > 0 && elsewhere.startS + lowS < lastS ? elsewhere.startS + lowS : Number.isFinite(lastS) ? (elsewhere.startS + lastS) / 2 : elsewhere.startS + 600;
    } else if (leg[0]) {
      const periodS = elementsFromState(leg[0].state, getBody(this.sim.bodies, leg[0].bodyId).mu).periodS;
      if (Number.isFinite(periodS)) timeS = node.timeS + periodS / 2;
      if (timeS >= leg[0].endS) timeS = (node.timeS + leg[0].endS) / 2;
    }
    this.setNode(index + 1, { timeS, progradeMS: 0, radialMS: 0 });
    this.selected = index + 1;
    return true;
  }

  /**
   * Copy node (Milestone UX): the same burn again, one orbit of the path the selected node leaves later. Only for the last node
   * of the chain, and only when that path is a closed orbit around one body (a hyperbola has no "one orbit later").
   */
  copyNodeAfter(): boolean {
    const chain = this.chain;
    const nodes = this.editedNodes;
    const index = this.selectedIndex;
    const node = nodes[index];
    const at = chain ? index - chain.skipped : -1;
    const leg = chain?.prediction.legs[at + 1];
    if (!node || !leg || !leg[0] || index !== nodes.length - 1) return false;
    const periodS = elementsFromState(leg[0].state, getBody(this.sim.bodies, leg[0].bodyId).mu).periodS;
    if (!Number.isFinite(periodS) || node.timeS + periodS >= leg[0].endS) return false;
    this.setNode(index + 1, { timeS: node.timeS + periodS, progradeMS: node.progradeMS, radialMS: node.radialMS });
    this.selected = index + 1;
    return true;
  }

  /**
   * The map's last prediction for the selected node: the path up to it, the
   * path after its burn, the state at it and the body it is around. `first`
   * says whether it is the node that can be burned now. Null before the map
   * has been drawn.
   */
  get nodePrediction(): (NodePrediction & { readonly bodyId: string | null; readonly first: boolean }) | null {
    const chain = this.chain;
    if (!chain) return null;
    const at = this.selectedIndex - chain.skipped;
    const reached = chain.prediction.nodes[at];
    // A first node being burned is left out of the chain: it is still the one that counts, with no path of its own to show.
    if (at < 0) return { before: chain.prediction.legs[0] ?? [], after: [], atNode: null, bodyId: null, first: true };
    if (!reached) return { before: chain.prediction.legs[0] ?? [], after: [], atNode: null, bodyId: null, first: false };
    return {
      before: chain.prediction.legs[at] ?? [],
      after: chain.prediction.legs[at + 1] ?? [],
      atNode: reached.state,
      bodyId: reached.bodyId,
      first: this.selectedIndex === 0 && reached.spheresFromStart === 0,
    };
  }

  /** Removes the selected node; the others stay. */
  removeNode(): void {
    const nodes = this.editedNodes;
    if (nodes.length === 0) return;
    const index = this.selectedIndex;
    this.plannedNodes = nodes.filter((_, at) => at !== index);
    this.selected = Math.max(0, index - 1);
    this.queue({ type: 'removeNode', index });
  }

  /** Sets node `index` (one past the end adds it), unless its time is out of order with its neighbors, which the sim would refuse. */
  private setNode(index: number, node: EditedNode): void {
    const nodes = this.editedNodes;
    const before = nodes[index - 1];
    const after = nodes[index + 1];
    if (node.timeS <= this.world.timeS || (before && node.timeS <= before.timeS) || (after && node.timeS >= after.timeS)) return;
    this.plannedNodes = [...nodes.slice(0, index), node, ...nodes.slice(index + 1)];
    this.queue({ type: 'setNode', index, ...node });
  }

  /**
   * The body the active vessel's predicted path meets (with its planned burn,
   * if any), as last worked out for the map; null if none, or if the map has
   * not been opened since.
   */
  plannedEncounter(): string | null {
    const legs = this.chain?.prediction.legs;
    if (!legs) return null;
    for (const patches of [...legs].reverse()) {
      const at = patches.findIndex((patch) => patch.end === 'soiEntry');
      if (at >= 0 && patches[at + 1]) return patches[at + 1]!.bodyId;
    }
    return null;
  }

  /** What the HUD should show right now. */
  hudState(): HudState {
    const vessel = activeVessel(this.world);
    const root = getBody(this.sim.bodies, this.sim.bodies.homeId);
    const readouts = vessel ? flightReadouts(vessel, this.world.timeS, this.sim, this.world.rules.heatMultiplier) : null;
    const burning = vessel !== null && vessel !== undefined && this.world.warpIndex >= this.sim.catalog.tuning.physicsWarpLevels.length && burnWarpOnly(vessel, this.sim);
    return {
      readouts,
      planning: vessel && readouts ? planningReadouts(vessel, this.world.timeS, readouts, this.sim) : null,
      gForceMS2: readouts ? this.accelerometer.readingMS2 : null,
      target: targetReadouts(this.world, this.sim),
      interstellar: vessel ? interstellarReadouts(vessel, this.world.timeS, this.sim) : null,
      relativity: vessel ? relativityReadouts(vessel, this.world.timeS, this.sim) : null,
      shipClockLocked: !allowed(this.world.career, this.sim.catalog).relativisticNavigation,
      gameTimeS: this.world.timeS,
      dayLengthS: TWO_PI / Math.abs(root.rotationRateRadS),
      sasModes: allowed(this.world.career, this.sim.catalog).sasModes,
      sasUnlocks: sasModeUnlocks(this.sim.catalog),
      atmosphere: vessel
        ? atmosphereBarInput(getBody(this.sim.bodies, vessel.bodyId), this.sim.catalog.bodies[vessel.bodyId]!.appearance)
        : null,
      warp: {
        // Milestone N: the deep levels show only while they are offered (the flown vessel between the stars).
        levels: warpLevels(this.sim.catalog.tuning).slice(0, topOfferedWarpIndex(this.world, this.sim) + 1),
        physicsCount: this.sim.catalog.tuning.physicsWarpLevels.length,
        index: this.world.warpIndex,
        target: this.world.warpTarget ? { kind: this.world.warpTarget.kind, inS: this.world.warpTarget.timeS - this.world.timeS } : null,
        // "BURN WARP" at a rails level (Milestone F): only worked out when warping that fast.
        burnWarpOnly: burning,
        // What burn warp really delivers (2026-12-04): a hard burn's short steps hold it below the level asked for.
        deliveredFactor: burning && vessel ? this.burnWarpDelivered(vessel) : null,
        programText: vessel?.burnProgram ? programWarpText(vessel, this.world.timeS, this.sim) : null,
      },
    };
  }

  /** The warp burn warp delivers this tick (×), or null when it keeps up with the level (within 10%, as the warp meter reads it). */
  private burnWarpDelivered(vessel: VesselState): number | null {
    const tuning = this.sim.catalog.tuning;
    const asked = Math.min(warpFactor(this.world, tuning), burnWarpMaxFactor(vessel, this.sim));
    // Milestone R: above 1% of c the level is a rate of the crew's time, so the delivered rate is read in ship time too.
    const gamma = crewGamma(this.world, this.sim) ?? 1;
    const delivered = burnSpanS(vessel, this.world.timeS, asked * FIXED_DT_S * gamma, this.sim, this.world.rules.infinitePropellant === true) / FIXED_DT_S / gamma;
    return delivered < asked * 0.9 ? delivered : null;
  }

  private cameraFor(focus: Vec2, body: Body, screenWidth: number, screenHeight: number, flownAngleRad: number | null): Camera {
    const tuning = this.sim.catalog.tuning.camera;
    // Auto keeps its alignment up to date in every mode, so switching back does not jump.
    const band = alignmentBand(body.atmosphere?.topAltitudeM, tuning.alignToVerticalBelowM, tuning.alignBlendOutByM);
    const autoRad = this.alignment.update(Math.atan2(focus.y, focus.x), Math.hypot(focus.x, focus.y) - body.radiusM, band.fullBelowM, band.noneAboveM);
    // The world direction π/2 + rotationRad is up the screen: Chase puts the nose there, Free keeps world +y there.
    const turnedRad = this.cameraMode === 'chase' && flownAngleRad !== null ? flownAngleRad - Math.PI / 2 : this.cameraMode === 'free' ? 0 : autoRad;
    // Milestone LF: zoomed far out, the view turns north up, so it meets the map (which never turns) without a jump.
    const aimRad = this.separateMap ? turnedRad : towardNorth(turnedRad, northUpBlend(this.zoom));
    // 2026-12-12: the turn follows its aim with a little inertia (easing in and out, no snap). Chase follows the nose more
    // tightly so steering never feels slow. In rails warp the ground and the orbit can turn faster than any easing can follow,
    // and in physics warp a spinning nose can, so there it is exact.
    const tuningAll = this.sim.catalog.tuning;
    const exact = isRailsWarp(this.world, tuningAll) || (this.cameraMode === 'chase' && warpFactor(this.world, tuningAll) > 1);
    const easedRad = exact ? (this.turn.reset(), aimRad) : this.turn.update(aimRad, this.frameDtS, this.cameraMode === 'chase' ? CHASE_TURN_STIFFNESS : TURN_STIFFNESS);
    // Right at the hand-over to the map the view is exactly north up, even if a fast scroll got there before the easing did.
    const rotationRad = this.separateMap ? easedRad : towardNorth(easedRad, smooth01(Math.log((MIN_ZOOM * 3) / this.zoom) / Math.log(3)));
    return { focus, zoom: this.zoom, rotationRad, screenWidth, screenHeight };
  }

  /** The focus eased across a docking jump: it starts where the camera was and slides to the merged vessel's centre over 0.9 s. */
  private dockEased(focus: Vec2): Vec2 {
    if (!this.dockEase) return focus;
    const t = (performance.now() - this.dockEase.atMs) / 900;
    if (t >= 1) {
      this.dockEase = null;
      return focus;
    }
    const remaining = 1 - t * t * (3 - 2 * t);
    return { x: focus.x + this.dockEase.offset.x * remaining, y: focus.y + this.dockEase.offset.y * remaining };
  }

  /** The focus moved by the camera shake, if one is running: a few pixels, dying away over half a second. */
  private shaken(focus: Vec2): Vec2 {
    if (!this.shakeFrom) return focus;
    const ageS = (performance.now() - this.shakeFrom.atMs) / 1000;
    if (ageS > 0.6) {
      this.shakeFrom = null;
      return focus;
    }
    const metres = (this.shakeFrom.px * (1 - ageS / 0.6) ** 2) / this.zoom;
    return { x: focus.x + metres * Math.sin(ageS * 71), y: focus.y + metres * Math.cos(ageS * 53) };
  }
}

/** 2026-12-12: how quickly the eased camera turn catches up (per second): it settles in about a second, or a third of one in Chase. */
const TURN_STIFFNESS = 5;
const CHASE_TURN_STIFFNESS = 14;

const smooth01 = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** A view turn blended toward north up by `t` (0 none, 1 fully, smoothstepped), along the short way so nothing flips past half a turn. */
function towardNorth(turnRad: number, t: number): number {
  const w = smooth01(t);
  return w === 0 ? turnRad : Math.atan2((1 - w) * Math.sin(turnRad), (1 - w) * Math.cos(turnRad) + w);
}

/** The warp bar's words for a running burn program (2026-12-05): what it does and how long until it stops the warp. */
function programWarpText(vessel: VesselState, timeS: number, sim: SimContext): string {
  const readout = programReadout(vessel, timeS, sim);
  const name = programName(vessel.burnProgram!);
  if (!readout) return name;
  if (readout.waitS > 0) return `${name} · starts in ${formatClock(readout.waitS)}`;
  return readout.burnTimeS === null ? name : `${name} · about ${formatClock(readout.burnTimeS)} left`;
}
