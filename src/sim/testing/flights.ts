import { bodyRootStateAt } from '../bodies/system';
import { angleDelta } from '../math/angles';
import { predictPatches } from '../orbit/patches';
import { stackOrder } from '../vessel/blueprint';
import type { Command } from '../world/commands';
import type { SimContext } from '../world/context';
import type { SimEvent } from '../world/events';
import { vesselKinematics } from '../world/kinematics';
import { groundClearanceM } from '../world/rails';
import { flightReadouts, type FlightReadouts } from '../world/readouts';
import { activeVessel, type VesselState, type WorldState } from '../world/state';
import { tickWorld, warpLevels } from '../world/warp';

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

  tick(commands: Command[] = []): void {
    const result = tickWorld(this.world, commands, this.sim);
    this.world = result.world;
    this.events.push(...result.events);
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

  /** Runs until `until` is true or `maxTicks` pass, staging whenever the current stage runs dry. */
  private burn(until: () => boolean, maxTicks: number): void {
    for (let i = 0; i < maxTicks && this.flying && !until(); i += 1) {
      this.tick(this.read().stagePropellantKg <= 0 ? [{ type: 'stage' }] : []);
    }
  }

  /**
   * From the pad to orbit: a short push east after lift-off, then SAS
   * prograde lets gravity turn the rocket; it coasts to apoapsis and burns
   * there until the orbit clears the atmosphere.
   */
  flyToOrbit(kickSteps: number): void {
    this.tick([{ type: 'stage' }, { type: 'setThrottle', value: 1 }]);
    while (this.flying && this.read().altitudeM < 1000) this.tick();
    this.tick([{ type: 'setSteer', value: -1 }]);
    for (let i = 0; i < kickSteps; i += 1) this.tick();
    this.tick([{ type: 'setSteer', value: 0 }]);
    for (let i = 0; i < 240; i += 1) this.tick();
    this.tick([{ type: 'setSasMode', mode: 'prograde' }]);
    this.note('turn started');
    this.burn(() => (this.read().apoapsisAltitudeM ?? 0) >= 85_000, 60 * 600);
    this.tick([{ type: 'setThrottle', value: 0 }]);
    this.note('engine cut');
    for (let i = 0; i < 60 * 1200 && this.flying && (this.read().timeToApoapsisS ?? 0) > 12; i += 1) this.tick();
    this.note('at apoapsis');
    this.tick([{ type: 'setThrottle', value: 1 }]);
    this.burn(() => (this.read().periapsisAltitudeM ?? -1) >= 75_000, 60 * 300);
    this.tick([{ type: 'setThrottle', value: 0 }]);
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
    const cradle = sim.bodies.bodies[sim.bodies.rootId]!;
    const lumen = sim.bodies.bodies['lumen']!;
    const lumenRadiusM = Math.hypot(lumen.orbit!.epochState.r.x, lumen.orbit!.epochState.r.y);
    const direction = Math.sign(lumen.rotationRateRadS) || -1;
    const position = () => vesselKinematics(this.vessel(), this.world.timeS, sim).r;
    const orbitRadiusM = Math.hypot(position().x, position().y);
    const transferS = Math.PI * Math.sqrt(((orbitRadiusM + lumenRadiusM) / 2) ** 3 / cradle.mu);
    const leadRad = direction * (Math.PI - (2 * Math.PI * transferS) / lumen.orbit!.periodS);
    const leadNow = (): number => {
      const r = position();
      const moon = bodyRootStateAt(sim.bodies, 'lumen', this.world.timeS).r;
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
    const levels = warpLevels(this.sim.catalog.tuning);
    this.tick([{ type: 'setThrottle', value: 0 }, { type: 'setWarp', index: levels.length - 1 }]);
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
      const bottom = stackOrder(this.vessel().blueprint).at(-1)!;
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
      this.tick([{ type: 'setThrottle', value: aligned ? Math.min(1, Math.max(0, wanted)) : 0 }]);
    }
  }
}
