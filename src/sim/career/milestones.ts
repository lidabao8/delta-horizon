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
    if (flying && readouts.seaLevelAltitudeM >= catalog.career.milestoneAltitudeM) reached.push('reach10km');
    if (flying && readouts.seaLevelAltitudeM >= airTopM) reached.push('reachSpace');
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

/**
 * The milestones of uncrewed craft (Milestone 9), judged from the flown vessel: a probe (every command part uncrewed) with charge, on a
 * closed orbit above the air, is a first satellite; any vessel with a relay radio that is linked home on such an orbit is a first relay.
 */
export function satelliteMilestones(
  facts: { readonly probe: boolean; readonly powered: boolean; readonly relay: boolean; readonly linked: boolean },
  readouts: FlightReadouts,
  body: Body,
  catalog: Catalog,
): MilestoneId[] {
  const airTopM = body.atmosphere?.topAltitudeM ?? 0;
  const above = Math.max(airTopM, catalog.career.orbitMinPeriapsisM);
  const inOrbit =
    !readouts.landed &&
    !body.isStar &&
    readouts.apoapsisAltitudeM !== null &&
    readouts.periapsisAltitudeM !== null &&
    readouts.periapsisAltitudeM > above &&
    readouts.apoapsisAltitudeM + body.radiusM < body.soiRadiusM;
  if (!inOrbit) return [];
  const reached: MilestoneId[] = [];
  if (facts.probe && facts.powered) reached.push('firstSatellite');
  if (facts.relay && facts.linked && facts.powered) reached.push('firstRelay');
  return reached;
}
