import { isSideways, type Assembly, type StackPart } from '../../sim/vessel/assemble';

/** A decoupler's shroud, in drawing metres: standing on the decoupler's top face (or the bottom of an engine tucked into it) and covering the engines above it. */
export interface Shroud {
  /** The centre line, the foot (the decoupler's top face, or a tucked engine's bottom) and the height. */
  readonly cx: number;
  readonly bottomY: number;
  readonly heightM: number;
  /** The width at the foot (the decoupler's, at that height) and at the top (the part above the engines, or the decoupler's top). */
  readonly diameterM: number;
  readonly topDiameterM: number;
  /** The engines it covers (instance ids); none for the empty cup of a dropped stage. */
  readonly engineIds: readonly string[];
  /** The decoupler it stands on. */
  readonly decouplerId: string;
}

const TOUCH_M = 0.03;
const drawnX = (part: { readonly acrossM: number }): number => -part.acrossM;

/** A rigid heat shield standing on a decoupler's top face (at `topM`, centred within its width), if there is one. */
const shieldOn = (assembly: Assembly, topM: number, cx: number, widthM: number): StackPart | undefined =>
  assembly.allParts.find(
    (part) => part.def.heatShield && !part.def.heatShield.inflatedDiameterM && !isSideways(part) && !part.reversed && Math.abs(part.bottomM - topM) < TOUCH_M && Math.abs(drawnX(part) - cx) <= widthM / 2 + TOUCH_M,
  );

/**
 * Every shroud of an assembly. A stack decoupler shrouds all the engines standing on its top face within its width (one engine
 * or a cluster), as soon as they are attached, in the builder and in flight alike. A dropped stage takes its decoupler with it,
 * so in flight a decoupler at the top of a piece keeps an empty cup (`inFlight`); the builder shows no cup. (2026-12-19, the
 * user: "Decoupler shroud not showing in flight": a decoupler with nothing below it, at the bottom of a rocket, lost its shroud
 * in flight, read as a dropped stage; it is not one.)
 */
export function shroudsOf(assembly: Assembly, inFlight: boolean): Shroud[] {
  const shrouds: Shroud[] = [];
  for (const column of assembly.columns) {
    column.forEach((decoupler, index) => {
      if (!decoupler.def.decoupler || isSideways(decoupler) || decoupler.reversed) return;
      const topM = decoupler.bottomM + decoupler.heightM;
      const width = decoupler.diameterM * (decoupler.topFraction ?? 1);
      const cx = drawnX(decoupler);
      // Engines standing on its top face, or tucked down into it (2026-12-11: their bottom anywhere from its foot to its top).
      const engines = assembly.allParts.filter(
        (part) =>
          part.def.engine &&
          !isSideways(part) &&
          !part.reversed &&
          part.bottomM > decoupler.bottomM - TOUCH_M &&
          part.bottomM < topM + TOUCH_M &&
          Math.abs(drawnX(part) - cx) <= decoupler.diameterM / 2 + TOUCH_M,
      );
      if (engines.length > 0) {
        // The shroud stands on the decoupler's top face, up to the top of the engines. An engine tucked down into the decoupler
        // (2026-12-12, the user: the overlap "shouldnt be transparent, it should look like the rest of the shroud") brings the
        // shroud's foot down to that engine's bottom, so the band where the bell sits inside the decoupler is shroud, drawn over
        // the bell; the decoupler below the bell keeps its own look.
        const footM = Math.min(topM, ...engines.map((engine) => Math.max(decoupler.bottomM, engine.bottomM)));
        const heightM = Math.max(...engines.map((engine) => engine.bottomM + engine.heightM)) - footM;
        const engineTopM = engines[0]!.bottomM + engines[0]!.heightM;
        const above: StackPart | undefined = assembly.allParts.find(
          (part) => !part.def.engine && !isSideways(part) && Math.abs(part.bottomM - engineTopM) < TOUCH_M && Math.abs(drawnX(part) - cx) <= decoupler.diameterM / 2 + TOUCH_M,
        );
        // A tapering decoupler is narrower toward its top: the foot takes its width at the foot's height.
        const footWidth = decoupler.diameterM * (1 + ((decoupler.topFraction ?? 1) - 1) * ((footM - decoupler.bottomM) / decoupler.heightM));
        shrouds.push({ cx, bottomY: footM, heightM, diameterM: footWidth, topDiameterM: above ? above.diameterM : width, engineIds: engines.map((engine) => engine.instanceId), decouplerId: decoupler.instanceId });
      } else if (shieldOn(assembly, topM, cx, decoupler.diameterM)) {
        // A heat shield standing on the decoupler (2026-12-01): the shroud wraps its dish, from the decoupler's width up to the shield's.
        const shield = shieldOn(assembly, topM, cx, decoupler.diameterM)!;
        shrouds.push({ cx, bottomY: topM, heightM: shield.heightM, diameterM: width, topDiameterM: shield.diameterM, engineIds: [], decouplerId: decoupler.instanceId });
      } else if (inFlight && index === 0) {
        shrouds.push({ cx, bottomY: topM, heightM: decoupler.diameterM * 0.45, diameterM: width, topDiameterM: width, engineIds: [], decouplerId: decoupler.instanceId });
      }
    });
  }
  return shrouds;
}
