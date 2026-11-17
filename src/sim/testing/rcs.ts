import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';
import { createSimContext, type SimContext } from '../world/context';
import { testCatalog } from './catalog';

/** Test support for RCS blocks (Milestone 7 step A6). */

/**
 * A small craft: capsule, a tank of `tankLengthM`, the lander engine, and a
 * mirrored pair of RCS blocks on the tank (or none).
 */
export function rcsCraft({ blocks = true, tankLengthM = 2, tankDiameterM = 1.25 } = {}): Blueprint {
  const pair = blocks
    ? [
        { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: tankLengthM / 2 } },
        { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: tankLengthM / 2 } },
      ]
    : [];
  return parseBlueprint(
    {
      formatVersion: 3,
      name: 'RCS craft',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: tankDiameterM, lengthM: tankLengthM }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        ...pair,
      ],
    },
    'rcs craft',
  );
}

/**
 * The real catalog with the RCS Block's thrusters taken out: the same part,
 * mass and shape, but inert. A craft with blocks and no RCS input must fly
 * in the real sim exactly as it does in this one.
 */
export function simWithInertRcs(base?: SimContext): SimContext {
  const catalog = base?.catalog ?? testCatalog();
  const { rcs: _rcs, ...inert } = catalog.parts['rcs-block']!;
  const parts: Record<string, PartDef> = { ...catalog.parts, 'rcs-block': inert };
  const stripped: Catalog = { ...catalog, parts, partList: catalog.partList.map((part) => parts[part.id]!) };
  return base ? { ...base, catalog: stripped } : createSimContext(stripped);
}
