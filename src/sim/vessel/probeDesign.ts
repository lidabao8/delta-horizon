import type { Blueprint } from '../data/blueprintSchema';
import type { SimContext } from '../world/context';
import { blueprintFromStack } from './blueprint';
import { withStoredPlaces } from './placement';

/** A probe core with a small tank and a vacuum engine, carrying `extras` (overlay parts such as cells and antennas, side parts such as arrays and dishes). */
export function probeDesign(sim: SimContext, extras: readonly string[] = [], core = 'probe-core'): Blueprint {
  const stack = blueprintFromStack(extras.includes('relay-dish') ? 'Relay Satellite' : 'Probe', [
    { id: 'core', partId: core },
    { id: 'tank', partId: 'tank', params: { diameterM: 0.8, lengthM: 1 } },
    { id: 'engine', partId: 'engine-l' },
  ]);
  let slot = 0;
  const sides = extras
    .map((partId, index) => ({ partId, index }))
    .filter(({ partId }) => sim.catalog.parts[partId]!.sideMount)
    .map(({ partId, index }) => {
      slot += 1;
      return { id: `${partId}-${index}`, partId, attachedTo: { instanceId: 'tank', node: (slot % 2 === 1 ? 'left' : 'right') as 'left' | 'right', alongM: 0.5 } };
    });
  const placed = withStoredPlaces({ ...stack, parts: [...stack.parts, ...sides] }, sim.catalog);
  const root = placed.parts.find((part) => part.id === 'core')!;
  const overlays = extras
    .map((partId, index) => ({ partId, index }))
    .filter(({ partId }) => !sim.catalog.parts[partId]!.sideMount)
    .map(({ partId, index }) => ({ id: `${partId}-${index}`, partId, attachedTo: { instanceId: root.id, node: 'overlay' as const }, place: { ...root.place! } }));
  return { ...placed, parts: [...placed.parts, ...overlays] };
}
