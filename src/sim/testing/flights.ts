import { bodyStateAt } from '../bodies/system';
import { allowed } from '../career/tech';
import { angleDelta } from '../math/angles';
import { elementsFromState } from '../orbit/elements';
import { predictPatches, predictWithNode } from '../orbit/patches';
import { assemble } from '../vessel/assemble';
import { feedPlan } from '../vessel/feed';
import { nextStageToFire } from '../vessel/staging';
import { coreColumn } from '../vessel/tree';
import { engineLit } from '../world/advanceVessel';
import type { Command } from '../world/commands';
import type { SimContext } from '../world/context';
import type { SimEvent } from '../world/events';
import { vesselKinematics } from '../world/kinematics';
import { groundClearanceM } from '../world/rails';
import { flightReadouts, type FlightReadouts } from '../world/readouts';
import { firstNode, activeVessel, type VesselState, type WorldState } from '../world/state';
import { tickWorld, warpLevels, warpToIndex } from '../world/warp';

/**
 * Test support: a scripted pilot that flies with only the controls a player
 * has (throttle, steering, the stage key, SAS, warp). It steps the world one
 * loop tick at a time, so a career keeps score as it would in the game.
 */
export class Pilot {
  readonly events: SimEvent[] = [];
  readonly log: string[] = [];

  constructor(
    public world: WorldState,
    private readonly sim: SimContext,
  ) {}

  /**
   * Set when the career refused SAS prograde or retrograde (the Stability
   * system is not researched): the pilot then points the vessel along (or
   * against) its motion by hand, steering with SAS on Hold, as such a player
   * must. Never set when the modes are allowed, so flights that have them
   * are flown exactly as before.
   */
  private handMode: 'prograde' | 'retrograde' | null = null;

  tick(commands: Command[] = []): void {
    if (this.flying) {
      for (const command of commands) {
        if (command.type !== 'setSasMode') continue;
        const refused = !allowed(this.world.career, this.sim.catalog).sasModes.includes(command.mode);
        this.handMode = refused && (command.mode === 'prograde' || command.mode === 'retrograde') ? command.mode : null;
      }
      if (this.handMode) commands = [...commands.filter((command) => command.type !== 'setSteer'), this.handSteer(this.handMode)];
    }
    const result = tickWorld(this.world, commands, this.sim);
    this.world = result.world;
    this.events.push(...result.events);
  }

  /** Steering towards the velocity marker (or away from it), damped by the turn rate. Zero once there, so Hold keeps it. */
  private handSteer(mode: 'prograde' | 'retrograde'): Command {
    const r = this.read();
    if (r.progradeFromVerticalRad === null) return { type: 'setSteer', value: 0 };
    const target = mode === 'prograde' ? r.progradeFromVerticalRad : r.progradeFromVerticalRad + Math.PI;
    const errorRad = angleDelta(r.noseFromVerticalRad, target);
    const rateRadS = this.vessel().angularRateRadS;
    if (Math.abs(errorRad) < 0.003 && Math.abs(rateRadS) < 0.003) return { type: 'setSteer', value: 0 };
    return { type: 'setSteer', value: Math.max(-1, Math.min(1, 3 * errorRad - 3 * rateRadS)) };
  }

  get flying(): boolean {
    return activeVessel(this.world) !== undefined;
  }

  vessel(): VesselState {
    return activeVessel(this.world)!;
  }

  read(): FlightReadouts {
    return flightReadouts(this.vessel(), this.world.timeS, this.sim);
  }

  note(label: string): void {
    if (!this.flying) {
      this.log.push(`${label}: lost`);
      return;
    }
    const r = this.read();
    this.log.push(
      `${label}: t=${this.world.timeS.toFixed(0)}s ${r.bodyName} alt=${(r.altitudeM / 1000).toFixed(1)}km ` +
        `ap=${((r.apoapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km pe=${((r.periapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km ` +
        `speed=${r.orbitalSpeedMS.toFixed(0)}m/s mass=${(r.massKg / 1000).toFixed(2)}t`,
    );
  }

  /** Kilograms left in each tank, for logs. */
  propellantLeft(): string {
    return Object.entries(this.vessel().propellant)
      .map(([tank, kg]) => `${tank} ${kg.toFixed(0)} kg`)
      .join(', ');
  }

