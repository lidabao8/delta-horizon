import type { Body } from '../sim/bodies/system';
import type { BudgetLeg } from '../sim/vessel/budget';
import { compactLagRate, schwarzschildRadiusM } from '../sim/math/gravDilation';
import { formatClock, formatDistance, formatSpeed } from './format';

/**
 * What the map's body panel says about a body (Milestone UX): its size, gravity, air, day and sphere of influence, and the Δv
 * budget from the pad at Cradle to orbit and to land there, where the budget has legs for it. Pure, for testing.
 */
export function bodyFacts(body: Body, legs: readonly BudgetLeg[]): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const gravity = body.mu / body.radiusM ** 2;
  rows.push({ label: 'Radius', value: formatDistance(body.radiusM) });
  rows.push({ label: 'Surface gravity', value: `${gravity.toFixed(2)} m/s² (${(gravity / 9.81).toFixed(2)} g)` });
  if (body.compact) rows.push(...compactFacts(body));
  if (body.isStar) return rows;
  rows.push({
    label: 'Air',
    value: body.atmosphere ? `${(body.atmosphere.seaLevelPressurePa / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kPa at the ground, up to ${formatDistance(body.atmosphere.topAltitudeM)}` : 'none',
  });
  if (body.rotationRateRadS !== 0) rows.push({ label: 'Day', value: formatClock((2 * Math.PI) / Math.abs(body.rotationRateRadS)) });
  rows.push({ label: 'Orbit speed, low', value: formatSpeed(Math.sqrt(body.mu / (body.radiusM + (body.atmosphere?.topAltitudeM ?? 10_000) + 10_000))) });
  if (Number.isFinite(body.soiRadiusM)) rows.push({ label: 'Sphere of influence', value: formatDistance(body.soiRadiusM) });
  const leg = (id: string) => legs.find((candidate) => candidate.id === id);
  const orbit = body.id === 'cradle' ? leg('cradleOrbit') : leg(`${body.id}Orbit`);
  const landing = body.id === 'cradle' ? undefined : leg(`${body.id}Landing`);
  if (orbit) rows.push({ label: 'Δv from the pad to orbit', value: formatSpeed(orbit.cumulativeMS) });
  if (landing) rows.push({ label: 'Δv from the pad to land', value: formatSpeed(landing.cumulativeMS) });
  return rows;
}

/**
 * Milestone T: what the panel adds for Lantern and the Maw. How slow a clock runs in a low circular orbit (at the surface for
 * Lantern, at 2 horizon radii for the Maw), what the beams or the horizon do, and that orbits here follow Newton's law
 * (no precession and no innermost stable orbit).
 */
function compactFacts(body: Body): { label: string; value: string }[] {
  const compact = body.compact!;
  const rs = schwarzschildRadiusM(body.mu);
  const rows: { label: string; value: string }[] = [];
  const r = compact.kind === 'blackHole' ? 2 * rs : body.radiusM;
  const rate = 1 - compactLagRate(r, Math.sqrt(body.mu / r), rs);
  if (compact.kind === 'neutronStar') {
    rows.push({ label: 'Kind', value: compact.pulsar ? 'Neutron star (pulsar)' : 'Neutron star' });
    if (compact.pulsar) {
      const turnS = (2 * Math.PI) / Math.abs(body.rotationRateRadS);
      rows.push({
        label: 'Beams',
        value: `2, ${compact.pulsar.beamHalfWidthDeg}° either side of the axis, one turn in ${formatClock(turnS)}; they heat every part, out to ${formatDistance(compact.pulsar.reachM)}`,
      });
    }
    rows.push({ label: 'Clock in a low orbit', value: `${((1 - rate) * 86_400).toFixed(0)} s slow each day` });
  } else {
    rows.push({ label: 'Kind', value: 'Black hole' });
    rows.push({ label: 'Event horizon', value: `${formatDistance(rs)}; a ship that crosses it is lost` });
    rows.push({ label: 'Clock at 2 horizon radii', value: `1 day aboard is ${(1 / rate).toFixed(2)} days at home` });
    rows.push({ label: 'Disk', value: 'drawn only: it gives no heat and no drag' });
  }
  rows.push({ label: 'Orbits', value: "Newton's law (no precession, no innermost stable orbit)" });
  return rows;
}
