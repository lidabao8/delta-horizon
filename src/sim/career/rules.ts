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
