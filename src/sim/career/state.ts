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
  /** Experiments (`experiment@body:band[#region]`) whose transmitted share has been paid (Milestone 8d). */
  readonly experiments: readonly string[];
  /** Experiments whose returned share has been paid on a recovery. */
  readonly experimentsReturned: readonly string[];
  /** Bodies a flyby has been made of (Milestone 8c). */
  readonly flybys: readonly string[];
  /** Bodies whose sample-return bonus has been paid (Milestone 8d). */
  readonly sampleBonus: readonly string[];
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
    recorded: [],
    returned: [],
    experiments: [],
    experimentsReturned: [],
    flybys: [],
    sampleBonus: [],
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
