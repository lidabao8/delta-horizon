import { isSideways, type Assembly, type StackPart } from '../../sim/vessel/assemble';
import { SHROUD_BAND_RATIO, SHROUD_CAGE_RATIO } from './engineGraphic';

/** A decoupler's shroud, in drawing metres: standing on the decoupler's top face and covering the engines above it. */
export interface Shroud {
  /** The centre line, the foot (the decoupler's top face) and the height. */
  readonly cx: number;
  readonly bottomY: number;
  readonly heightM: number;
  /** The width at the foot (the decoupler's) and at the top (the part above the engines, or the same). */
  readonly diameterM: number;
  readonly topDiameterM: number;
  /** The engines it covers (instance ids); none for the empty cup of a dropped stage. */
  readonly engineIds: readonly string[];
}

const TOUCH_M = 0.03;
const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

/**
 * Every shroud of an assembly. A stack decoupler shrouds all the engines standing on its top face within its width (one engine
 * or a cluster), as soon as they are attached. In flight a decoupler with nothing left below it has dropped its stage: it
 * shrouds nothing, and with nothing above it either it keeps an empty cup (`inFlight`); the builder shows no cup.
 */
export function shroudsOf(assembly: Assembly, inFlight: boolean): Shroud[] {
  const shrouds: Shroud[] = [];
  for (const column of assembly.columns) {
    column.forEach((decoupler, index) => {
      if (!decoupler.def.decoupler || isSideways(decoupler) || decoupler.reversed) return;
      const topM = decoupler.bottomM + decoupler.heightM;
      const width = decoupler.diameterM * (decoupler.topFraction ?? 1);
      const cx = drawnX(decoupler);
      const engines = assembly.allParts.filter(
        (part) => part.def.engine && !isSideways(part) && !part.reversed && Math.abs(part.bottomM - topM) < TOUCH_M && Math.abs(drawnX(part) - cx) <= decoupler.diameterM / 2 + TOUCH_M,
      );
      const hasBelow = column[index + 1] !== undefined;
      if (engines.length > 0) {
        if (inFlight && !hasBelow) return;
        // The shroud is as tall as the reference's (a fixed share of its width), never taller than the engines it surrounds.
        const heightM = Math.min(Math.max(...engines.map((engine) => engine.heightM)), (SHROUD_CAGE_RATIO + SHROUD_BAND_RATIO) * width);
        const engineTopM = engines[0]!.bottomM + engines[0]!.heightM;
        const above: StackPart | undefined = assembly.allParts.find(
          (part) => !part.def.engine && !isSideways(part) && Math.abs(part.bottomM - engineTopM) < TOUCH_M && Math.abs(drawnX(part) - cx) <= decoupler.diameterM / 2 + TOUCH_M,
        );
        shrouds.push({ cx, bottomY: topM, heightM, diameterM: width, topDiameterM: above ? above.diameterM : width, engineIds: engines.map((engine) => engine.instanceId) });
      } else if (inFlight && index === 0) {
        shrouds.push({ cx, bottomY: topM, heightM: decoupler.diameterM * 0.45, diameterM: width, topDiameterM: width, engineIds: [] });
      }
    });
  }
  return shrouds;
}
