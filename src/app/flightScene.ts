import { VerticalAlignment, DEFAULT_ZOOM, zoomByWheel, type Camera } from '../render/camera';
import type { FlightFrame, FlightView, FrameVessel } from '../render/flightView/flightView';
import { legsOutFraction } from '../render/flightView/legs';
import type { MapBody, MapFrame, MapMarker, MapNode, MapOrbit, MapVessel } from '../render/mapView/mapView';
import { hexToNumber } from '../render/palette';
import { elementsFromState } from '../sim/orbit/elements';
import { propagateKepler, type StateVector } from '../sim/orbit/kepler';
import { timeSincePeriapsis } from '../sim/orbit/anomaly';
import { maneuverAxes, nodeDeltaVSize } from '../sim/orbit/maneuver';
import { predictWithNode, type NodePrediction, type Patch } from '../sim/orbit/patches';
import { groundClearanceM } from '../sim/world/rails';
import { formatDistance, formatSpeed } from '../ui/format';
import { airAt } from '../sim/bodies/atmosphere';
import { bodyRotationAt, surfaceStateAt } from '../sim/bodies/rotation';
import { bodyRootStateAt, getBody, type Body } from '../sim/bodies/system';
import { FIXED_DT_S } from '../sim/constants';
import { TWO_PI, angleDelta, wrapPi } from '../sim/math/angles';
import { vlerp, type Vec2 } from '../sim/math/vec2';
import { assemble } from '../sim/vessel/assemble';
import { massProps } from '../sim/vessel/massProps';
import { fullParachuteAreaM2, parachuteOpenFraction } from '../sim/flight/parachute';
import { engineStatus, referenceVelocity } from '../sim/world/advanceVessel';
import { applyCommand, type Command } from '../sim/world/commands';
import { vesselsInRange } from '../sim/world/fleet';
import type { SimContext } from '../sim/world/context';
import type { SimEvent } from '../sim/world/events';
import { vesselKinematics } from '../sim/world/kinematics';
import { flightReadouts } from '../sim/world/readouts';
import { activeVessel, findVessel, firstNode, type VesselState, type WorldState } from '../sim/world/state';
import { tickWorld, warpLevels } from '../sim/world/warp';
import type { FlightStats } from '../ui/flightSummary';
import type { HudState } from '../ui/hud/flightHud';
import type { Action } from './bindings';
import { flightCommands, warpCommands } from './flightControls';
import { allowed, sasModeUnlocks } from '../sim/career/tech';
import type { AtmosphereBarInput } from '../ui/hud/atmosphereBar';
import { planningReadouts } from '../sim/world/flightPlanning';
import { transferWindow, type TransferWindow } from '../sim/orbit/transfer';
import { logFor, logForWorld, logTick, type FlightLog } from './flightLog';
import { liveTarget, nextTargetInRange, targetReadouts } from '../sim/world/target';
import type { BodyAppearance } from '../sim/data/bodySchema';

/** A step's events, with the vessel that was being flown when they happened. */
export type EventListener = (events: readonly SimEvent[], activeVesselId: string | null) => void;

/** Where the camera looks once the vessel it was following is gone. */
interface Wreck {
  readonly bodyId: string;
  readonly longitudeRad: number;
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

export class FlightScene {
  private world: WorldState;
  /** The world one step ago, for interpolating between steps. */
  private previous: WorldState;
  /** What "revert to launch" restores. */
  private revertPoint: WorldState;
  private liftedOff = false;
  private wreck: Wreck | null = null;
  private queued: Command[] = [];
  private zoom = DEFAULT_ZOOM;
  private readonly alignment = new VerticalAlignment();
  private bodyId: string;
  private highestAltitudeM = 0;
  private topSpeedMS = 0;
  private prediction: NodePrediction | null = null;
  /** The node as last edited on the map, until the sim has caught up with it. */
  private plannedNode: { timeS: number; progradeMS: number; radialMS: number } | null = null;
  private patchesKey = '';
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
    this.bodyId = activeVessel(world)?.bodyId ?? sim.bodies.rootId;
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
    this.revertPoint = world;
    this.liftedOff = false;
    this.wreck = null;
    this.queued = [];
    this.bodyId = activeVessel(world)?.bodyId ?? this.sim.bodies.rootId;
    this.alignment.reset();
    this.highestAltitudeM = 0;
    this.topSpeedMS = 0;
    this.lastFlightTimeS = null;
    this.log = logFor(world);
    this.plannedNode = null;
    this.prediction = null;
    this.patchesKey = '';
    this.view.clearEffects();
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

