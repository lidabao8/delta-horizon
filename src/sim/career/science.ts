import type { Body } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import type { SituationBand } from '../data/careerSchema';
import type { FlightReadouts } from '../world/readouts';

/** A place worth recording, as `body:band`, for example `lumen:landed`. */
export type SituationId = `${string}:${SituationBand}`;

export const situationId = (bodyId: string, band: SituationBand): SituationId => `${bodyId}:${band}`;

export function parseSituation(id: string): { bodyId: string; band: SituationBand } {
  const [bodyId, band] = id.split(':') as [string, SituationBand];
  return { bodyId, band };
}

/**
 * The situation a vessel is in, from its readouts, or null when it is in none
 * worth recording (standing on its home body). Air bands exist only below the
 * top of a body's atmosphere; space bands above it.
 */
export function situationOf(readouts: FlightReadouts, body: Body, homeBodyId: string, catalog: Catalog): SituationId | null {
  if (readouts.landed) return body.id === homeBodyId ? null : situationId(body.id, 'landed');
  const bands = catalog.career.science.bodies[body.id];
  if (!bands) return null;
  const airTopM = body.atmosphere?.topAltitudeM ?? 0;
  // Milestone LF: bands are measured from the body's radius, so hills do not move them.
  const heightM = readouts.seaLevelAltitudeM;
  if (heightM < airTopM) return situationId(body.id, heightM < (bands.lowAirBelowM ?? airTopM) ? 'lowAir' : 'highAir');
  return situationId(body.id, heightM < bands.lowSpaceBelowM ? 'lowSpace' : 'highSpace');
}

/** The full science value of a situation. */
export function situationValue(id: string, catalog: Catalog): number {
  const { bodyId, band } = parseSituation(id);
  const multiplier = catalog.career.science.bodies[bodyId]?.multiplier ?? 0;
  return catalog.career.science.bands[band] * multiplier;
}

/** The share paid when a situation is first recorded, and the share paid when it is brought home. */
export function scienceShares(id: string, catalog: Catalog): { transmitted: number; returned: number } {
  const value = situationValue(id, catalog);
  const transmitted = value * catalog.career.science.transmitFraction;
  return { transmitted, returned: value - transmitted };
}
