import type { Blueprint } from '../data/blueprintSchema';
import type { SimContext } from '../world/context';
import type { WorldState } from '../world/state';
import { designCost } from './costs';
import { allowed, lockedIssues, researchBlocker } from './tech';
import type { CareerState } from './state';

/** Why a design cannot be launched in this career. The UI puts it into words. */
export type LaunchRefusal =
  | { readonly kind: 'locked'; readonly issues: readonly string[] }
  | { readonly kind: 'tooHeavy'; readonly massKg: number; readonly limitKg: number }
  | { readonly kind: 'tooExpensive'; readonly costFunds: number; readonly funds: number };

/** The heaviest vessel the launchpad takes, or Infinity in Sandbox. */
export const launchMassLimitKg = (career: CareerState | null, sim: SimContext): number =>
  career ? (sim.catalog.career.launchpad[career.launchpadLevel]?.massLimitKg ?? Infinity) : Infinity;

export function launchRefusal(world: WorldState, blueprint: Blueprint, sim: SimContext): LaunchRefusal | null {
  const career = world.career;
  if (!career) return null;
  const issues = lockedIssues(blueprint, allowed(career, sim.catalog), sim.catalog);
  if (issues.length > 0) return { kind: 'locked', issues };
  const cost = designCost(blueprint, sim.catalog);
  const limitKg = launchMassLimitKg(career, sim);
  if (cost.massKg > limitKg) return { kind: 'tooHeavy', massKg: cost.massKg, limitKg };
  if (cost.totalFunds > career.funds) return { kind: 'tooExpensive', costFunds: cost.totalFunds, funds: career.funds };
  return null;
}

/** Pays for a launch. Call only when `launchRefusal` gave null. */
export function payForLaunch(world: WorldState, blueprint: Blueprint, sim: SimContext): WorldState {
  if (!world.career) return world;
  const cost = designCost(blueprint, sim.catalog).totalFunds;
  return { ...world, career: { ...world.career, funds: Math.max(0, world.career.funds - cost) } };
}

/** Researches a node if it can be; the world is unchanged otherwise. */
export function research(world: WorldState, nodeId: string, sim: SimContext): WorldState {
  const career = world.career;
  if (!career || researchBlocker(career, nodeId, sim.catalog) !== null) return world;
  const node = sim.catalog.tech.find((candidate) => candidate.id === nodeId)!;
  return {
    ...world,
    career: { ...career, science: career.science - node.costScience, researched: [...career.researched, node.id] },
  };
}

/** The next launchpad level and its price, or null at the top. */
export function nextLaunchpad(career: CareerState, sim: SimContext): { level: number; massLimitKg: number; costFunds: number } | null {
  const level = career.launchpadLevel + 1;
  const next = sim.catalog.career.launchpad[level];
  return next ? { level, ...next } : null;
}

/** Upgrades the launchpad if there is a next level and it can be afforded; the world is unchanged otherwise. */
export function upgradeLaunchpad(world: WorldState, sim: SimContext): WorldState {
  const career = world.career;
  if (!career) return world;
  const next = nextLaunchpad(career, sim);
  if (!next || next.costFunds > career.funds) return world;
  return { ...world, career: { ...career, funds: career.funds - next.costFunds, launchpadLevel: next.level } };
}
