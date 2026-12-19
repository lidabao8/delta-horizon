import type { BurnProgramEnd, BurnProgramKind } from './burnProgram';
import type { WarpTargetKind } from './state';

/**
 * Things that happened during a step. The sim only reports them; messages,
 * audio and the tutorial decide what to do about them.
 */
export type SimEvent =
  /** An engine failed (2026-11-30, a game with reliability on): it did not light (`ignition`) or shut itself down (`shutdown`), and is switched off. */
  | {
      readonly type: 'engineFailed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly cause: 'ignition' | 'shutdown';
    }
  /** One or more engines lit by one press. `engineId` is the first of `engineIds` (the core's, if it lit). */
  | {
      readonly type: 'engineIgnited';
      readonly timeS: number;
      readonly vesselId: string;
      readonly engineId: string;
      readonly engineIds: readonly string[];
    }
  /** One or more engines out of propellant at the same instant. `engineId` is the first of `engineIds`. */
  | {
      readonly type: 'engineBurnout';
      readonly timeS: number;
      readonly vesselId: string;
      readonly engineId: string;
      readonly engineIds: readonly string[];
    }
  | { readonly type: 'liftoff'; readonly timeS: number; readonly vesselId: string; readonly bodyId: string }
  | {
      readonly type: 'stageSeparated';
      readonly timeS: number;
      readonly vesselId: string;
      /** The new vessel made from the dropped stage (the first, when one press dropped several). */
      readonly debrisId: string;
      readonly decouplerId: string;
      /** Every piece dropped by the press, and the decouplers that dropped them. */
      readonly debrisIds: readonly string[];
      readonly decouplerIds: readonly string[];
    }
  | { readonly type: 'parachuteArmed'; readonly timeS: number; readonly vesselId: string }
  /** The landing legs started to swing out, or in. */
  | { readonly type: 'legsMoving'; readonly timeS: number; readonly vesselId: string; readonly deploying: boolean }
  /** The legs key was pressed while landed: legs do not move while the vessel stands on the ground. */
  | { readonly type: 'legsRefused'; readonly timeS: number; readonly vesselId: string }
  /** A fusion engine was lit (Milestone F): its ignition was paid and its thrust starts to spool up. */
  | { readonly type: 'fusionIgnited'; readonly timeS: number; readonly vesselId: string; readonly partId: string }
  /** A fusion engine could not be lit: too little of its fuel, or too little charge, for the ignition (Milestone F). */
  | { readonly type: 'fusionIgnitionRefused'; readonly timeS: number; readonly vesselId: string; readonly partId: string; readonly reason: 'fuel' | 'charge' }
  /** A hot fusion engine went cold: switched off or dropped (`off`), or out of fuel (Milestone F). */
  /**
   * Milestone A: a machine switched itself off, or would not start: rings when the traps are full or the power plants cannot carry
   * them, a power plant out of fusion fuel, an antimatter reactor out of antimatter, or one that needs its starting charge.
   */
  | {
      readonly type: 'productionStopped';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly partName: string;
      readonly reason: 'trapsFull' | 'noPower' | 'noFuel' | 'noStartCharge';
    }
  | { readonly type: 'fusionShutDown'; readonly timeS: number; readonly vesselId: string; readonly partId: string; readonly reason: 'off' | 'fuel' | 'throttle' }
  /** An inflatable fusion tank was inflated by its stage. */
  | { readonly type: 'tankInflated'; readonly timeS: number; readonly vesselId: string; readonly partId: string }
  | { readonly type: 'parachuteDeployed'; readonly timeS: number; readonly vesselId: string }
  | {
      readonly type: 'parachuteDestroyed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly airspeedMS: number;
      readonly safeSpeedMS: number;
    }
  | { readonly type: 'debrisRemoved'; readonly timeS: number; readonly vesselId: string }
  | {
      /** An unattended vessel's path took it into an atmosphere or the ground. */
      readonly type: 'lostUnattended';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly bodyId: string;
      /** Milestone T: `horizon` for a vessel that crossed the Maw's event horizon. */
      readonly cause: 'atmosphere' | 'impact' | 'horizon';
    }
  | {
      /** The vessel passed from one body's sphere of influence into another's. */
      readonly type: 'soiChanged';
      readonly timeS: number;
      readonly vesselId: string;
      readonly fromBodyId: string;
      readonly toBodyId: string;
    }
  | { readonly type: 'vesselSwitched'; readonly timeS: number; readonly vesselId: string }
  | { readonly type: 'vesselRecovered'; readonly timeS: number; readonly vesselId: string; readonly vesselName: string }
  | { readonly type: 'flightEnded'; readonly timeS: number; readonly vesselId: string; readonly vesselName: string }
  | { readonly type: 'nodeCompleted'; readonly timeS: number; readonly vesselId: string }
  /** Milestone N: a maneuver node cannot be placed between the stars (no conic to place it on) until Milestone R's planner. */
  | { readonly type: 'nodeRefused'; readonly timeS: number; readonly vesselId: string; readonly reason: 'interstellar' }
  /** Milestone X: another star (or a body of its system) cannot be the target before the Stellar cartography research. */
  | { readonly type: 'targetRefused'; readonly timeS: number; readonly vesselId: string; readonly bodyId: string; readonly reason: 'starTargets' }
  /** A burn program ended (2026-12-05): its target reached, no engine to burn, taken over by the player, or out of reach. */
  /** A flight plan began its next step (2026-12-17): `index` counts from 0, of `count` steps. */
  | { readonly type: 'burnPlanStep'; readonly timeS: number; readonly vesselId: string; readonly index: number; readonly count: number }
  | { readonly type: 'burnProgramEnded'; readonly timeS: number; readonly vesselId: string; readonly kind: BurnProgramKind; readonly reason: BurnProgramEnd }
  | {
      /** The first landing on a body other than the one launched from. */
      readonly type: 'firstLanding';
      readonly timeS: number;
      readonly vesselId: string;
      readonly bodyId: string;
    }
  | {
      readonly type: 'warpRefused';
      readonly timeS: number;
      readonly vesselId: string;
      readonly reason: WarpRefusedReason;
    }
  | {
      /**
       * Warp ended by itself: at the top of an atmosphere, before an impact or
       * a burn, at a "warp to" target (`target` says which kind), or on a
       * change of sphere of influence during a "warp to".
       */
      readonly type: 'warpStopped';
      readonly timeS: number;
      readonly vesselId: string;
      readonly reason: WarpStoppedReason;
      readonly target?: WarpTargetKind;
      /** For a slow-down from fast physics warp: the factor it slowed to. */
      readonly toFactor?: number;
      /** For `starSystem` (Milestone N): the star whose system was entered. */
      readonly bodyId?: string;
    }
  | {
      /** Two vessels docked (Milestone 7b): `vesselId` is the flown one, which now holds `partnerId`. */
      readonly type: 'docked';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partnerId: string;
      readonly partnerName: string;
      readonly hostPortId: string;
      readonly portId: string;
    }
  | {
      /** A dock undone (Milestone 7b): `vesselId` keeps flying, `partnerId` is a vessel again. */
      readonly type: 'undocked';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partnerId: string;
      readonly partnerName: string;
    }
  | {
      readonly type: 'landed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly bodyId: string;
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
      /**
       * It came to rest on legs with shock struts (2026-12-12) after touching down on them: the speeds are those it stopped at, and
       * the touchdown's own speeds came with the `touchdown` event before. Absent: it settled at the moment it touched, as before.
       */
      readonly settled?: true;
    }
  | {
      /**
       * A foot on a shock strut met the ground (2026-12-12): the vessel is on its legs, squashing, sliding or bouncing, and stands
       * (`landed`) once it comes to rest. Each bounce back onto the ground is another touchdown.
       */
      readonly type: 'touchdown';
      readonly timeS: number;
      readonly vesselId: string;
      readonly bodyId: string;
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
    }
  | {
      /** A part (and what hung beyond it) broke away under load or heat (Milestone 10), or a fairing burned off; the rest of the vessel flies on. */
      readonly type: 'partLost';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly partName: string;
      /** The part that gave way (2026-12-13: for the crush effect's place). */
      readonly partId?: string;
      readonly cause: 'structure' | 'heat' | 'pressure' | 'impact' | 'dust';
    }
  | {
      /** Milestone I: a Whipple Shield's ablator is worn through by dust; the part behind it now takes the dust. */
      readonly type: 'dustShieldWorn';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly partName: string;
    }
  | {
      /**
       * Milestone A: a Penning trap let its antimatter go (it lost power, was loaded past its limit, or was destroyed with its
       * vessel). The blast reaches `radiusM` from `r` (relative to the body): the vessel that held it and everything within reach
       * are destroyed (their own `destroyed` events follow).
       */
      readonly type: 'trapFailed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly partId: string;
      readonly partName: string;
      readonly kg: number;
      readonly radiusM: number;
      readonly cause: 'power' | 'load' | 'destroyed';
      readonly bodyId: string;
      readonly r: { readonly x: number; readonly y: number };
    }
  | {
      readonly type: 'destroyed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly isDebris: boolean;
      readonly bodyId: string;
      /** Body-fixed longitude of the wreck. */
      readonly longitudeRad: number;
      /** Why the touchdown check failed, or `collision` with another vessel (Milestone 7b). */
      readonly cause: 'vertical speed' | 'horizontal speed' | 'tilt' | 'collision' | 'heat' | 'structure' | 'pressure' | 'star' | 'antimatter' | 'dust' | 'horizon';
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
      readonly tiltRad: number;
      /** Milestone T: only for a vessel lost beyond the Maw's horizon: its own clock and home time at that moment (s). */
      readonly clocks?: { readonly shipTimeS: number; readonly homeTimeS: number };
      /** Only on a collision (Milestone 7b): how fast the two met, the other vessel, and where (relative to the body). */
      readonly collision?: { readonly closingSpeedMS: number; readonly otherVesselId: string; readonly at: { readonly x: number; readonly y: number } };
    }
  | {
      /** An experiment was run (Milestone KS): its result is stored on the vessel, to be sent or brought home. */
      readonly type: 'experimentDone';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly key: string;
      /** True when the career has collected nothing of this subject yet: a first result. */
      readonly fresh: boolean;
      /** What it would pay brought home now (at the game's reward rate). */
      readonly worth: number;
    }
  | {
      /** A stored result was sent by radio (Milestone KS); `science` is what it paid. The result leaves the vessel. */
      readonly type: 'resultSent';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly key: string;
      readonly science: number;
    }
  | {
      readonly type: 'experimentRefused';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      /** Milestone KS: `alreadyHeld` the vessel already holds this subject's result; `notHeld` there is no such result to send. */
      readonly reason: 'notInstrument' | 'wrongPlace' | 'alreadyHeld' | 'railsWarp' | 'noLink' | 'noPower' | 'notHeld';
    }
  | {
      readonly type: 'milestoneReached';
      readonly timeS: number;
      readonly vesselId: string;
      readonly milestone: string;
      readonly funds: number;
      readonly science: number;
    }
  | {
      /** A recovered vessel paid back part of its cost, and the science it brought home. */
      readonly type: 'recoveryPaid';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly funds: number;
      readonly science: number;
      /** Where the funds and science came from (2026-12-01), each already at the game's reward rates. Absent in old records. */
      readonly breakdown?: RecoveryPayout;
    }
  | {
      /** One or more inflatable tanks could not inflate: inside an atmosphere or above the dynamic pressure limit (Milestone F). */
      readonly type: 'inflateRefused';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly reason: InflateRefusedReason;
      /** Dynamic pressure at the vessel (Pa) when refused. */
      readonly dynamicPressurePa: number;
    };

