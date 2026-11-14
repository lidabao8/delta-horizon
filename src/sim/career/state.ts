import type { Catalog } from '../data/catalog';

/**
 * A career's progress. Plain data, saved with the world. A Sandbox game has
 * none (`world.career` is null): everything is unlocked and nothing costs.
 */
export interface CareerState {
  readonly funds: number;
  readonly science: number;
  /** Tech nodes researched, including the starting node. */
  readonly researched: readonly string[];
  /** Milestones reached, each paid once. */
  readonly milestones: readonly string[];
  /** Situations recorded somewhere, whose transmitted share has been paid. */
  readonly recorded: readonly string[];
  /** Situations brought home on a recovered vessel, whose returned share has been paid. */
  readonly returned: readonly string[];
  /** Index into the launchpad levels in `data/career.json`. */
  readonly launchpadLevel: number;
}

/** A new career: the starting funds, the free starting node, the first launchpad. */
export function newCareer(catalog: Catalog): CareerState {
  const start = catalog.tech.find((node) => node.requires.length === 0 && node.costScience === 0)!;
  return {
    funds: catalog.career.startFunds,
    science: 0,
    researched: [start.id],
    milestones: [],
    recorded: [],
    returned: [],
    launchpadLevel: 0,
  };
}

/** Adds funds and science, never letting either go below zero. */
export const credit = (career: CareerState, funds: number, science: number): CareerState => ({
  ...career,
  funds: Math.max(0, career.funds + funds),
  science: Math.max(0, career.science + science),
});
