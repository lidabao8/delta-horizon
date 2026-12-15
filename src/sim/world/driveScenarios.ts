import type { Blueprint } from '../data/blueprintSchema';
import { getBody } from '../bodies/system';
import { SPEED_OF_LIGHT_MS } from '../math/units';
import { blueprintFromStack } from '../vessel/blueprint';
import { staged } from '../vessel/deltaV';
import type { Scenario } from './scenarios';
import { spawnInFlight } from './spawn';
import { emptyWorld, type WorldState } from './state';

/**
 * Milestone I (I9): the "Interstellar drives" dev group. Every ship runs on real propellant; the machines it needs are switched on
 * and its radiators are out, so warping up shows the drive at work.
 */

const C = SPEED_OF_LIGHT_MS;
/** From Halcyon toward Cinder (Cinder sits at (3.2, 2.4)·10¹⁵ m from Halcyon). */
const TO_CINDER = { x: 0.8, y: 0.6 };
const CINDER_AT = { x: 3.2e15, y: 2.4e15 };

/** `count` radiators (rounded up to pairs) up the two sides of the named part, so the ship stays balanced. */
function radiators(count: number, on: readonly string[], perPart: number, firstM: number, stepM: number) {
  return Array.from({ length: 2 * Math.ceil(count / 2) }, (_, index) => {
    const pair = Math.floor(index / 2);
    return {
      id: `radiator-${index}`,
      partId: 'radiator',
      attachedTo: { instanceId: on[Math.min(on.length - 1, Math.floor(pair / perPart))]!, node: index % 2 === 0 ? ('left' as const) : ('right' as const), alongM: firstM + (pair % perPart) * stepM },
    };
  });
}

/** A ship with radiators out (as the blueprint lists them) and the named machines switched on. */
function ready(world: WorldState, blueprint: Blueprint, vesselIndex: number, machines: readonly string[]): WorldState {
  const panels = Object.fromEntries(blueprint.parts.filter((part) => part.partId === 'radiator').map((part) => [part.id, { out: true, atS: world.timeS - 1000 }]));
  return {
    ...world,
    vessels: world.vessels.map((vessel, index) =>
      index !== vesselIndex ? vessel : { ...vessel, panels, ...(machines.length > 0 ? { machines: Object.fromEntries(machines.map((id) => [id, true as const])) } : {}) },
    ),
  };
}

