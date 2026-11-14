/**
 * Things that happened during a step. The sim only reports them; messages,
 * audio and the tutorial decide what to do about them.
 */
export type SimEvent =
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
      readonly reason: 'thrusting' | 'atmosphere';
    }
  | {
      /** Rails warp ended by itself. */
      readonly type: 'warpStopped';
      readonly timeS: number;
      readonly vesselId: string;
      readonly reason: 'atmosphere' | 'impact' | 'maneuver';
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
      readonly type: 'destroyed';
      readonly timeS: number;
      readonly vesselId: string;
      readonly vesselName: string;
      readonly isDebris: boolean;
      readonly bodyId: string;
      /** Body-fixed longitude of the wreck. */
      readonly longitudeRad: number;
      /** Why the touchdown check failed. */
      readonly cause: 'vertical speed' | 'horizontal speed' | 'tilt';
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
      readonly tiltRad: number;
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
    };

export type SimEventType = SimEvent['type'];
