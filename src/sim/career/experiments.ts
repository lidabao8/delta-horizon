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
import { vesselAssembly } from '../vessel/merged';
import { transmitStatus, type TransmitStatus } from '../world/comms';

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
  const base = situationOf(readouts, body, sim.bodies.homeId, sim.catalog);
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

export type ExperimentRefusal = 'notInstrument' | 'wrongPlace' | 'alreadyDone' | 'railsWarp' | 'noLink' | 'noPower';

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

/** One instrument on the flown vessel, as the experiments panel lists it. */
export interface InstrumentRow {
  readonly partId: string;
  readonly name: string;
  /** `ready`: run it now; `done`: this vessel already holds that result; the others say why not. */
  readonly status: 'ready' | 'done' | 'wrongPlace' | 'railsWarp';
  /** The science a run here is worth in full (0 when it has been counted before), for the list. */
  readonly worth: number;
  /** Where it would run, in words (region included), or null when nowhere. */
  readonly key: string | null;
  /** Whether a run now would be sent home (Milestone 9): `ok`, or what is missing (a link, charge). A career only; a Sandbox game sends freely. */
  readonly sending: TransmitStatus;
  /** The vessel already holds the result but it has not been sent: running it again sends it. */
  readonly stored: boolean;
}

export function instrumentRows(vessel: VesselState, world: WorldState, sim: SimContext, rails: boolean): InstrumentRow[] {
  const merged = vesselAssembly(vessel, sim.catalog);
  if (!merged.overlays) return [];
  const place = placeOf(vessel, world, sim);
  const held = allResults(vessel);
  const sending: TransmitStatus = world.career ? transmitStatus(world, vessel, sim) : 'ok';
  return merged.overlays
    .filter((part) => part.def.instrument)
    .map((part) => {
      const found = experimentAt(part.def, place);
      if ('refusal' in found) return { partId: part.instanceId, name: part.def.name, status: 'wrongPlace' as const, worth: 0, key: null, sending, stored: false };
      const holds = held.some((result) => result.partId === part.instanceId && result.key === found.key);
      const counted = world.career?.experiments.includes(found.key) ?? false;
      // A result held but never sent can be run again to send it; one already sent is done.
      const done = holds && (counted || !world.career);
      return {
        partId: part.instanceId,
        name: part.def.name,
        sending,
        stored: holds && !done,
        status: done ? ('done' as const) : rails ? ('railsWarp' as const) : ('ready' as const),
        // What a run is still worth to the career: all of it, or just the part waiting to come home, at the game's reward rate.
        worth: (counted ? (world.career!.experimentsReturned.includes(found.key) ? 0 : experimentShares(found.key, sim.catalog).returned) : experimentValue(found.key, sim.catalog)) * (world.career?.experiments ? world.rules.scienceRewardMult : 1),
        key: found.key,
      };
    });
}

/** Every experiment the game offers, with whether it is collected and what it is worth: the science list (Milestone 8e). */
export interface ScienceListRow {
  readonly key: string;
  readonly instrument: string;
  readonly where: string;
  readonly worth: number;
  readonly state: 'open' | 'run' | 'collected';
}

const BAND_WORDS: Readonly<Record<string, string>> = {
  landed: 'Landed',
  lowAir: 'Low in the air',
  highAir: 'High in the air',
  lowSpace: 'Low space',
  highSpace: 'High space',
  flyby: 'Flyby',
};

export function scienceList(career: { readonly experiments: readonly string[]; readonly experimentsReturned: readonly string[] }, catalog: Catalog, homeBodyId: string): ScienceListRow[] {
  const rows: ScienceListRow[] = [];
  for (const part of catalog.partList) {
    const instrument = part.instrument;
    if (!instrument) continue;
    for (const [bodyId, science] of Object.entries(catalog.career.science.bodies)) {
      const body = catalog.bodies[bodyId];
      if (!body) continue;
      for (const band of instrument.bands) {
        if (band === 'landed' && (bodyId === homeBodyId || body.star)) continue;
        if ((band === 'lowAir' || band === 'highAir') && !body.atmosphere) continue;
        const regions = instrument.regional && REGIONAL_BANDS.includes(band) ? (science.regions ?? []) : [];
        for (const region of regions.length > 0 ? regions : [null]) {
          const key = experimentKey(part.id, `${bodyId}:${band}`, region?.id ?? null);
          rows.push({
            key,
            instrument: part.name,
            where: `${BAND_WORDS[band] ?? band} ${body.name}${region ? `, ${region.name}` : ''}`,
            worth: experimentValue(key, catalog),
            state: career.experimentsReturned.includes(key) ? 'collected' : career.experiments.includes(key) ? 'run' : 'open',
          });
        }
      }
    }
  }
  return rows;
}
