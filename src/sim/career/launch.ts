import type { Blueprint } from '../data/blueprintSchema';
import type { SimContext } from '../world/context';
import type { WorldState } from '../world/state';
import { spawnOnPad } from '../world/spawn';
import { designCost } from './costs';
import { allowed, lockedIssues, researchBlocker } from './tech';
import type { CareerState } from './state';

/** Why a design cannot be launched in this career. The UI puts it into words. */
export type LaunchRefusal =
  | { readonly kind: 'locked'; readonly issues: readonly string[] }
  | { readonly kind: 'tooHeavy'; readonly massKg: number; readonly limitKg: number }
  | { readonly kind: 'tooExpensive'; readonly costFunds: number; readonly funds: number };

/** The heaviest vessel the launchpad takes, or Infinity in Sandbox and in Science mode (where there is no pad to upgrade). */
export const launchMassLimitKg = (career: CareerState | null, sim: SimContext, scienceMode = false): number =>
  career && !scienceMode ? (sim.catalog.career.launchpad[career.launchpadLevel]?.massLimitKg ?? Infinity) : Infinity;

/** The least a launch can be paid from: the base floor, raised by each milestone reached. */
export function fundsFloor(career: CareerState, sim: SimContext): number {
  const floor = sim.catalog.career.fundsFloor;
  let value = floor.base;
  for (const id of career.milestones) value = Math.max(value, floor.afterMilestones[id as keyof typeof floor.afterMilestones] ?? 0);
  return value;
}

/** The funds a launch can draw on: the career's own, or the floor if that is more. */
export const launchFunds = (career: CareerState, sim: SimContext): number => Math.max(career.funds, fundsFloor(career, sim));

export function launchRefusal(world: WorldState, blueprint: Blueprint, sim: SimContext): LaunchRefusal | null {
  const career = world.career;
  if (!career) return null;
  const issues = lockedIssues(blueprint, allowed(career, sim.catalog), sim.catalog);
  if (issues.length > 0) return { kind: 'locked', issues };
  const cost = designCost(blueprint, sim.catalog, world.rules.partCostMult);
  const limitKg = launchMassLimitKg(career, sim, world.rules.scienceMode);
  if (cost.massKg > limitKg) return { kind: 'tooHeavy', massKg: cost.massKg, limitKg };
  const funds = launchFunds(career, sim);
  if (!world.rules.scienceMode && cost.totalFunds > funds) return { kind: 'tooExpensive', costFunds: cost.totalFunds, funds };
  return null;
}

/**
 * Pays for a launch. When the funds fall short, the programme covers only the
 * shortfall (up to the floor, which `launchRefusal` checks): the funds go to
 * zero and nothing of the grant is left over to spend elsewhere. Call only
 * when `launchRefusal` gave null.
 */
export function payForLaunch(world: WorldState, blueprint: Blueprint, sim: SimContext): WorldState {
  if (!world.career || world.rules.scienceMode) return world;
  const cost = designCost(blueprint, sim.catalog, world.rules.partCostMult).totalFunds;
  return { ...world, career: { ...world.career, funds: Math.max(0, world.career.funds - cost) } };
}

/**
 * Launches a design from the pad of `bodyId`: pays for it (topping up to the
 * funds floor if needed) and records how much of the cost the career paid
 * itself. In Sandbox it simply spawns. Call only when `launchRefusal` gave null.
 */
export function launchDesign(world: WorldState, blueprint: Blueprint, bodyId: string, sim: SimContext): WorldState {
  const paid = payForLaunch(world, blueprint, sim);
  const spawned = spawnOnPad(paid, blueprint, bodyId, sim);
  const career = world.career;
  if (!career) return spawned.world;
  const cost = designCost(blueprint, sim.catalog, world.rules.partCostMult).totalFunds;
  const fundedShare = world.rules.scienceMode ? 1 : cost > 0 ? Math.min(1, Math.max(0, career.funds / cost)) : 1;
  return {
    ...spawned.world,
    vessels: spawned.world.vessels.map((vessel) => (vessel.id === spawned.vesselId ? { ...vessel, fundedShare } : vessel)),
  };
}

/**
 * Launches a lent design (2026-12-01: the guided first launch in a Career or Science game): it costs nothing and needs no
 * research, and since the career paid none of it, recovering it pays back no part of its cost (sponsorship and science
 * are earned as on any flight).
 */
export function launchLoaned(world: WorldState, blueprint: Blueprint, bodyId: string, sim: SimContext): WorldState {
  const spawned = spawnOnPad(world, blueprint, bodyId, sim);
  if (!world.career) return spawned.world;
  return {
    ...spawned.world,
    vessels: spawned.world.vessels.map((vessel) => (vessel.id === spawned.vesselId ? { ...vessel, fundedShare: 0 } : vessel)),
  };
}

/** Researches a node if it can be; the world is unchanged otherwise. */
export function research(world: WorldState, nodeId: string, sim: SimContext): WorldState {
  const career = world.career;
  if (!career || researchBlocker(career, nodeId, sim.catalog, world.rules.scienceMode) !== null) return world;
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
  if (!career || world.rules.scienceMode) return world;
  const next = nextLaunchpad(career, sim);
  if (!next || next.costFunds > career.funds) return world;
  return { ...world, career: { ...career, funds: career.funds - next.costFunds, launchpadLevel: next.level } };
}
