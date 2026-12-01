import { getBody } from '../sim/bodies/system';
import { flightMilestones } from '../sim/career/milestones';
import { MILESTONE_LABELS } from '../sim/career/tech';
import type { MilestoneId } from '../sim/data/careerSchema';
import type { SimContext } from '../sim/world/context';
import type { RecoveryPayout, SimEvent } from '../sim/world/events';
import { flightReadouts } from '../sim/world/readouts';
import { activeVessel, type WorldState } from '../sim/world/state';
import { isRailsWarp } from '../sim/world/warp';

/**
 * What the flight report is drawn from: samples of the flown vessel taken
 * from the readouts, the messages seen during the flight as marks on the time
 * axis, and a record of what the flight achieved. Gathered by the app, kept
 * for the session only (user decision): the sim keeps none of it, and a
 * reload or a loaded save starts a new log from that moment.
 */

export interface FlightSample {
  readonly timeS: number;
  readonly altitudeM: number;
  readonly surfaceSpeedMS: number;
  readonly orbitalSpeedMS: number;
  readonly propellantKg: number;
  readonly bodyId: string;
}

/** Something that happened, at its time: the message the player saw. */
export interface FlightMark {
  readonly timeS: number;
  readonly label: string;
}

/** A first reached on this flight. In a career it is a world first with its rewards; in Sandbox the same list without them. */
export interface FlightFirst {
  readonly name: string;
  readonly funds: number | null;
  readonly science: number | null;
}

/** What the flight achieved. */
export interface FlightRecord {
  readonly highestAltitudeM: number;
  /** Fastest speed over the ground. */
  readonly topSpeedMS: number;
  /** Bodies whose sphere of influence the flight was in, in order. */
  readonly bodies: readonly string[];
  /** Bodies landed on, once each, in order. */
  readonly landings: readonly string[];
  readonly firsts: readonly FlightFirst[];
  /** Science recorded and brought home (career only; null in Sandbox). */
  readonly science: number | null;
  /** Δv spent by the engines (thrust over mass, summed over time). */
  readonly deltaVUsedMS: number;
  /** Situations (`body:band`) recorded for the first time in the game on this flight (career only). */
  readonly newSituations: readonly string[];
  /** Experiment results (`instrument@body:band[#region]`) run for the first time in the game on this flight (career only). */
  readonly newExperiments: readonly string[];
  /** What recovering the vessel paid, piece by piece, if it was recovered (career only). */
  readonly recovery: RecoveryPayout | null;
}

/** A sample each second of game time while flying in physics, every ten seconds on rails. */
/**
 * The distance a flight travelled (m) (Milestone UX: the first-landing lines): its orbital speed summed over the logged samples,
 * by the trapezoid rule. An estimate, as good as the samples (one a second in flight, one per ten seconds on rails, thinned when long).
 */
export function distanceTravelledM(samples: readonly FlightSample[]): number {
  let total = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (a.bodyId === b.bodyId) total += ((a.orbitalSpeedMS + b.orbitalSpeedMS) / 2) * (b.timeS - a.timeS);
  }
  return total;
}

export const SAMPLE_EVERY_S = 1;
export const SAMPLE_EVERY_ON_RAILS_S = 10;
/** Past this many samples, every other one is dropped (the first and last are kept). */
export const MAX_SAMPLES = 1500;

/** Halves a sample list, keeping the first and the last. */
export function thinned(samples: readonly FlightSample[]): FlightSample[] {
  if (samples.length <= 2) return [...samples];
  const kept = samples.filter((_, index) => index % 2 === 0);
  if (kept[kept.length - 1] !== samples[samples.length - 1]) kept.push(samples[samples.length - 1]!);
  return kept;
}

export class FlightLog {
  private samplesList: FlightSample[] = [];
  private readonly marksList: FlightMark[] = [];
  private highestAltitudeM = 0;
  private topSpeedMS = 0;
  private readonly bodies: string[] = [];
  private readonly landings: string[] = [];
  private readonly firsts: FlightFirst[] = [];
  private readonly sandboxFirsts = new Set<MilestoneId>();
  private science = 0;
  private deltaVUsedMS = 0;
  private readonly newSituations: string[] = [];
  private readonly newExperiments: string[] = [];
  private recovery: RecoveryPayout | null = null;

  /**
   * `startedAtS` is when the log began (a launch, or a load or reload part
   * way through a flight); `launchedAtS` the flown vessel's lift-off, if it
   * has lifted off already.
   */
  constructor(
    readonly startedAtS: number,
    public launchedAtS: number | null,
    private readonly career: boolean,
    /** The vessel this log follows; null when nothing was being flown. */
    readonly vesselId: string | null = null,
  ) {}

  /** True when the flight was under way before the log began, so the report misses its start. */
  get partial(): boolean {
    return this.launchedAtS !== null && this.launchedAtS < this.startedAtS;
  }

  get samples(): readonly FlightSample[] {
    return this.samplesList;
  }

  get marks(): readonly FlightMark[] {
    return this.marksList;
  }