  /** Puts the world back to how it was at lift-off (or at the start, if it has not lifted off). */
  revertToLaunch(): void {
    const world = this.revertPoint;
    this.load(world);
    this.revertPoint = world;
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
  }

  /** Adds a command to be applied on the next step. */
  queue(command: Command): void {
    this.queued.push(command);
  }

  zoomBy(wheelDeltaY: number): void {
    this.zoom = zoomByWheel(this.zoom, wheelDeltaY);
  }

  /** Advances the world by one fixed step, with the keys held and pressed during it. */
  step(held: ReadonlySet<Action>, pressed: readonly Action[]): void {
    const flown0 = activeVessel(this.world);
    const controls = flown0
      ? {
          ...flown0,
          warpIndex: this.world.warpIndex,
          hasNode: firstNode(flown0) !== null,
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
      const readouts = flightReadouts(flown, this.world.timeS, this.sim);
      this.highestAltitudeM = Math.max(this.highestAltitudeM, readouts.altitudeM);
      this.topSpeedMS = Math.max(this.topSpeedMS, readouts.surfaceSpeedMS);
      this.lastFlightTimeS = readouts.missionTimeS;
    }

    this.log = logForWorld(this.log, this.world);
    logTick(this.log, before, this.world, result.events, this.sim);

    // Once the sim has the node the player set (or has finished or dropped it), stop overriding it.
    if (this.plannedNode && commands.length === 0) this.plannedNode = null;

    for (const event of result.events) {
      if (event.type === 'destroyed') {
        const lost = findVessel(before, event.vesselId);
        const sizeM = lost ? assemble(lost.blueprint, this.sim.catalog).heightM : 4;
        this.view.explode(event.longitudeRad, event.timeS, Math.max(2, sizeM * 0.35));
      }
      if (event.vesselId !== before.activeVesselId) continue;
      if (event.type === 'liftoff' && !this.liftedOff) {
        // The moment just before lift-off is what "revert to launch" returns to.
        this.liftedOff = true;
        this.revertPoint = before;
      }
      if (event.type === 'destroyed') {
        this.wreck = { bodyId: event.bodyId, longitudeRad: event.longitudeRad };
      }
    }
    if (result.events.length > 0) this.onEvents(result.events, before.activeVesselId);
  }

