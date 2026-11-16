import { parseBlueprint, type Blueprint } from '../data/blueprintSchema';

/** Test support for docking (Milestone 7b): small craft with ports. */

/**
 * A tug: a docking port on top of the capsule, a tank, the lander engine, a
 * mirrored pair of RCS blocks on the tank, and (when `sidePort`) a side port
 * on the tank's left.
 */
export function tug({ name = 'Tug', sidePort = false, tankLengthM = 2 } = {}): Blueprint {
  return parseBlueprint(
    {
      formatVersion: 2,
      name,
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: tankLengthM }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        { id: 'rcs-l', partId: 'rcs-block', mirror: 'rcs-r', attachedTo: { instanceId: 'tank', node: 'left', alongM: tankLengthM / 2 } },
        { id: 'rcs-r', partId: 'rcs-block', mirror: 'rcs-l', attachedTo: { instanceId: 'tank', node: 'right', alongM: tankLengthM / 2 } },
        ...(sidePort ? [{ id: 'side-port', partId: 'side-docking-port', attachedTo: { instanceId: 'tank', node: 'left' as const, alongM: tankLengthM / 3 } }] : []),
      ],
    },
    name.toLowerCase(),
  );
}

/**
 * A tanker with no engine: a capsule, a big tank, and a docking port at its
 * bottom (facing down), so a tug can dock nose to tail with it.
 */
export function tanker({ name = 'Tanker' } = {}): Blueprint {
  return parseBlueprint(
    {
      formatVersion: 2,
      name,
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 4 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'tank', node: 'bottom' } },
      ],
    },
    name.toLowerCase(),
  );
}
