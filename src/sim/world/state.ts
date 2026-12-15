import type { Blueprint } from '../data/blueprintSchema';
import type { DustState } from './dust';
import type { Vec2 } from '../math/vec2';
import type { ParachuteState } from '../flight/parachute';
import type { ManeuverNode } from '../orbit/maneuver';
import type { SasMode, VelocityReference } from '../flight/sas';
import type { PropellantState } from '../vessel/assemble';
import type { CareerState } from '../career/state';
import { STANDARD_RULES, type GameRules } from '../career/rules';

/**
 * How a vessel's position is tracked.
 * - physics: integrated with RK4 at the fixed step. `r` and `v` are the
 *   centre of mass relative to the parent body's centre, non-rotating axes.
 * - rails: coasting on a Kepler orbit, stored as the state (`r0`, `v0`) it had
 *   at time `t0`. Used for vessels far from the active one and during rails warp.
 * - landed: standing on the surface at a body-fixed longitude.
 */
export type Motion =
  | { readonly kind: 'physics'; readonly r: Vec2; readonly v: Vec2 }
  | { readonly kind: 'rails'; readonly r0: Vec2; readonly v0: Vec2; readonly t0: number }
  | {
      readonly kind: 'landed';
      readonly longitudeRad: number;
      /**
       * Save format 24 (2026-12-12): the turn from local vertical it touched down with (rad, counter-clockwise positive), kept while
       * it stands. Absent means upright: older saves, and vessels spawned on the ground.
       */
      readonly tiltRad?: number;
      /**
       * Save format 25 (2026-12-12): the height of its centre of mass above the ground under it (m) when it came to rest, so it
       * stands exactly there and landing moves it not at all. Absent: placed standing on its legs or lowest corner, as before
       * (older saves, and vessels spawned on the ground).
       */
      readonly heightM?: number;
      /**
       * Save format 26 (2026-12-13): landed is only a label. A vessel near the flown one that came to rest under its own physics keeps
       * flying it, exactly as before it was called landed (the user: "shouldnt be a no physics state, it shouldnt change anything about
       * physics"); these are its position and velocity, and its landed fields above are kept up to date from them. Absent: pinned to
       * the ground at its landed fields (rails warp, far from the flown vessel, a launch clamp, or never launched).
       */
      readonly r?: Vec2;
      readonly v?: Vec2;
    };

/** A landed vessel still flown by its physics (save format 26), with its position and velocity. */
export type LiveLanded = Extract<Motion, { kind: 'landed' }> & { readonly r: Vec2; readonly v: Vec2 };

/** Whether a vessel's landed label sits over physics that still runs, rather than a pose pinned to the ground. */
export const isLiveLanded = (motion: Motion): motion is LiveLanded => motion.kind === 'landed' && motion.r !== undefined && motion.v !== undefined;

/**
 * The landing legs, all moved together. They swing out or in over the tuned
 * deploy time from `changedAtS`; null means they have been where they are
 * since the vessel was made. Vessels without legs carry it too, unused.
 */
export interface LegsState {
  readonly deployed: boolean;
  readonly changedAtS: number | null;
}

export const LEGS_OUT: LegsState = { deployed: true, changedAtS: null };

/** One vessel or piece of debris. Plain data: everything here is saved. */
import type { HeatState } from '../flight/heat';
import type { FusionEngineState } from './fusionEngine';
import type { BurnProgram } from './burnProgram';

