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
  /**
   * Science collected per subject (`experiment@body:band[#region]`, Milestone KS), unscaled by the game's reward rate: what each
   * subject has paid so far, sent and brought home together. A subject never pays more than its cap.
   */
  readonly scienceCollected: Readonly<Record<string, number>>;
  /** Index into the launchpad levels in `data/career.json`. */
  readonly launchpadLevel: number;
}

/** A new career: the starting funds, the free starting node, the first launchpad. */
export function newCareer(catalog: Catalog, startFundsMult = 1): CareerState {
  const start = catalog.tech.find((node) => node.requires.length === 0 && node.costScience === 0)!;
  return {
    funds: catalog.career.startFunds * startFundsMult,
    science: 0,
    researched: [start.id],
    milestones: [],
    scienceCollected: {},
    launchpadLevel: 0,
  };
}

/** Adds funds and science, never letting either go below zero. */
export const credit = (career: CareerState, funds: number, science: number): CareerState => ({
  ...career,
  funds: Math.max(0, career.funds + funds),
  science: Math.max(0, career.science + science),
});

/**
 * A Science game's buildings are fully upgraded from the start (2026-12-01): there is no money to upgrade them with, so
 * the launchpad stands at its top level. Other careers are returned as they are. Applied to new Science games and to
 * Science games loaded from older saves.
 */
export function withScienceFacilities(career: CareerState, catalog: Catalog, scienceMode: boolean): CareerState {
  const top = catalog.career.launchpad.length - 1;
  return scienceMode && career.launchpadLevel !== top ? { ...career, launchpadLevel: top } : career;
}
