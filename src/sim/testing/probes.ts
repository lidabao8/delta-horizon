import { getBody } from '../bodies/system';
import type { Blueprint } from '../data/blueprintSchema';
import { blueprintFromStack } from '../vessel/blueprint';
import { withStoredPlaces } from '../vessel/placement';
import type { SimContext } from '../world/context';
import { spawnInFlight, spawnLanded } from '../world/spawn';
import { emptyWorld, type WorldState } from '../world/state';
import { newCareer } from '../career/state';

/** Test support (Milestone 9): small uncrewed craft with power and radio parts. */

/** A probe core with a small tank and a vacuum engine, carrying `extras` (overlay parts such as cells and antennas, side parts such as arrays and dishes). */
export function probeDesign(sim: SimContext, extras: readonly string[] = [], core = 'probe-core'): Blueprint {
  const stack = blueprintFromStack('Probe', [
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

/** The probe on a circular orbit `altitudeM` above `bodyId`, starting at the angle `phaseRad` round it (0: on the +x side), with SAS as spawned. */
export function probeInOrbit(sim: SimContext, design: Blueprint, bodyId: string, altitudeM: number, phaseRad = 0, world: WorldState = emptyWorld()): { world: WorldState; vesselId: string } {
  const body = getBody(sim.bodies, bodyId);
  const radiusM = body.radiusM + altitudeM;
  const speedMS = Math.sqrt(body.mu / radiusM);
  const r = { x: radiusM * Math.cos(phaseRad), y: radiusM * Math.sin(phaseRad) };
  return spawnInFlight(world, design, bodyId, { r, v: { x: -speedMS * Math.sin(phaseRad), y: speedMS * Math.cos(phaseRad) } }, phaseRad + Math.PI / 2, sim, false);
}

export { spawnLanded, newCareer };