  /**
   * Whether to press the stage key now, by the engineer's panel's rule: once
   * the lit engines the next press would drop have nothing left to burn, or,
   * if it drops none of them, once every lit engine has nothing left. For a
   * stack this is "the stage has run dry", as it always was.
   */
  stageDue(): boolean {
    const vessel = this.vessel();
    const catalog = this.sim.catalog;
    const assembly = assemble(vessel.blueprint, catalog);
    const plan = feedPlan(assembly, vessel.propellant);
    const lit = plan.engines.filter((engine) => engineLit(vessel, engine.part));
    const dry = (engine: (typeof lit)[number]) => engine.pool === null;
    const next = nextStageToFire(vessel.blueprint, vessel.nextStage);
    const dropped = new Set<string>();
    if (next !== null) {
      for (const part of vessel.blueprint.parts) {
        const def = catalog.parts[part.partId];
        if (part.stage !== next || !(def?.decoupler || def?.radialDecoupler)) continue;
        // Everything beyond the decoupler leaves with it.
        dropped.add(part.id);
        for (let grew = true; grew; ) {
          grew = false;
          for (const other of vessel.blueprint.parts) {
            if (!dropped.has(other.id) && other.attachedTo && dropped.has(other.attachedTo.instanceId)) {
              dropped.add(other.id);
              grew = true;
            }
          }
        }
      }
    }
    const watched = lit.filter((engine) => dropped.has(engine.part.instanceId));
    return (watched.length > 0 ? watched : lit).every(dry);
  }

  /** Runs until `until` is true or `maxTicks` pass, staging whenever `stageDue` says so. */
  private burn(until: () => boolean, maxTicks: number): void {
    for (let i = 0; i < maxTicks && this.flying && !until(); i += 1) {
      this.tick(this.stageDue() ? [{ type: 'stage' }] : []);
    }
  }