  /** Takes a sample if enough game time has passed since the last; always keeps the figures for the record. */
  sample(sample: FlightSample, onRails: boolean): void {
    this.highestAltitudeM = Math.max(this.highestAltitudeM, sample.altitudeM);
    this.topSpeedMS = Math.max(this.topSpeedMS, sample.surfaceSpeedMS);
    if (this.bodies[this.bodies.length - 1] !== sample.bodyId) this.bodies.push(sample.bodyId);
    const last = this.samplesList[this.samplesList.length - 1];
    const every = onRails ? SAMPLE_EVERY_ON_RAILS_S : SAMPLE_EVERY_S;
    if (last && sample.timeS - last.timeS < every) return;
    this.samplesList.push(sample);
    if (this.samplesList.length > MAX_SAMPLES) this.samplesList = thinned(this.samplesList);
  }

  /** Δv the engines gave during a tick. */
  thrust(deltaVMS: number): void {
    if (deltaVMS > 0) this.deltaVUsedMS += deltaVMS;
  }

  /** A message the player saw, marked on the time axis. Marks are never thinned. */
  mark(timeS: number, label: string): void {
    this.marksList.push({ timeS, label });
  }

  /** The flown vessel's events that the record counts: landings, lift-off, world firsts and science. */
  events(events: readonly SimEvent[], vesselId: string | null): void {
    for (const event of events) {
      if (event.vesselId !== vesselId) continue;
      switch (event.type) {
        case 'liftoff':
          this.launchedAtS ??= event.timeS;
          break;
        case 'landed':
          if (!this.landings.includes(event.bodyId)) this.landings.push(event.bodyId);
          break;
        case 'milestoneReached':
          this.firsts.push({ name: MILESTONE_LABELS[event.milestone as MilestoneId] ?? event.milestone, funds: event.funds, science: event.science });
          break;
        case 'scienceRecorded':
          this.science += event.science;
          if (!this.newSituations.includes(event.situation)) this.newSituations.push(event.situation);
          break;
        case 'experimentDone':
          if (this.career && (event.science > 0 || event.sent === false) && !this.newExperiments.includes(event.key)) this.newExperiments.push(event.key);
          break;
        case 'recoveryPaid':
          this.science += event.science;
          this.recovery = event.breakdown ?? null;
          break;
        default:
          break;
      }
    }
  }

  /**
   * In Sandbox, the milestones the flight's figures meet (as a career would
   * judge them), listed once each without rewards. A career lists its own
   * from the events instead.
   */
  milestones(ids: readonly MilestoneId[]): void {
    if (this.career) return;
    for (const id of ids) {
      if (this.sandboxFirsts.has(id)) continue;
      this.sandboxFirsts.add(id);
      this.firsts.push({ name: MILESTONE_LABELS[id], funds: null, science: null });
    }
  }

  record(): FlightRecord {
    return {
      highestAltitudeM: this.highestAltitudeM,
      topSpeedMS: this.topSpeedMS,
      bodies: [...this.bodies],
      landings: [...this.landings],
      firsts: [...this.firsts],
      science: this.career ? this.science : null,
      deltaVUsedMS: this.deltaVUsedMS,
      newSituations: [...this.newSituations],
      newExperiments: [...this.newExperiments],
      recovery: this.recovery,
    };
  }
}

/** A new log for the world as it is now: a launch, a load, or a reload part way through a flight. */
export function logFor(world: WorldState): FlightLog {
  return new FlightLog(world.timeS, activeVessel(world)?.launchedAtS ?? null, world.career !== null, world.activeVesselId);
}

/**
 * The log to keep for `world`: the same one while it follows the flown
 * vessel, a new one when another vessel is taken over (a switch, or flying a
 * different vessel from the tracking station). With nothing flown (after a
 * loss, or on leaving the flight) the last log stays, for its report.
 */
export function logForWorld(log: FlightLog, world: WorldState): FlightLog {
  if (world.activeVesselId === null || world.activeVesselId === log.vesselId) return log;
  return logFor(world);
}

/**
 * Feeds one loop tick into the log: a sample of the flown vessel, the Δv its
 * engines gave over the tick, the Sandbox milestones its figures meet, and
 * the events the record counts.
 */
export function logTick(log: FlightLog, before: WorldState, after: WorldState, events: readonly SimEvent[], sim: SimContext): void {
  const flown = activeVessel(after);
  if (flown && flown.id === before.activeVesselId) {
    const readouts = flightReadouts(flown, after.timeS, sim);
    log.sample(
      {
        timeS: after.timeS,
        altitudeM: readouts.seaLevelAltitudeM,
        surfaceSpeedMS: readouts.surfaceSpeedMS,
        orbitalSpeedMS: readouts.orbitalSpeedMS,
        propellantKg: Object.values(flown.propellant).reduce((sum, kg) => sum + kg, 0),
        bodyId: flown.bodyId,
      },
      isRailsWarp(after, sim.catalog.tuning),
    );
    log.thrust((readouts.thrustN / readouts.massKg) * (after.timeS - before.timeS));
    if (!after.career) log.milestones(flightMilestones(readouts, getBody(sim.bodies, flown.bodyId), sim.bodies.homeId, sim.catalog));
  }
  log.events(events, before.activeVesselId);
}