/** A fusion-powered drive ship: Whipple Shield L on the nose, a probe core, a plant on deuterium, and the drive part at the back. */
function poweredShip(name: string, drive: { id: string; partId: string }): Blueprint {
  const stack = blueprintFromStack(name, [
    { id: 'shield', partId: 'whipple-shield-large' },
    { id: 'core', partId: 'probe-core' },
    { id: 'pack', partId: 'battery-pack' },
    { id: 'plant', partId: 'fusion-power-plant' },
    { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
    drive,
  ]);
  // The plant's 25 MW of waste heat: 10 radiators of 3 MW.
  return { ...stack, parts: [...stack.parts, ...radiators(10, ['fuel'], 5, 0.8, 1.7)] };
}

const along = (distanceM: number, from = { x: 0, y: 0 }): { x: number; y: number } => ({ x: from.x + TO_CINDER.x * distanceM, y: from.y + TO_CINDER.y * distanceM });
const HEADING = Math.atan2(TO_CINDER.y, TO_CINDER.x);
const FULL = { fusionTanksStartFull: true } as const;

export function driveScenarios(): Scenario[] {
  return [
    {
      id: 'drive-ramjet',
      name: 'Ramjet at 3% of c',
      description:
        'A 143 t Bussard ramjet ship (Whipple Shield L on the nose, a Fusion Power Plant feeding the 2 MW scoop field, 10 radiators out) just outside Halcyon\'s sphere, going 3.5% of c toward Cinder with the ramjet switched on. Above 3% of c the scoop gathers enough gas to burn: warp up and watch it speed up with no propellant used, then the shield start to wear above 5% of c.',
      build: (sim) => {
        const blueprint = staged(poweredShip('Scoop', { id: 'ramjet', partId: 'bussard-ramjet' }), sim.catalog);
        const world = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: along(3e12), v: along(0.035 * C) }, HEADING, sim, false, FULL).world;
        return ready(world, blueprint, 0, ['plant', 'ramjet']);
      },
    },
    {
      id: 'drive-sail-probe',
      name: 'Sail probe and laser array',
      description:
        'A 1 GW Laser Array I station (four Fusion Power Plants, 34 radiators out) in a 2,000 km Cradle orbit, with a light-sail probe 20 km ahead of it in the same orbit. The array and its plants are switched on and the probe is flown: the light pushes it away from the station, out of Cradle\'s sphere and on toward the stars, while it stays within the array\'s 2×10¹⁴ m range.',
      build: (sim) => {
        const cradle = getBody(sim.bodies, 'cradle');
        const radiusM = cradle.radiusM + 2_000_000;
        const circleMS = Math.sqrt(cradle.mu / radiusM);
        const stack = blueprintFromStack('Array Station', [
          { id: 'core', partId: 'probe-core' },
          { id: 'pack', partId: 'battery-pack' },
          { id: 'array', partId: 'laser-array-1' },
          { id: 'plant-0', partId: 'fusion-power-plant' },
          { id: 'plant-1', partId: 'fusion-power-plant' },
          { id: 'plant-2', partId: 'fusion-power-plant' },
          { id: 'plant-3', partId: 'fusion-power-plant' },
          { id: 'fuel-0', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
          { id: 'fuel-1', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
        ]);
        // Four plants' 100 MW of waste heat: 34 radiators of 3 MW, up both tanks.
        const station = staged({ ...stack, parts: [...stack.parts, ...radiators(34, ['fuel-0', 'fuel-1'], 9, 0.5, 1)] }, sim.catalog);
        let world = spawnInFlight(emptyWorld(), station, 'cradle', { r: { x: radiusM, y: 0 }, v: { x: 0, y: circleMS } }, Math.PI / 2, sim, false, FULL).world;
        world = ready(world, station, 0, ['array', 'plant-0', 'plant-1', 'plant-2', 'plant-3']);
        const probe = staged(
          blueprintFromStack('Sail Probe', [
            { id: 'sail', partId: 'light-sail-large' },
            { id: 'core', partId: 'interstellar-probe-core' },
          ]),
          sim.catalog,
        );
        const aheadRad = 20_000 / radiusM;
        const r = { x: radiusM * Math.cos(aheadRad), y: radiusM * Math.sin(aheadRad) };
        const v = { x: -circleMS * Math.sin(aheadRad), y: circleMS * Math.cos(aheadRad) };
        return spawnInFlight(world, probe, 'cradle', { r, v }, aheadRad, sim, false, FULL).world;
      },
    },
    {
      id: 'drive-magsail-brake',
      name: 'Magnetic sail braking into Cinder',
      description:
        'A 115 t magnetic-sail ship (Whipple Shield L, a Fusion Power Plant feeding the 1 MW coil, 10 radiators out) 5×10¹⁴ m short of Cinder at 10% of c, coil switched on. The field drags against the gas between the stars, up to 2 g where the gas is dense enough: warp up and watch the speed fall with no propellant used.',
      build: (sim) => {
        const blueprint = staged(poweredShip('Brake', { id: 'coil', partId: 'magnetic-sail-coil' }), sim.catalog);
        const world = spawnInFlight(emptyWorld(), blueprint, 'neighborhood', { r: along(-5e14, CINDER_AT), v: along(0.1 * C) }, HEADING, sim, false, FULL).world;
        return ready(world, blueprint, 0, ['plant', 'coil']);
      },
    },
    {
      id: 'drive-dust-pair',
      name: 'Dust at 20% of c',
      description:
        'Two probes side by side between the stars at 20% of c, coasting toward Cinder: one with a Whipple Shield on its nose, and the flown one bare. The dust wears whatever faces the motion: the shield\'s ablator goes slowly, while the bare probe\'s nose takes its dose and is lost after about 1.7 years (warp up; the warp stops when the dust is about to destroy it).',
      build: (sim) => {
        const shielded = staged(
          blueprintFromStack('Shielded Probe', [
            { id: 'shield', partId: 'whipple-shield' },
            { id: 'core', partId: 'probe-core' },
            { id: 'pack', partId: 'battery-pack' },
          ]),
          sim.catalog,
        );
        const bare = staged(blueprintFromStack('Bare Probe', [{ id: 'core', partId: 'probe-core' }, { id: 'pack', partId: 'battery-pack' }]), sim.catalog);
        const v = along(0.2 * C);
        const r = along(5e13);
        let world = spawnInFlight(emptyWorld(), shielded, 'neighborhood', { r: { x: r.x - 600 * TO_CINDER.y, y: r.y + 600 * TO_CINDER.x }, v }, HEADING, sim).world;
        world = spawnInFlight(world, bare, 'neighborhood', { r, v }, HEADING, sim).world;
        return world;
      },
    },
  ];
}
