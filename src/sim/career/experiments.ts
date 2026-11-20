import { longitudeAt } from '../bodies/rotation';
import { getBody, type Body } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import type { PartDef } from '../data/partSchema';
import { vlen } from '../math/vec2';
import type { SimContext } from '../world/context';
import { vesselKinematics } from '../world/kinematics';
import { flightReadouts } from '../world/readouts';
import type { ExperimentResult, VesselState, WorldState } from '../world/state';
import { situationOf, situationValue } from './science';

/**
 * Experiments (Milestone 8d). An instrument works in the bands its part data
 * lists, and pays by where it is: the body, the band, and for landed, low-air
 * and low-space the region (a named arc of the surface). Each (instrument,
 * situation, region) pays once per game: 40% when it is run, 60% when the
 * result is brought home. A result is the key `instrument@body:band[#region]`.
 */

const REGIONAL_BANDS: readonly string[] = ['landed', 'lowAir', 'lowSpace'];

/** Where a vessel is as far as instruments care, or null when it is nowhere they can run (standing on its home body, or off the table). */
export interface Place {
  /** `body:band`, where band may also be `flyby`. */
  readonly situation: string;
  readonly band: string;
  readonly regionId: string | null;
}

/** The region of `body` that the body-fixed longitude `longitudeRad` lies in, if the body has regions. */
export function regionAt(body: Body, longitudeRad: number, catalog: Catalog): { id: string; name: string; multiplier: number } | null {
  const regions = catalog.career.science.bodies[body.id]?.regions;
  if (!regions) return null;
  const deg = (longitudeRad * 180) / Math.PI;
  for (const region of regions) {
    const width = region.toDeg - region.fromDeg;
    const into = (((deg - region.fromDeg) % 360) + 360) % 360;
    if (into < width) return region;
  }
  return null;
}

/** The place of a vessel at the world's time. A flyby is space around a body on a path that is not closed (energy not below zero). */
export function placeOf(vessel: VesselState, world: WorldState, sim: SimContext): Place | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const readouts = flightReadouts(vessel, world.timeS, sim);
  const base = situationOf(readouts, body, sim.bodies.rootId, sim.catalog);
  if (!base) return null;
  const band = base.split(':')[1]!;
  const kin = vesselKinematics(vessel, world.timeS, sim);
  const inSpace = band === 'lowSpace' || band === 'highSpace';
  const open = inSpace && vlen(kin.v) ** 2 / 2 - body.mu / vlen(kin.r) >= 0;
  if (open) return { situation: `${body.id}:flyby`, band: 'flyby', regionId: null };
  const region = REGIONAL_BANDS.includes(band) ? regionAt(body, longitudeAt(body, kin.r, world.timeS), sim.catalog) : null;
  return { situation: base, band, regionId: region?.id ?? null };
}

export const experimentKey = (partId: string, situation: string, regionId: string | null): string => `${partId}@${situation}${regionId ? `#${regionId}` : ''}`;

export function parseExperimentKey(key: string): { partId: string; situation: string; bodyId: string; band: string; regionId: string | null } {
  const [partId = '', rest = ''] = key.split('@');
  const [situation = '', regionId = null] = rest.split('#');
  const [bodyId = '', band = ''] = situation.split(':');
  return { partId, situation, bodyId, band, regionId };
}

/** The full science value of an experiment result: the band's value, the body's multiplier, the region's, and the instrument's. */
export function experimentValue(key: string, catalog: Catalog): number {
  const { partId, bodyId, band, regionId } = parseExperimentKey(key);
  const instrument = catalog.parts[partId]?.instrument;
  const bodyScience = catalog.career.science.bodies[bodyId];
  if (!instrument || !bodyScience) return 0;
  const bandValue = band === 'flyby' ? catalog.career.science.flyby * bodyScience.multiplier : situationValue(`${bodyId}:${band}`, catalog);
  const region = regionId ? bodyScience.regions?.find((candidate) => candidate.id === regionId) : undefined;
  return bandValue * instrument.value * (region?.multiplier ?? 1);
}

/** The shares paid when an experiment is run, and when its result is brought home. */
export function experimentShares(key: string, catalog: Catalog): { transmitted: number; returned: number } {
  const value = experimentValue(key, catalog);
  const transmitted = value * catalog.career.science.transmitFraction;
  return { transmitted, returned: value - transmitted };
}

export type ExperimentRefusal = 'notInstrument' | 'wrongPlace' | 'alreadyDone' | 'railsWarp';

/** Whether instrument part `def` can run here, and the key of the result. Pure: used by the command and by the HUD list. */
export function experimentAt(def: PartDef, place: Place | null): { key: string } | { refusal: ExperimentRefusal } {
  const instrument = def.instrument;
  if (!instrument) return { refusal: 'notInstrument' };
  if (!place || !instrument.bands.includes(place.band as never)) return { refusal: 'wrongPlace' };
  return { key: experimentKey(def.id, place.situation, instrument.regional ? place.regionId : null) };
}

/** The results a vessel carries, across its docked partners too (each partner's under its dock prefix). */
export const allResults = (vessel: Pick<VesselState, 'science' | 'docked'>): ExperimentResult[] => [
  ...vessel.science,
  ...vessel.docked.flatMap((dock) => allResults(dock.partner).map((result) => ({ ...result, partId: `${dock.dockId}/${result.partId}` }))),
];
