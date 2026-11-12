import { VerticalAlignment, DEFAULT_ZOOM, zoomByWheel, type Camera } from '../render/camera';
import type { FlightFrame, FlightView, FrameVessel } from '../render/flightView/flightView';
import { airAt } from '../sim/bodies/atmosphere';
import { bodyRotationAt, surfaceStateAt } from '../sim/bodies/rotation';
import { getBody, type Body } from '../sim/bodies/system';
import { FIXED_DT_S } from '../sim/constants';
import { TWO_PI, angleDelta } from '../sim/math/angles';
import { vlerp, type Vec2 } from '../sim/math/vec2';
import { assemble } from '../sim/vessel/assemble';
import { massProps } from '../sim/vessel/massProps';
import { fullParachuteAreaM2, parachuteOpenFraction } from '../sim/flight/parachute';
import { engineStatus, referenceVelocity } from '../sim/world/advanceVessel';
import type { Command } from '../sim/world/commands';
import type { SimContext } from '../sim/world/context';
import type { SimEvent } from '../sim/world/events';
import { vesselKinematics } from '../sim/world/kinematics';
import { flightReadouts } from '../sim/world/readouts';
import { activeVessel, findVessel, type WorldState } from '../sim/world/state';
import { stepWorld } from '../sim/world/step';
import type { FlightStats } from '../ui/flightSummary';
import type { HudState } from '../ui/hud/flightHud';
import type { Action } from './bindings';
import { flightCommands } from './flightControls';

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
  /** Flight time when the vessel was last seen, kept for the summary after it is destroyed. */
  private lastFlightTimeS: number | null = null;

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

  /** Adds a command to be applied on the next step. */
  queue(command: Command): void {
    this.queued.push(command);
  }

  zoomBy(wheelDeltaY: number): void {
    this.zoom = zoomByWheel(this.zoom, wheelDeltaY);
  }

  /** Advances the world by one fixed step, with the keys held and pressed during it. */
  step(held: ReadonlySet<Action>, pressed: readonly Action[]): void {
    const commands = [...this.queued, ...flightCommands(held, pressed, activeVessel(this.world), FIXED_DT_S)];
    this.queued = [];

    const before = this.world;
    const result = stepWorld(before, commands, this.sim);
    this.previous = before;
    this.world = result.world;

    const flown = activeVessel(this.world);
    if (flown) {
      const readouts = flightReadouts(flown, this.world.timeS, this.sim);
      this.highestAltitudeM = Math.max(this.highestAltitudeM, readouts.altitudeM);
      this.topSpeedMS = Math.max(this.topSpeedMS, readouts.surfaceSpeedMS);
      this.lastFlightTimeS = readouts.missionTimeS;
    }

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
      vessels.push({
        id: vessel.id,
        blueprint: vessel.blueprint,
        r,
        angleRad: before.angleRad + alpha * angleDelta(before.angleRad, now.angleRad),
        comM: massProps(assembly, vessel.propellant).comM,
        engineOutput: engineStatus(vessel, assembly).output,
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

  /** What the HUD should show right now. */
  hudState(): HudState {
    const vessel = activeVessel(this.world);
    const root = getBody(this.sim.bodies, this.sim.bodies.rootId);
    return {
      readouts: vessel ? flightReadouts(vessel, this.world.timeS, this.sim) : null,
      gameTimeS: this.world.timeS,
      dayLengthS: TWO_PI / Math.abs(root.rotationRateRadS),
      warpLabel: '1×',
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
