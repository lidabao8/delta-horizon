import type { Body } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import type { SituationBand } from '../data/careerSchema';
import type { FlightReadouts } from '../world/readouts';

/**
 * A place a vessel has been, as `body:band`, for example `lumen:landed`. Since Milestone KS these pay no science (science comes only
 * from experiments, `experiments.ts`); a vessel keeps them for sponsorship and the "return" milestones.
 */
export type SituationId = `${string}:${SituationBand}`;

export const situationId = (bodyId: string, band: SituationBand): SituationId => `${bodyId}:${band}`;

/**
 * The height that science bands are measured by: above the body's radius. A gas giant's readouts count from its floor, which lies
 * `floorDepthM` below its cloud tops (2026-12-13), so the floor depth is taken off to measure from the cloud tops, as its air is.
 */
export function bandHeightM(readouts: Pick<FlightReadouts, 'seaLevelAltitudeM'>, body: Body): number {
  return body.gasGiant ? readouts.seaLevelAltitudeM - body.gasGiant.floorDepthM : readouts.seaLevelAltitudeM;
}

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
  const heightM = bandHeightM(readouts, body);
  if (heightM < airTopM) return situationId(body.id, heightM < (bands.lowAirBelowM ?? airTopM) ? 'lowAir' : 'highAir');
  return situationId(body.id, heightM < bands.lowSpaceBelowM ? 'lowSpace' : 'highSpace');
}
