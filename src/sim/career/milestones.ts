import type { Body } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import type { MilestoneId } from '../data/careerSchema';
import type { FlightReadouts } from '../world/readouts';

/**
 * The milestones reached by flying, judged from the flown vessel's readouts.
 * The two "return" milestones are judged on recovery instead
 * (`returnMilestones`).
 */
export function flightMilestones(readouts: FlightReadouts, body: Body, homeBodyId: string, catalog: Catalog): MilestoneId[] {
  const reached: MilestoneId[] = [];
  const airTopM = body.atmosphere?.topAltitudeM ?? 0;
  const orbitAboveM = Math.max(airTopM, catalog.career.orbitMinPeriapsisM);
  const flying = !readouts.landed;
  const closedOrbitAbove = (minimumM: number): boolean =>
    flying &&
    readouts.apoapsisAltitudeM !== null &&
    readouts.periapsisAltitudeM !== null &&
    readouts.periapsisAltitudeM > minimumM &&
    readouts.apoapsisAltitudeM + body.radiusM < body.soiRadiusM;

  if (body.id === homeBodyId) {
    if (flying && readouts.altitudeM >= catalog.career.milestoneAltitudeM) reached.push('reach10km');
    if (flying && readouts.altitudeM >= airTopM) reached.push('reachSpace');
    if (closedOrbitAbove(orbitAboveM)) reached.push('orbit');
  } else if (body.id === 'lumen') {
    reached.push('lumenFlyby');
    if (closedOrbitAbove(orbitAboveM)) reached.push('lumenOrbit');
    if (readouts.landed) reached.push('lumenLanding');
  } else if (body.id === 'halcyon') {
    if (closedOrbitAbove(orbitAboveM)) reached.push('halcyonOrbit');
  } else if (body.id === 'pip') {
    reached.push('pipVisit');
  } else if (readouts.landed) {
    // The first landing on each world of the inner system (Milestone 11d).
    const landings: Readonly<Record<string, MilestoneId>> = { ember: 'emberLanding', vesper: 'vesperLanding', rust: 'rustLanding', flint: 'rustMoonLanding', ash: 'rustMoonLanding' };
    const landing = landings[body.id];
    if (landing) reached.push(landing);
  }
  return reached;
}

/**
 * The milestone reached by docking (Milestone 7b): two vessels docked in
 * flight around any body, judged from the flown vessel.
 */
export function dockingMilestones(vessel: { readonly docked: readonly unknown[] }, landed: boolean): MilestoneId[] {
  return vessel.docked.length > 0 && !landed ? ['firstDocking'] : [];
}

/** The milestones a recovered vessel earns, from the situations it carried home. */
export function returnMilestones(records: readonly string[], homeBodyId: string): MilestoneId[] {
  const reached: MilestoneId[] = [];
  if (records.some((id) => id === `${homeBodyId}:lowSpace` || id === `${homeBodyId}:highSpace`)) reached.push('returnFromSpace');
  // Coming home from Lumen means having stood on it, not just flown past.
  if (records.includes('lumen:landed')) reached.push('returnFromLumen');
  return reached;
}
