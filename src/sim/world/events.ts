/**
 * Things that happened during a step. The sim only reports them; messages,
 * audio and the tutorial decide what to do about them.
 */
export type SimEvent =
  | { readonly type: 'engineIgnited'; readonly timeS: number; readonly vesselId: string; readonly engineId: string }
  | { readonly type: 'engineBurnout'; readonly timeS: number; readonly vesselId: string; readonly engineId: string }
  | { readonly type: 'liftoff'; readonly timeS: number; readonly vesselId: string; readonly bodyId: string };

export type SimEventType = SimEvent['type'];