  /** Draws the world as it is `alpha` of the way from the previous step to the current one. */
  frame(alpha: number, screenWidth: number, screenHeight: number): void {
    const timeS = this.previous.timeS + alpha * (this.world.timeS - this.previous.timeS);
    const active = activeVessel(this.world);
    if (active) this.bodyId = active.bodyId;
    const body = getBody(this.sim.bodies, this.wreck && !active ? this.wreck.bodyId : this.bodyId);

    const vessels: FrameVessel[] = [];
    let focus: Vec2 | null = null;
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
      const assembly = assemble(vessel.blueprint, this.sim.catalog);
      const open = parachuteOpenFraction(vessel.parachute, timeS, this.sim.catalog.tuning.parachuteOpeningTimeS);
      const air = referenceVelocity(body, now.r, now.v, 'surface');
      const props = massProps(assembly, vessel.propellant);
      vessels.push({
        id: vessel.id,
        blueprint: vessel.blueprint,
        r,
        angleRad: before.angleRad + alpha * angleDelta(before.angleRad, now.angleRad),
        comM: props.comM,
        comAcrossM: props.comAcrossM,
        label: vessel.id !== this.world.activeVesselId && !vessel.isDebris ? vessel.name : null,
        engines: engineStatus(vessel, assembly).burningEngines.map(({ engine, output }) => ({ id: engine.part.instanceId, output })),
        legsOut: legsOutFraction(vessel.legs, timeS, this.sim.catalog.tuning.legs.deployTimeS),
        pressureFraction: body.atmosphere
          ? airAt(body, Math.hypot(r.x, r.y) - body.radiusM).pressurePa / body.atmosphere.seaLevelPressurePa
          : 0,
        // Once it is standing on the ground the canopy has collapsed, so it is not drawn.
        parachute:
          open > 0 && vessel.motion.kind !== 'landed'
            ? {
                open,
                dragAreaM2: fullParachuteAreaM2(assembly),
                // It streams out behind the motion through the air; at rest it hangs straight up.
                trailRad: Math.hypot(air.x, air.y) > 1 ? Math.atan2(-air.y, -air.x) : Math.atan2(now.r.y, now.r.x),
              }
            : null,
      });
      if (vessel.id === this.world.activeVesselId) focus = r;
    }

    if (!focus) {
      focus = this.wreck
        ? surfaceStateAt(body, this.wreck.longitudeRad, timeS, 4).r
        : surfaceStateAt(body, body.launchSite?.longitudeRad ?? Math.PI / 2, timeS, 4).r;
    }

    const camera = this.cameraFor(focus, body, screenWidth, screenHeight);
    const frame: FlightFrame = {
      camera,
      body,
      bodyRotationRad: bodyRotationAt(body, timeS),
      timeS,
      vessels,
    };
    this.view.update(frame);
  }

  /** Everything the map should show right now. */
  mapFrame(screenWidth: number, screenHeight: number): MapFrame {
    const timeS = this.world.timeS;
    const target = liveTarget(this.world);
    const bodies: MapBody[] = this.sim.bodies.list.map((body) => {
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
        soiRadiusM: body.soiRadiusM,
        orbit: body.orbit ? elementsFromState(body.orbit.epochState, body.orbit.parentMu) : null,
        orbitCentre: parentPosition,
        target: target?.kind === 'body' && target.id === body.id,
      };
    });