export interface VesselState {
  readonly id: string;
  readonly name: string;
  /** The parts it has now. It shrinks as stages drop. */
  readonly blueprint: Blueprint;
  /** Kilograms left in each tank, by part instance id. */
  readonly propellant: PropellantState;
  /** The body it orbits or stands on. */
  readonly bodyId: string;
  readonly motion: Motion;
  /** Direction of the nose, counter-clockwise from +x. */
  readonly angleRad: number;
  readonly angularRateRadS: number;
  /** 0–1. */
  readonly throttle: number;
  /** −1 to 1. Positive turns counter-clockwise. */
  readonly steer: number;
  /**
   * The RCS translation keys held: along the axis (1 is nose-ward) and across it (1 is to the left), in the frame
   * of the capsule the vessel is controlled from (Milestone 7b: turned with it when it is a turned partner's).
   */
  readonly translate: Translate;
  /**
   * The stage the stage key fires next (stage numbers are stored on the parts
   * of the blueprint). The engine at the bottom burns once its stage is below
   * this, and it stays lit after it runs dry. Always 0 on debris.
   */
  readonly nextStage: number;
  readonly legs: LegsState;
  /** World time of its first lift-off, from which mission time is counted. Null until then. */
  readonly launchedAtS: number | null;
  /** A dropped stage rather than a vessel the player flies. */
  readonly isDebris: boolean;
  readonly sasMode: SasMode;
  /** The direction SAS keeps in hold mode. */
  readonly sasHoldAngleRad: number;
  /** The velocity that prograde, retrograde and the HUD's speed refer to. */
  readonly velocityReference: VelocityReference;
  readonly parachute: ParachuteState;
  /** The planned burns, in the order they will be made. Empty when there are none. */
  readonly nodes: readonly ManeuverNode[];
  /** Science situations this vessel has recorded and carries (`body:band`). Paid in full when it is recovered. */
  readonly records: readonly string[];
  /** Experiment results it carries (Milestone 8d), each owned by the instrument part that ran it. Paid on recovery. */
  readonly science: readonly ExperimentResult[];
  /**
   * The share (0–1) of its launch cost paid from the career's own funds rather
   * than topped up from the funds floor. Recovery refunds only this share, so
   * the floor cannot be turned into funds by launching and recovering.
   */
  readonly fundedShare: number;
  /** Vessels docked to this one, which fly with it as one vessel (Milestone 7b). Empty for most vessels. */
  readonly docked: readonly DockedPartner[];
  /** The capsule the vessel is controlled from (its id in the merged vessel), or null for its own capsule (Milestone 7b). */
  readonly controlPartId: string | null;
  /** Its own engines switched off in flight, by part id (Milestone 7b, step B6b): lit or not, they do not burn. */
  readonly disabledEngines: readonly string[];
  /** How hot its parts are and how much ablator is left (Milestone 10); absent while everything is cold. */
  readonly heat?: HeatState;
  /**
   * Stored charge in joules (Milestone 9), as of the world's time (every step and every rails tick brings it up to date).
   * Absent means the batteries are full, so a vessel that never loses charge carries no field. Clamped to the capacity it has now whenever it is read.
   */
  readonly chargeJ?: number;
  /** Its lights are on (Milestone UX); absent: off. Lights draw no charge. */
  readonly lightsOn?: true;
  /** Its RCS is switched off (2026-11-30): the arrow keys and the steering assist fire nothing. Absent: on. */
  readonly rcsOff?: true;
  /**
   * Solar arrays and radiators that have been extended or retracted by the player (2026-11-30), by part id: `out` is where they are
   * going and `atS` when the move began (the drawing unfolds over `tuning.panelsDeployTimeS`). A part not listed is folded.
   */
  readonly panels?: Readonly<Record<string, { readonly out: boolean; readonly atS: number }>>;
  /** Fusion engines that are lit, or whose ignition was refused (Milestone F, format 21), by engine id. Absent or unlisted: cold. */
  readonly fusion?: Readonly<Record<string, FusionEngineState>>;
  /** The burn program it is running (2026-12-05, format 22), only ever on the flown vessel; absent: none. */
  readonly burnProgram?: BurnProgram;
  /**
   * How far its own clock is behind home time, in seconds (Milestone R, format 28): ship time is the world's time minus this.
   * It grows only above `relativity.thresholdFractionOfC` of c (see `world/shipClock.ts`). Absent: 0.
   */
  readonly clockLagS?: number;
  /**
   * Milestone A: the accelerator rings, fusion power plants and antimatter reactors switched on, by part id (merged ids on a
   * docked vessel). Absent, or a part not listed: switched off. A machine that cannot run switches itself off.
   */
  readonly machines?: Readonly<Record<string, true>>;
  /** Milestone I: laser light from a switched-on array is on this vessel's light sail (set by the world each tick). Absent: none. */
  readonly laserLit?: true;
  /** Milestone I: what the dust between the stars has done to it (ablator worn, dose on front parts, path for large hits). */
  readonly dust?: DustState;
}

/** One experiment's result: which part ran it, and the key `experiment@body:band[#region]`. */
export interface ExperimentResult {
  readonly partId: string;
  readonly key: string;
}

/** Joins the id of a docked partner's part to its dock: `d1/tank`. Part ids never contain the separator. */
export const DOCK_SEPARATOR = '/';

/**
 * A vessel docked to another (Milestone 7b). The two fly as one vessel and
 * every part of both works. The partner keeps its own parts, stage numbers,
 * name and other state here, given back when it undocks; its propellant is
 * in the host's `propellant` under its parts' prefixed ids (`d1/tank`), and
 * it has no motion of its own.
 */
export interface DockedPartner {
  /** `d1`, `d2`, …: unique within the host, and the prefix of the partner's part ids. */
  readonly dockId: string;
  /** The host's port, by its id in the host's merged vessel (it may itself belong to an earlier partner: `d1/port`). */
  readonly hostPortId: string;
  /** The partner's port, by its id in the partner's own merged vessel. */
  readonly portId: string;
  readonly partner: PartnerState;
  /**
   * The id of the vessel this partner arrived with: its own id when it docked
   * as a vessel of its own, or the id of the vessel it was docked to when that
   * vessel was captured. Undocking gives a group back the identity of its lead.
   */
  readonly lead: string;
}

/**
 * What a docked partner keeps of its own while docked: everything but where
 * it is and how it moves (the host's), its propellant (in the host's list),
 * the controls held (the host's), and its parachute and legs (one state for
 * the merged vessel, which both keep at undocking).
 */
