/**
 * Things that happened during a step. The sim only reports them; messages,
 * audio and the tutorial decide what to do about them.
 */
export type SimEvent =
  | { readonly type: 'engineIgnited'; readonly timeS: number; readonly vesselId: string; readonly engineId: string }
  | { readonly type: 'engineBurnout'; readonly timeS: number; readonly vesselId: string; readonly engineId: string }
  | { readonly type: 'liftoff'; readonly timeS: number; readonly vesselId: string; readonly bodyId: string }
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
      readonly bodyId: string;
      /** Body-fixed longitude of the wreck. */
      readonly longitudeRad: number;
      /** Why the touchdown check failed. */
      readonly cause: 'vertical speed' | 'horizontal speed' | 'tilt';
      readonly descentSpeedMS: number;
      readonly horizontalSpeedMS: number;
      readonly tiltRad: number;
    };

export type SimEventType = SimEvent['type'];