    const vessels: MapVessel[] = [];
    const orbits: MapOrbit[] = [];
    let node: MapNode | null = null;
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
      if (!active || vessel.motion.kind === 'landed') continue;
      const predicted = this.predictedOrbits(vessel, { r, v }, timeS);
      // The next transfer window to Lumen, marked on the orbit being flown.
      const transfer = this.lumenTransfer();
      const [first, ...rest] = predicted.orbits;
      if (first && transfer?.kind === 'window') {
        const at = propagateKepler({ r, v }, body.mu, transfer.burnAtS - timeS).r;
        orbits.push({ ...first, markers: [...first.markers, { kind: 'transfer', local: at, label: `Lumen window ${formatSpeed(transfer.progradeMS)}` }] }, ...rest);
      } else {
        orbits.push(...predicted.orbits);
      }
      node = predicted.node;
    }
    return { screenWidth, screenHeight, bodies, vessels, orbits, node };
  }

  /**
   * The active vessel's predicted path as map orbits, one per patch: the
   * path as it is, and the path planned after the maneuver node. The
   * prediction is the expensive part, so it is redone a few times a second
   * rather than every frame (and at once when the vessel's motion or node changes).
   */
  private predictedOrbits(vessel: VesselState, state: StateVector, timeS: number): { orbits: MapOrbit[]; node: MapNode | null } {
    const tuning = this.sim.catalog.tuning;
    const node = this.plannedNode ?? firstNode(vessel);
    const key = `${vessel.id}/${vessel.bodyId}/${vessel.motion.kind}/${node?.timeS}/${node?.progradeMS}/${node?.radialMS}`;
    const age = performance.now() - this.patchesAtMs;
    const onRails = vessel.motion.kind === 'rails';
    if (key !== this.patchesKey || (!onRails && age > 250) || (onRails && this.patchesFor !== vessel.motion)) {
      // Once the burn has started the node no longer describes the path ahead.
      this.prediction = predictWithNode(state, vessel.bodyId, timeS, node && !firstNode(vessel)?.remaining ? node : null, this.sim.bodies, {
        clearanceM: groundClearanceM(vessel, this.sim),
        searchOrbits: tuning.encounterSearchOrbits,
        maxPatches: tuning.maxPredictedPatches,
      });
      this.patchesKey = key;
      this.patchesAtMs = performance.now();
      this.patchesFor = vessel.motion;
    }
    const prediction = this.prediction;
    if (!prediction) return { orbits: [], node: null };

    const toOrbit = (patch: Patch, style: MapOrbit['style'], fromNow: boolean): MapOrbit => {
      const body = getBody(this.sim.bodies, patch.bodyId);
      const centre = bodyRootStateAt(this.sim.bodies, body.id, timeS).r;
      // The patch being flown is drawn from where the vessel is now, so it never trails behind it.
      const startState = fromNow ? state : patch.state;
      const startS = fromNow ? timeS : patch.startS;
      const elements = elementsFromState(startState, body.mu);
      const closed = Number.isFinite(elements.apoapsisRadiusM);
      const markers: MapMarker[] = [];

      let range: MapOrbit['range'] = null;
      if (Number.isFinite(patch.endS)) {
        const endState = propagateKepler(startState, body.mu, patch.endS - startS);
        let toNu = elementsFromState(endState, body.mu).trueAnomalyRad;
        // True anomaly only grows along the path; step it forward past the start.
        while (toNu <= elements.trueAnomalyRad) toNu += TWO_PI;
        range = { fromNu: elements.trueAnomalyRad, toNu };
        const names = { soiExit: `Leave ${body.name}`, soiEntry: 'Encounter', atmosphereEntry: 'Atmosphere', impact: 'Impact' };
        if (patch.end !== 'none' && patch.end !== 'maneuver') {
          markers.push({
            kind: patch.end === 'atmosphereEntry' ? 'atmosphere' : patch.end === 'impact' ? 'impact' : 'soi',
            local: endState.r,
            label: names[patch.end],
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

      const inRange = (nu: number): boolean => {
        if (!range) return true;
        let shifted = nu;
        while (shifted < range.fromNu) shifted += TWO_PI;
        return shifted <= range.toNu;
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

    const orbits = [
      ...prediction.before.map((patch, index) => toOrbit(patch, index === 0 ? 'current' : 'later', index === 0)),
      ...prediction.after.map((patch) => toOrbit(patch, 'planned', false)),
    ];

    let mapNode: MapNode | null = null;
    if (node && prediction.atNode) {
      const centre = bodyRootStateAt(this.sim.bodies, vessel.bodyId, timeS).r;
      const axes = maneuverAxes(prediction.atNode);
      mapNode = {
        position: { x: centre.x + prediction.atNode.r.x, y: centre.y + prediction.atNode.r.y },
        prograde: axes.prograde,
        radial: axes.radial,
        label: `Δv ${formatSpeed(nodeDeltaVSize(node))}`,
      };
    }
    return { orbits, node: mapNode };
  }

  /**
   * The next transfer window from the flown vessel's orbit to Lumen (the
   * Lumen helper), or why there is none; null with no vessel in flight.
   */
  lumenTransfer(): TransferWindow | null {
    const vessel = activeVessel(this.world);
    if (!vessel || vessel.motion.kind === 'landed') return null;
    const { r, v } = vesselKinematics(vessel, this.world.timeS, this.sim);
    return transferWindow({ r, v }, vessel.bodyId, 'lumen', this.world.timeS, this.sim.bodies, this.sim.catalog.tuning.transferHelperMaxEccentricity);
  }

  /** The node as the player is editing it, which may be a step ahead of the sim. */
  get editedNode(): { timeS: number; progradeMS: number; radialMS: number } | null {
    const vessel = activeVessel(this.world);
    const node = vessel ? firstNode(vessel) : null;
    return this.plannedNode ?? (node ? { timeS: node.timeS, progradeMS: node.progradeMS, radialMS: node.radialMS } : null);
  }

  /** Places the node at a point on the orbit being flown, given by its true anomaly, keeping any Δv already set. */
  placeNodeAt(nu: number): void {
    const atS = this.timeAtTrueAnomaly(nu);
    if (atS === null) return;
    const current = this.editedNode;
    this.setNode({ timeS: atS, progradeMS: current?.progradeMS ?? 0, radialMS: current?.radialMS ?? 0 });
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

  /** Changes the node's Δv by the given amounts. */
  adjustNode(progradeMS: number, radialMS: number): void {
    const current = this.editedNode;
    if (!current) return;
    this.setNode({ ...current, progradeMS: current.progradeMS + progradeMS, radialMS: current.radialMS + radialMS });
  }

  /** Sets the node being edited to `node` (the node panel's buttons). */
  editNode(node: { timeS: number; progradeMS: number; radialMS: number }): void {
    if (!activeVessel(this.world)) return;
    this.setNode(node);
  }

  /** The map's last prediction for the flown vessel and its node, or null before the map has been drawn. */
  get nodePrediction(): NodePrediction | null {
    return this.prediction;
  }

  removeNode(): void {
    this.plannedNode = null;
    this.queue({ type: 'removeNode' });
  }

  private setNode(node: { timeS: number; progradeMS: number; radialMS: number }): void {
    this.plannedNode = node;
    this.queue({ type: 'setNode', ...node });
  }

  /**
   * The body the active vessel's predicted path meets (with its planned burn,
   * if any), as last worked out for the map; null if none, or if the map has
   * not been opened since.
   */
  plannedEncounter(): string | null {
    const prediction = this.prediction;
    if (!prediction) return null;
    for (const patches of [prediction.after, prediction.before]) {
      const at = patches.findIndex((patch) => patch.end === 'soiEntry');
      if (at >= 0 && patches[at + 1]) return patches[at + 1]!.bodyId;
    }
    return null;
  }

  /** What the HUD should show right now. */
  hudState(): HudState {
    const vessel = activeVessel(this.world);
    const root = getBody(this.sim.bodies, this.sim.bodies.rootId);
    const readouts = vessel ? flightReadouts(vessel, this.world.timeS, this.sim) : null;
    return {
      readouts,
      planning: vessel && readouts ? planningReadouts(vessel, this.world.timeS, readouts, this.sim) : null,
      target: targetReadouts(this.world, this.sim),
      gameTimeS: this.world.timeS,
      dayLengthS: TWO_PI / Math.abs(root.rotationRateRadS),
      sasModes: allowed(this.world.career, this.sim.catalog).sasModes,
      sasUnlocks: sasModeUnlocks(this.sim.catalog),
      atmosphere: vessel
        ? atmosphereBarInput(getBody(this.sim.bodies, vessel.bodyId), this.sim.catalog.bodies[vessel.bodyId]!.appearance)
        : null,
      warp: {
        levels: warpLevels(this.sim.catalog.tuning),
        physicsCount: this.sim.catalog.tuning.physicsWarpLevels.length,
        index: this.world.warpIndex,
        target: this.world.warpTarget ? { kind: this.world.warpTarget.kind, inS: this.world.warpTarget.timeS - this.world.timeS } : null,
      },
    };
  }

  private cameraFor(focus: Vec2, body: Body, screenWidth: number, screenHeight: number): Camera {
    const tuning = this.sim.catalog.tuning.camera;
    const rotationRad = this.alignment.update(
      Math.atan2(focus.y, focus.x),
      Math.hypot(focus.x, focus.y) - body.radiusM,
      tuning.alignToVerticalBelowM,
      tuning.alignBlendOutByM,
    );
    return { focus, zoom: this.zoom, rotationRad, screenWidth, screenHeight };
  }
}