  /**
   * From the pad to orbit: a short push east after lift-off, then SAS
   * prograde lets gravity turn the rocket; it coasts to apoapsis and burns
   * there until the orbit clears the atmosphere.
   */
  flyToOrbit(
    kickSteps: number,
    { apoapsisM = 85_000, periapsisM = 75_000, kickAboveM = 1000 }: { apoapsisM?: number; periapsisM?: number; kickAboveM?: number } = {},
  ): void {
    this.tick([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    while (this.flying && this.read().altitudeM < kickAboveM) this.tick();
    this.tick([{ type: 'setSteer', value: -1 }]);
    for (let i = 0; i < kickSteps; i += 1) this.tick();
    this.tick([{ type: 'setSteer', value: 0 }]);
    for (let i = 0; i < 240; i += 1) this.tick();
    this.tick([{ type: 'setSasMode', mode: 'prograde' }]);
    this.note('turn started');
    this.burn(() => (this.read().apoapsisAltitudeM ?? 0) >= apoapsisM, 60 * 600);
    this.tick([{ type: 'setThrottle', value: 0 }]);
    this.note('engine cut');
    for (let i = 0; i < 60 * 1200 && this.flying && (this.read().timeToApoapsisS ?? 0) > 12; i += 1) this.tick();
    this.note('at apoapsis');
    this.tick([{ type: 'setThrottle', value: 1 }]);
    this.burn(() => (this.read().periapsisAltitudeM ?? -1) >= periapsisM, 60 * 300);
    this.tick([{ type: 'setThrottle', value: 0 }]);
    this.note('in orbit');
  }

  /**
   * From the pad to orbit on a pitch program, as a player flies a rocket whose upper stage pushes less than its weight
   * (2026-12-20; `flyToOrbit`'s kick-and-coast leaves such a stage too little time at apoapsis). The nose follows the
   * program east, from straight up at `turnStartM` to level at `turnEndM` (a square-root curve), on full throttle until the
   * apoapsis reaches `apoapsisM`. It coasts prograde and starts the circularizing burn, held level, half its estimated burn
   * time before apoapsis, burning until the periapsis reaches `periapsisM`.
   */
  flyToOrbitProgram({
    apoapsisM = 85_000,
    periapsisM = 75_000,
    turnStartM = 1000,
    turnEndM = 45_000,
  }: { apoapsisM?: number; periapsisM?: number; turnStartM?: number; turnEndM?: number } = {}): void {
    this.tick([{ type: 'setSasMode', mode: 'hold' }, { type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    // East is the way the ground carries the rocket at lift-off.
    const east = Math.sign(this.read().orbitalProgradeFromVerticalRad ?? 1) || 1;
    const steerTo = (fromVerticalRad: number): Command => {
      const errorRad = angleDelta(this.read().noseFromVerticalRad, east * fromVerticalRad);
      return { type: 'setSteer', value: Math.max(-1, Math.min(1, 3 * errorRad - 3 * this.vessel().angularRateRadS)) };
    };
    const programRad = (altitudeM: number): number =>
      (Math.PI / 2) * Math.sqrt(Math.min(1, Math.max(0, (altitudeM - turnStartM) / (turnEndM - turnStartM))));
    for (let i = 0; i < 60 * 600 && this.flying && (this.read().apoapsisAltitudeM ?? 0) < apoapsisM; i += 1) {
      this.tick([steerTo(programRad(this.read().altitudeM)), ...(this.stageDue() ? [{ type: 'stage' } as Command] : [])]);
    }
    this.tick([{ type: 'setThrottle', value: 0 }, { type: 'setSteer', value: 0 }, { type: 'setSasMode', mode: 'prograde' }]);
    this.note('engine cut');
    const halfBurnS = (): number => {
      const r = this.read();
      const body = this.sim.bodies.bodies[r.bodyId]!;
      const ra = body.radiusM + (r.apoapsisAltitudeM ?? 0);
      const rp = body.radiusM + (r.periapsisAltitudeM ?? 0);
      const deltaVMS = Math.sqrt(body.mu / ra) - Math.sqrt(body.mu * (2 / ra - 2 / (ra + rp)));
      const assembly = assemble(this.vessel().blueprint, this.sim.catalog);
      const plan = feedPlan(assembly, this.vessel().propellant);
      let thrustN = 0;
      let flowKgS = 0;
      for (const engine of plan.engines) {
        const def = engine.part.def.engine;
        if (!def || engine.pool === null || !engineLit(this.vessel(), engine.part)) continue;
        const thrust = def.thrustVacN * engine.part.thrustLimit;
        thrustN += thrust;
        flowKgS += thrust / (def.ispVacS * 9.80665);
      }
      if (thrustN <= 0) return 0;
      const exhaustMS = thrustN / flowKgS;
      return ((r.massKg * exhaustMS) / thrustN) * (1 - Math.exp(-deltaVMS / exhaustMS)) / 2;
    };
    for (let i = 0; i < 60 * 1200 && this.flying && (this.read().timeToApoapsisS ?? 0) > halfBurnS(); i += 1) this.tick();
    this.note('at apoapsis');
    this.tick([{ type: 'setSasMode', mode: 'hold' }, { type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 600 && this.flying && (this.read().periapsisAltitudeM ?? -1) < periapsisM; i += 1) {
      this.tick([steerTo(Math.PI / 2), ...(this.stageDue() ? [{ type: 'stage' } as Command] : [])]);
    }
    this.tick([{ type: 'setThrottle', value: 0 }, { type: 'setSteer', value: 0 }]);
    this.note('in orbit');
  }

  /** Whether the predicted path (no burn planned) meets Lumen's sphere of influence. */
  meetsLumen(): boolean {
    const vessel = this.vessel();
    const { r, v } = vesselKinematics(vessel, this.world.timeS, this.sim);
    const patches = predictPatches({ r, v }, vessel.bodyId, this.world.timeS, this.sim.bodies, {
      clearanceM: groundClearanceM(vessel, this.sim),
      searchOrbits: 1,
      maxPatches: 2,
    });
    return patches.some((patch) => patch.bodyId === 'lumen');
  }

  /**
   * From low orbit: waits until Lumen is far enough ahead that it reaches the
   * far side of a half-ellipse transfer when the vessel does, then burns
   * prograde until the predicted path meets Lumen's sphere of influence.
   */
  transferToLumen(): void {
    const sim = this.sim;
    const cradle = sim.bodies.bodies[sim.bodies.homeId]!;
    const lumen = sim.bodies.bodies['lumen']!;
    const lumenRadiusM = Math.hypot(lumen.orbit!.epochState.r.x, lumen.orbit!.epochState.r.y);
    const direction = Math.sign(lumen.rotationRateRadS) || -1;
    const position = () => vesselKinematics(this.vessel(), this.world.timeS, sim).r;
    const orbitRadiusM = Math.hypot(position().x, position().y);
    const transferS = Math.PI * Math.sqrt(((orbitRadiusM + lumenRadiusM) / 2) ** 3 / cradle.mu);
    const leadRad = direction * (Math.PI - (2 * Math.PI * transferS) / lumen.orbit!.periodS);
    const leadNow = (): number => {
      const r = position();
      const moon = bodyStateAt(sim.bodies.bodies['lumen']!, this.world.timeS).r;
      return angleDelta(Math.atan2(r.y, r.x), Math.atan2(moon.y, moon.x));
    };
    this.tick([{ type: 'setSasMode', mode: 'prograde' }, { type: 'setVelocityReference', reference: 'orbit' }]);
    for (let i = 0; i < 60 * 2500 && Math.abs(angleDelta(leadRad, leadNow())) > 0.01; i += 1) this.tick();
    this.log.push(`departing: lead ${((leadNow() * 180) / Math.PI).toFixed(1)}° (wanted ${((leadRad * 180) / Math.PI).toFixed(1)}°)`);
    this.tick([{ type: 'setThrottle', value: 1 }]);
    let checks = 0;
    this.burn(() => {
      checks += 1;
      return (this.read().apoapsisAltitudeM ?? Infinity) > lumenRadiusM - cradle.radiusM - 3_000_000 && checks % 10 === 0 && this.meetsLumen();
    }, 60 * 600);
    this.tick([{ type: 'setThrottle', value: 0 }]);
    this.log.push(`transfer burn done: ap ${((this.read().apoapsisAltitudeM ?? NaN) / 1000).toFixed(0)} km, ${this.propellantLeft()}`);
  }

  /**
   * Warps out to Lumen. On arrival, if the path passes higher than
   * `lowPointM`, burns retrograde until it does not: the correction a player
   * makes on the map.
   */
  arriveAtLumen(lowPointM: number): void {
    this.tick([{ type: 'setThrottle', value: 0 }, { type: 'setWarp', index: warpToIndex(this.sim.catalog.tuning) }]);
    for (let i = 0; i < 20_000 && this.flying && this.read().bodyName !== 'Lumen'; i += 1) this.tick();
    this.note('arrived');
    if ((this.read().periapsisAltitudeM ?? 0) > lowPointM + 60_000) {
      this.tick([{ type: 'setWarp', index: 0 }]);
      this.tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'orbit' }]);
      for (let i = 0; i < 60 * 30; i += 1) this.tick();
      this.tick([{ type: 'setThrottle', value: 1 }]);
      this.burn(() => (this.read().periapsisAltitudeM ?? 0) <= lowPointM, 60 * 300);
      this.tick([{ type: 'setThrottle', value: 0 }]);
      this.note('corrected');
    }
  }

  /**
   * From orbit around Lumen, the way a player plans it on the map: tries
   * maneuver nodes around the orbit and picks the smallest prograde burn whose
   * predicted path comes back into Cradle's sphere with its low point between
   * `entryM` − 25 km and `entryM` (inside the air). Then flies the node with
   * SAS on Maneuver and warps home until the air is near.
   */
  headHome(entryM: number): void {
    const sim = this.sim;
    const cradle = sim.bodies.bodies[sim.bodies.homeId]!;
    const vessel = this.vessel();
    const { r, v } = vesselKinematics(vessel, this.world.timeS, sim);
    const options = { clearanceM: groundClearanceM(vessel, sim), searchOrbits: 1, maxPatches: 3 };
    const lumen = sim.bodies.bodies[vessel.bodyId]!;
    const radiusM = Math.hypot(r.x, r.y);
    const speedMS = Math.hypot(v.x, v.y);
    const semiMajorM = 1 / (2 / radiusM - (speedMS * speedMS) / lumen.mu);
    const periodS = 2 * Math.PI * Math.sqrt(semiMajorM ** 3 / lumen.mu);
    const homeLowPointM = (node: { timeS: number; progradeMS: number; radialMS: number }): number => {
      const prediction = predictWithNode({ r, v }, vessel.bodyId, this.world.timeS, node, sim.bodies, options);
      const home = prediction.after.find((patch) => patch.bodyId === cradle.id);
      return home ? elementsFromState(home.state, cradle.mu).periapsisRadiusM - cradle.radiusM : Infinity;
    };
    let best: { timeS: number; progradeMS: number; radialMS: number } | null = null;
    for (let progradeMS = 150; progradeMS <= 700 && !best; progradeMS += 10) {
      for (let k = 1; k <= 72 && !best; k += 1) {
        const node = { timeS: this.world.timeS + 60 + (periodS * k) / 72, progradeMS, radialMS: 0 };
        const lowM = homeLowPointM(node);
        if (lowM < entryM && lowM > entryM - 25_000) best = node;
      }
    }
    this.log.push(best ? `home burn planned: ${best.progradeMS} m/s` : 'no way home found');
    if (!best) return;
    this.tick([{ type: 'setNode', ...best }, { type: 'setSasMode', mode: 'maneuver' }]);
    this.tick([{ type: 'setWarp', index: warpToIndex(this.sim.catalog.tuning) }]);
    for (let i = 0; i < 40_000 && this.flying && this.world.warpIndex > 0; i += 1) this.tick();
    // Start the burn when half of it falls before the node.
    for (let i = 0; i < 60 * 600 && this.flying; i += 1) {
      const info = this.read().node;
      if (!info || (info.startInS ?? 0) <= 0) break;
      this.tick();
    }
    this.tick([{ type: 'setThrottle', value: 1 }]);
    for (let i = 0; i < 60 * 600 && this.flying && firstNode(this.vessel()); i += 1) this.tick();
    this.tick([{ type: 'setThrottle', value: 0 }]);
    this.note('burnt for home');
    // Warp home; warp stops on the way (leaving Lumen's sphere, reaching the air), so pick it up again until the air is near.
    const airTopM = cradle.atmosphere?.topAltitudeM ?? 0;
    for (let i = 0; i < 40_000 && this.flying; i += 1) {
      const now = this.read();
      if (now.bodyId === cradle.id && now.seaLevelAltitudeM < airTopM + 2_000) break;
      this.tick(this.world.warpIndex === 0 ? [{ type: 'setWarp', index: warpToIndex(this.sim.catalog.tuning) }] : []);
    }
    this.tick([{ type: 'setWarp', index: 0 }]);
    this.note('home');
  }

  /** Warps down towards Lumen until `altitudeM`, then back to normal speed. */
  descendTo(altitudeM: number): void {
    const levels = warpLevels(this.sim.catalog.tuning);
    this.tick([{ type: 'setWarp', index: levels.indexOf(100) }]);
    for (let i = 0; i < 20_000 && this.flying && this.read().altitudeM > altitudeM; i += 1) this.tick();
    this.tick([{ type: 'setWarp', index: 0 }]);
    this.note(`at ${altitudeM / 1000} km`);
  }

  /**
   * Sets down on an airless body under engine power: brake fully while the
   * path misses the surface or still moves sideways (the capture burn), then
   * follow a braking curve to a gentle touchdown.
   */
  landUnderPower(trace: string[] = []): void {
    this.tick([{ type: 'setSasMode', mode: 'retrograde' }, { type: 'setVelocityReference', reference: 'surface' }]);
    const body = this.sim.bodies.bodies[this.vessel().bodyId]!;
    const gravity = body.mu / body.radiusM ** 2;
    for (let i = 0; i < 60 * 1500 && this.flying && !this.read().landed; i += 1) {
      const r = this.read();
      const bottom = coreColumn(this.vessel().blueprint).at(-1)!;
      const thrustVacN = this.sim.catalog.parts[bottom.partId]!.engine?.thrustVacN ?? 0;
      const fullThrustAccel = (thrustVacN * (bottom.params?.thrustLimit ?? 1)) / r.massKg;
      const heightM = Math.max(r.altitudeM - 3, 0.1);
      // The speed it could still stop from at half thrust, plus a slow final approach.
      const allowedMS = Math.sqrt(2 * Math.max(0.1, 0.5 * fullThrustAccel - gravity) * heightM) + 1.5;
      const excessMS = r.surfaceSpeedMS - allowedMS;
      const missing = (r.periapsisAltitudeM ?? -1) > 0 || r.horizontalSpeedMS > 30;
      const wanted = missing ? 1 : excessMS > 0 ? 0.5 + (4 * excessMS) / fullThrustAccel : (gravity + 2 * excessMS) / fullThrustAccel;
      // Only thrust once the engine is pointing the right way.
      const off = Math.abs(r.noseFromVerticalRad - (r.progradeFromVerticalRad ?? 0));
      const aligned = Math.abs(Math.min(off, 2 * Math.PI - off) - Math.PI) < 0.3 || r.surfaceSpeedMS < 3;
      if (i % 60 === 0) trace.push(`pe=${((r.periapsisAltitudeM ?? NaN) / 1000).toFixed(0)}km alt=${r.altitudeM.toFixed(0)} v=${r.surfaceSpeedMS.toFixed(1)} allowed=${allowedMS.toFixed(1)} thr=${wanted.toFixed(2)}`);
      // A stage that runs dry is dropped, and the next one carries on.
      const commands: Command[] = [{ type: 'setThrottle', value: aligned ? Math.min(1, Math.max(0, wanted)) : 0 }];
      if (r.stagePropellantKg <= 0 && this.vessel().blueprint.parts.some((part) => this.sim.catalog.parts[part.partId]?.decoupler)) {
        commands.push({ type: 'stage' });
      }
      this.tick(commands);
    }
  }
}