/** A recovery's payout piece by piece, for the message and the flight report. */
export interface RecoveryPayout {
  readonly partsFunds: number;
  readonly propellantFunds: number;
  readonly nearPadFunds: number;
  /** How far from the launch site it landed, along the ground (m), or null with no launch site. */
  readonly fromPadM: number | null;
  readonly sponsorshipFunds: number;
  /** Instrument results brought home. */
  readonly experimentScience: number;
}

export type SimEventType = SimEvent['type'];

/**
 * Why a warp level or a "warp to" was refused: thrusting or in air (rails
 * warp); thrusting, near the ground or under a parachute (physics warp above
 * 4×); or there is no such point ahead (no node, an escape path with no
 * apoapsis inside the sphere, no periapsis ahead, no change of sphere found
 * before the air or the ground, a time not ahead of now, the node's burn
 * already due, standing on the ground).
 */
export type WarpRefusedReason =
  | 'thrusting'
  | 'atmosphere'
  | 'ground'
  | 'parachute'
  | 'noNode'
  | 'nodeBeyondSphere'
  | 'noApoapsis'
  | 'noPeriapsis'
  | 'noSoiChange'
  | 'notAhead'
  | 'burnNow'
  | 'landed'
  /** A "warp to" another vessel's event that lies after it reaches the air or the ground (Milestone 7). */
  | 'lostFirst'
  /** A "warp to" another vessel's event while a vessel is flown: only the tracking station offers it. */
  | 'flying';

/**
 * Why warp stopped by itself, or (`engines`, `ground`, `parachute`) why
 * physics warp above 4× slowed to 4×: an engine lit, the ground close, the
 * parachute open.
 */
/** `starSystem` (Milestone N): the flown vessel entered a star's sphere, where the deep warp levels are not offered. */
export type WarpStoppedReason = 'atmosphere' | 'impact' | 'maneuver' | 'target' | 'soiChanged' | 'engines' | 'ground' | 'parachute' | 'heat' | 'program' | 'flip' | 'starSystem' | 'trapPower' | 'dust' | 'partLost';

/** Why an inflatable tank could not be inflated (Milestone F). */
export type InflateRefusedReason = 'atmosphere' | 'dynamicPressure';
