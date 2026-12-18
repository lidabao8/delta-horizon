import type { Blueprint } from '../../sim/data/blueprintSchema';
import { blueprintFromStack, type StackEntry } from '../../sim/vessel/blueprint';

/**
 * The main menu's ships (2026-12-18), one for each stage of the game, built from the shipped parts like the dev scenarios'
 * ships (`scenarios.ts`, `antimatterShips.ts`, `driveScenarios.ts`), shortened where a real one would be too long to frame.
 * Drawing only: none of these is ever flown.
 */

type Side = 'left' | 'right';

/** Parts on a tank's sides in mirrored pairs, `firstM` up it and `stepM` apart. */
function sidePairs(partId: string, on: string, pairs: number, firstM: number, stepM: number, prefix = partId): Blueprint['parts'][number][] {
  return Array.from({ length: pairs * 2 }, (_, index) => ({
    id: `${prefix}-${index}`,
    partId,
    attachedTo: { instanceId: on, node: (index % 2 === 0 ? 'left' : 'right') as Side, alongM: firstM + Math.floor(index / 2) * stepM },
  }));
}

function withSides(name: string, stack: readonly StackEntry[], sides: readonly Blueprint['parts'][number][]): Blueprint {
  const base = blueprintFromStack(name, stack);
  return { ...base, parts: [...base.parts, ...sides] };
}

/** Ids of every part of one kind, out (1): radiators and arrays drawn extended. */
export const allOut = (blueprint: Blueprint, ...partIds: string[]): Record<string, number> =>
  Object.fromEntries(blueprint.parts.filter((part) => partIds.includes(part.partId)).map((part) => [part.id, 1]));

/** A small Lumen lander: capsule, a short tank, the lander engine and four legs. */
export const lander = (): Blueprint =>
  withSides(
    'Menu lander',
    [
      { id: 'capsule', partId: 'capsule' },
      { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 } },
      { id: 'engine', partId: 'engine-l' },
    ],
    sidePairs('landing-leg', 'tank', 1, 0.15, 0, 'leg'),
  );

/** The fusion skimmer of the Tempest scenario: a scoop on the nose, deuterium and helium-3, a Fusion Drive, radiators out. */
export const fusionSkimmer = (): Blueprint =>
  withSides(
    'Menu skimmer',
    [
      { id: 'scoop', partId: 'atmo-scoop' },
      { id: 'capsule', partId: 'capsule' },
      { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 4 } },
      { id: 'he3', partId: 'cryo-tank', params: { diameterM: 2, lengthM: 3, fuel: 'helium3' } },
      { id: 'engine', partId: 'fusion-drive' },
    ],
    sidePairs('radiator', 'he3', 1, 1.5, 0),
  );

/** The Fusion Torch ship of the flip-and-burn scenario. */
export const torchRunner = (): Blueprint =>
  withSides(
    'Menu torch',
    [
      { id: 'capsule', partId: 'capsule' },
      { id: 'sphere', partId: 'sphere-tank', params: { diameterM: 6 } },
      { id: 'he3', partId: 'cryo-tank', params: { diameterM: 3.5, lengthM: 6, fuel: 'helium3' } },
      { id: 'engine', partId: 'fusion-torch' },
    ],
    sidePairs('radiator', 'he3', 2, 1.5, 2.4),
  );

/** A short beam-core ship (the reference ship of Milestone A with five spheres in place of nineteen). */
export const beamCore = (): Blueprint =>
  withSides(
    'Menu beam-core',
    [
      { id: 'whipple', partId: 'whipple-shield' },
      { id: 'capsule', partId: 'capsule' },
      { id: 'pack', partId: 'battery-pack' },
      { id: 'reactor-0', partId: 'reactor' },
      { id: 'reactor-1', partId: 'reactor' },
      { id: 'trap-0', partId: 'penning-trap-3', params: { diameterM: 5, lengthM: 8.75 } },
      { id: 'trap-1', partId: 'penning-trap-3', params: { diameterM: 5, lengthM: 8.75 } },
      ...Array.from({ length: 5 }, (_, index) => ({ id: `sphere-${index}`, partId: 'sphere-tank', params: { diameterM: 6, lengthM: 6 } })),
      { id: 'engine', partId: 'beam-core-drive' },
    ],
    [...sidePairs('radiator', 'trap-0', 4, 1, 1.8, 'rad-a'), ...sidePairs('radiator', 'trap-1', 4, 1, 1.8, 'rad-b')],
  );

/** A catalyzed-fusion ship with a Whipple Shield L, a power plant, an antimatter trap and droplet radiators. */
export const catalyzedShip = (): Blueprint =>
  withSides(
    'Menu catalyzed',
    [
      { id: 'shield', partId: 'whipple-shield-large' },
      { id: 'capsule', partId: 'capsule' },
      { id: 'plant', partId: 'fusion-power-plant' },
      { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
      { id: 'trap', partId: 'penning-trap-2' },
      { id: 'engine', partId: 'catalyzed-fusion-drive' },
    ],
    sidePairs('radiator', 'fuel', 4, 1, 2, 'rad'),
  );

/** The ramjet ship of the drive scenarios: a Bussard ramjet behind a fusion-powered core. */
export const ramjetShip = (): Blueprint =>
  withSides(
    'Menu ramjet',
    [
      { id: 'shield', partId: 'whipple-shield-large' },
      { id: 'core', partId: 'probe-core' },
      { id: 'pack', partId: 'battery-pack' },
      { id: 'plant', partId: 'fusion-power-plant' },
      { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 9.5 } },
      { id: 'ramjet', partId: 'bussard-ramjet' },
    ],
    sidePairs('radiator', 'fuel', 5, 0.8, 1.7, 'rad'),
  );

/** A magnetic-sail ship, as the drive scenarios brake with. */
export const magSailShip = (): Blueprint =>
  withSides(
    'Menu mag sail',
    [
      { id: 'shield', partId: 'whipple-shield-large' },
      { id: 'core', partId: 'probe-core' },
      { id: 'pack', partId: 'battery-pack' },
      { id: 'plant', partId: 'fusion-power-plant' },
      { id: 'fuel', partId: 'cryo-tank', params: { diameterM: 4, lengthM: 6 } },
      { id: 'coil', partId: 'magnetic-sail-coil' },
    ],
    sidePairs('radiator', 'fuel', 3, 0.8, 1.7, 'rad'),
  );
