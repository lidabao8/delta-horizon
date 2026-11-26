import type { Body } from '../sim/bodies/system';
import type { BudgetLeg } from '../sim/vessel/budget';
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
