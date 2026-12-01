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
      readonly cause: 'atmosphere' | 'impact';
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
    }
  | {
      /** A part (and what hung beyond it) broke away under load or heat (Milestone 10), or a fairing burned off; the rest of the vessel flies on. */
      readonly type: 'partLost';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly partName: string;
      readonly cause: 'structure' | 'heat' | 'pressure';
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
      readonly cause: 'vertical speed' | 'horizontal speed' | 'tilt' | 'collision' | 'heat' | 'structure' | 'pressure' | 'star';
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
      readonly tiltRad: number;
      /** Only on a collision (Milestone 7b): how fast the two met, the other vessel, and where (relative to the body). */
      readonly collision?: { readonly closingSpeedMS: number; readonly otherVesselId: string; readonly at: { readonly x: number; readonly y: number } };
    }
  | {
      /** The flown vessel recorded a situation nobody had recorded before; its transmitted share was paid. */
      readonly type: 'scienceRecorded';
      readonly timeS: number;
      readonly vesselId: string;
      readonly situation: string;
      readonly science: number;
    }
  | {
      /** An instrument was run (Milestone 8d); `science` is what was paid now (0 when this was done before, or in Sandbox). */
      readonly type: 'experimentDone';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly key: string;
      readonly science: number;
      /** Whether the result was sent home (Milestone 9). False: no link or no charge, so it is stored and pays in full when brought home. Absent: sent. */
      readonly sent?: boolean;
      /** Why it was not sent, when it was not. */
      readonly unsentBecause?: 'noLink' | 'noPower';
    }
  | {
      readonly type: 'experimentRefused';
      readonly timeS: number;
      readonly vesselId: string;
      readonly partId: string;
      readonly reason: 'notInstrument' | 'wrongPlace' | 'alreadyDone' | 'railsWarp' | 'noLink' | 'noPower';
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
    };

/** A recovery's payout piece by piece, for the message and the flight report. */
export interface RecoveryPayout {
  readonly partsFunds: number;
  readonly propellantFunds: number;
  readonly nearPadFunds: number;
  /** How far from the launch site it landed, along the ground (m), or null with no launch site. */
  readonly fromPadM: number | null;
  readonly sponsorshipFunds: number;
  /** The returned share of the situations it carried. */
  readonly situationScience: number;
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
export type WarpStoppedReason = 'atmosphere' | 'impact' | 'maneuver' | 'target' | 'soiChanged' | 'engines' | 'ground' | 'parachute' | 'heat';
