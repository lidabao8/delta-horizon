import { RULE_PRESET_IDS, type RulesValues } from '../data/careerSchema';
import type { Catalog } from '../data/catalog';

/**
 * A game's rules (Milestone 8a): plain data in the world, chosen at creation
 * and never changed. `preset` says which preset they started from ('custom'
 * when the values were edited). Standard reproduces the game as it was before
 * rules existed, exactly (every multiplier 1).
 */
export interface GameRules extends RulesValues {
  readonly preset: (typeof RULE_PRESET_IDS)[number] | 'custom';
  /** Science mode: the tree without money (Milestone 8f). */
  readonly scienceMode: boolean;
  /** Sandbox cheats (Milestone UX), present only in a sandbox game that turns them on: tanks never drain; touchdowns never break the vessel. */
  readonly infinitePropellant?: true;
  readonly noCrashDamage?: true;
  /** Reliability (2026-11-30), chosen at creation, absent when off: the chance an engine fails to light when staged or switched on (0 to 0.5). */
  readonly ignitionFailureChance?: number;
  /** A lit engine shuts itself down at this rate per hour of burn, per engine (0 to 20). */
  readonly engineShutdownPerHour?: number;
  /** RCS is not available in this game: no thruster fires. */
  readonly rcsDisabled?: true;
  /**
   * Fusion tanks at launch (Milestone F, format 21), chosen at creation: true full, false empty. Absent: the mode's default,
   * full in Sandbox and empty in Science and Career.
   */
  readonly fusionTanksFull?: boolean;
}

/** Creation choices beyond the preset (the New game dialog's extras). */
export interface GameExtras {
  readonly partCostMult?: number;
  readonly scienceRewardMult?: number;
  readonly ignitionFailureChance?: number;
  readonly engineShutdownPerHour?: number;
  readonly noRcs?: boolean;
  /** Fusion tanks at launch (Milestone F): the mode's default, or always full or empty. */
  readonly fusionTanks?: 'default' | 'full' | 'empty';
  /** Sandbox cheats, ignored by a career or a science game. */
  readonly infinitePropellant?: boolean;
  readonly noCrashDamage?: boolean;
}

export const RULES_PRESETS = RULE_PRESET_IDS;

export const STANDARD_RULES: GameRules = {
  preset: 'standard',
  fundsRewardMult: 1,
  scienceRewardMult: 1,
  partCostMult: 1,
  startFundsMult: 1,
  revertAllowed: true,
  quickloadAllowed: true,
  heatMultiplier: 1,
  structureFailure: true,
  engineHeat: true,
  scienceMode: false,
};

/** The rules a preset fills in. */
export const rulesFor = (preset: (typeof RULE_PRESET_IDS)[number], catalog: Catalog, scienceMode = false): GameRules => ({
  preset,
  ...catalog.career.rulePresets[preset],
  scienceMode,
});
