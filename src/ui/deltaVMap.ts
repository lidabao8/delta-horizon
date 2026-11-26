import type { BudgetLeg } from '../sim/vessel/budget';
import { el } from './dom';
import { formatSpeed } from './format';

/**
 * The Δv map (Milestone UX): the Δv budget drawn as a chart, like the community charts for KSP. Cradle's surface to its orbit,
 * then a branch per destination with its legs (transfer, orbit, landing), each with the leg's Δv and the total from the pad.
 */
export function deltaVMapBranches(legs: readonly BudgetLeg[], bodyName: (id: string) => string): { title: string; steps: { name: string; legMS: number; totalMS: number }[] }[] {
  const pick = (ids: readonly string[]) => ids.flatMap((id) => legs.filter((leg) => leg.id === id)).map((leg) => ({ name: leg.name, legMS: leg.legMS, totalMS: leg.cumulativeMS }));
  const branches = [{ title: bodyName('lumen'), steps: pick(['lumenFlyby', 'lumenOrbit', 'lumenLanding']) }];
  for (const planet of ['ember', 'vesper', 'rust']) branches.push({ title: bodyName(planet), steps: pick([`${planet}Transfer`, `${planet}Orbit`, `${planet}Landing`]) });
  const home = legs.find((leg) => leg.id === 'return');
  if (home) branches[0]!.steps.push({ name: home.name, legMS: home.legMS, totalMS: NaN });
  return branches.filter((branch) => branch.steps.length > 0);
}

export function deltaVMapElement(legs: readonly BudgetLeg[], bodyName: (id: string) => string): HTMLElement {
  const root = el('div', 'dv-map');
  const orbit = legs.find((leg) => leg.id === 'cradleOrbit');
  if (orbit) {
    const trunk = el('div', 'dv-trunk');
    trunk.append(el('div', 'dv-step dv-home', `${bodyName('cradle')} surface`), el('div', 'dv-arrow', `+${formatSpeed(orbit.legMS)}`), el('div', 'dv-step', `${orbit.name} · ${formatSpeed(orbit.cumulativeMS)} from the pad`));
    root.append(trunk);
  }
  const branches = el('div', 'dv-branches');
  for (const branch of deltaVMapBranches(legs, bodyName)) {
    const column = el('div', 'dv-branch');
    column.append(el('div', 'dv-branch-title', branch.title));
    for (const step of branch.steps) {
      column.append(
        el('div', 'dv-arrow', `+${formatSpeed(step.legMS)}`),
        el('div', 'dv-step', Number.isFinite(step.totalMS) ? `${step.name} · ${formatSpeed(step.totalMS)}` : step.name),
      );
    }
    branches.append(column);
  }
  root.append(branches, el('div', 'dv-note', 'Hohmann transfers with no steering losses: allow 10 to 20% more. Vesper lands on its air and a parachute.'));
  return root;
}
