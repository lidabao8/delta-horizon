import type { Blueprint } from '../data/blueprintSchema';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import type { SimContext } from './context';

/**
 * Milestone A: the reference beam-core ship of `docs/milestone-a.md` section 3.2, built from the shipped parts. Top to bottom: a
 * capsule and a battery pack, four fission reactors (12 kW for the traps), two Penning Trap IIIs for the antimatter, sphere tanks
 * of deuterium with cryo-coolers enough to stop all boil-off, and the Beam-Core Drive. Radiators on the traps carry the drive's
 * and the reactors' waste heat. Equal masses of antimatter and deuterium, as the drive burns them.
 *
 * Sphere tanks (7% dry) stand in for the plan's Inflatable Spheres (2.5%), which have to be inflated in flight; the ship is a few
 * tonnes heavier for it.
 */
export const BEAM_CORE_SHIP = {
  /** Penning Trap III size: two of them (m). */
  trapDiameterM: 5,
  trapLengthM: 8.75,
  /** Deuterium sphere tanks of this diameter (m). */
  sphereCount: 19,
  sphereDiameterM: 6,
  reactors: 4,
} as const;

export function beamCoreShip(sim: SimContext, options: { readonly whipple?: boolean } = {}): Blueprint {
  const ship = BEAM_CORE_SHIP;
  const spheres = Array.from({ length: ship.sphereCount }, (_, index) => ({
    id: `sphere-${index}`,
    partId: 'sphere-tank',
    params: { diameterM: ship.sphereDiameterM, lengthM: ship.sphereDiameterM },
  }));
  const stack = staged(
    blueprintFromStack('Beam-Core Ship', [
      // Milestone I: the scenario's ship carries a Whipple Shield on its nose against the dust between the stars.
      ...(options.whipple ? [{ id: 'whipple', partId: 'whipple-shield' }] : []),
      { id: 'capsule', partId: 'capsule' },
      { id: 'pack', partId: 'battery-pack' },
      ...Array.from({ length: ship.reactors }, (_, index) => ({ id: `reactor-${index}`, partId: 'reactor' })),
      { id: 'trap-0', partId: 'penning-trap-3', params: { diameterM: ship.trapDiameterM, lengthM: ship.trapLengthM } },
      { id: 'trap-1', partId: 'penning-trap-3', params: { diameterM: ship.trapDiameterM, lengthM: ship.trapLengthM } },
      ...spheres,
      { id: 'engine', partId: 'beam-core-drive' },
    ]),
    sim.catalog,
  );
  const rejectW = sim.catalog.parts['radiator']?.radiator?.rejectW ?? Infinity;
  const wasteW = (sim.catalog.parts['beam-core-drive']?.engine?.fusion?.wasteW ?? 0) + ship.reactors * (sim.catalog.parts['reactor']?.reactor?.wasteW ?? 0);
  // An even count: radiators in mirrored pairs up the two traps' sides (four pairs to a trap at most), so the centre of mass stays
  // on the axis. A ship heavier on one side turns under thrust, and in burn warp's long steps SAS cannot hold it.
  const radiatorCount = 2 * Math.ceil(wasteW / rejectW / 2);
  const radiators = Array.from({ length: radiatorCount }, (_, index) => {
    const pair = Math.floor(index / 2);
    return {
      id: `radiator-${index}`,
      partId: 'radiator',
      attachedTo: { instanceId: `trap-${pair < 4 ? 0 : 1}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: 1 + (pair % 4) * 1.8 },
    };
  });
  // Cryo-coolers on the spheres, enough to cover every one (coolers cover whole tanks, pooled across the vessel).
  const coolerM3 = sim.catalog.parts['cryo-cooler']?.cryoCooler?.volumeM3 ?? Infinity;
  const sphereM3 = (Math.PI / 6) * ship.sphereDiameterM ** 3;
  // In pairs, one each side of a sphere, so the ship stays balanced about its axis.
  const pairs = Math.ceil((ship.sphereCount * sphereM3) / coolerM3 / 2);
  const coolers = Array.from({ length: 2 * pairs }, (_, index) => ({
    id: `cooler-${index}`,
    partId: 'cryo-cooler',
    attachedTo: { instanceId: `sphere-${Math.floor(index / 2)}`, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: ship.sphereDiameterM / 2 },
  }));
  return { ...stack, parts: [...stack.parts, ...radiators, ...coolers] };
}