export type PartnerState = Omit<
  VesselState,
  'propellant' | 'bodyId' | 'motion' | 'angleRad' | 'angularRateRadS' | 'throttle' | 'steer' | 'translate' | 'legs' | 'parachute'
>;

/** RCS translation input: each axis is −1, 0 or 1. */
export interface Translate {
  readonly along: number;
  readonly across: number;
}

export const NO_TRANSLATE: Translate = { along: 0, across: 0 };

/**
 * What the flown vessel is aimed at: another vessel or a body. It belongs to
 * the vessel it was chosen for (`vesselId`) and is dropped when that vessel
 * is no longer the one flown, or when a target vessel is gone.
 */
export interface Target {
  readonly vesselId: string;
  readonly kind: 'vessel' | 'body';
  readonly id: string;
}

/**
 * What a "warp to" is aimed at. `event` is a stop at a time for a named
 * vessel that need not be the flown one (the upcoming-events list).
 */
export type WarpTargetKind = 'node' | 'point' | 'apoapsis' | 'periapsis' | 'soi' | 'event';

/**
 * A "warp to": warp stops there, for the vessel it was set for. Time targets
 * (a point, apoapsis, periapsis) stop at `timeS`. A node target stops where
 * warp stops for the burn anyway; a change-of-sphere target stops just after
 * the change itself. For those two, `timeS` is shown, not used to stop.
 */
export interface WarpTarget {
  readonly vesselId: string;
  readonly kind: WarpTargetKind;
  readonly timeS: number;
}

/** The whole simulated world. Plain, serializable data and nothing else. */
export interface WorldState {
  /** Seconds since the start of the game. */
  readonly timeS: number;
  readonly vessels: readonly VesselState[];
  /** The vessel that commands apply to, or null. */
  readonly activeVesselId: string | null;
  /** Used to give each new vessel a unique id. */
  readonly nextVesselNumber: number;
  /** Position in the list of warp levels (physics levels, then rails levels). 0 is normal speed. Saved as kind and factor. */
  readonly warpIndex: number;
  /** Where a "warp to" stops, for the flown vessel only; null for none (Milestone 4 step B3). */
  readonly warpTarget: WarpTarget | null;
  /** What the flown vessel is aimed at, or null (Milestone 7). */
  readonly target: Target | null;
  /** Bodies a vessel has landed on, other than the one launched from. Each is announced once. */
  readonly landedOn: readonly string[];
  /** A career's funds, science and research; null in a Sandbox game. */
  readonly career: CareerState | null;
  /** The rules chosen when the game was created (Milestone 8a); Sandbox has the standard ones. */
  readonly rules: GameRules;
  /** Flags planted on other worlds (Milestone UX); absent: none. */
  readonly flags?: readonly PlantedFlag[];
  /**
   * Milestone R: the part of a fixed step carried to the next tick while physics warp follows a relativistic crew's clock
   * (a tick takes level × γ steps). Never saved (a reload loses under one step); absent otherwise.
   */
  readonly crewStepCarry?: number;
}

/** A flag planted where a vessel stood (Milestone UX). */
export interface PlantedFlag {
  readonly bodyId: string;
  readonly longitudeRad: number;
  /** What it says: the vessel's name when it was planted. */
  readonly name: string;
  readonly timeS: number;
}

export const emptyWorld = (): WorldState => ({
  timeS: 0,
  vessels: [],
  activeVesselId: null,
  nextVesselNumber: 1,
  warpIndex: 0,
  warpTarget: null,
  target: null,
  landedOn: [],
  career: null,
  rules: STANDARD_RULES,
});

export const findVessel = (world: WorldState, id: string | null): VesselState | undefined =>
  id === null ? undefined : world.vessels.find((vessel) => vessel.id === id);

export const activeVessel = (world: WorldState): VesselState | undefined =>
  findVessel(world, world.activeVesselId);

/** The vessel's next planned burn, or null with none. Every reader of "the node" goes through this. */
export const firstNode = (vessel: Pick<VesselState, 'nodes'>): ManeuverNode | null => vessel.nodes[0] ?? null;

/** A copy of the world without one vessel. If it was the active vessel, nothing is active afterwards. */
export const withoutVessel = (world: WorldState, id: string): WorldState => ({
  ...world,
  vessels: world.vessels.filter((vessel) => vessel.id !== id),
  activeVesselId: world.activeVesselId === id ? null : world.activeVesselId,
});

/** A copy of the world with one vessel replaced. */
export const withVessel = (world: WorldState, vessel: VesselState): WorldState => ({
  ...world,
  vessels: world.vessels.map((other) => (other.id === vessel.id ? vessel : other)),
});

/** The results that belong to the parts in `ids`: what a vessel keeps or a piece takes when it is split. */
export const scienceOf = (science: readonly ExperimentResult[], ids: ReadonlySet<string>): readonly ExperimentResult[] => {
  if (science.length === 0) return science;
  const mine = science.filter((result) => ids.has(result.partId));
  return mine.length === science.length ? science : mine;
};
