import type { Blueprint } from '../data/blueprintSchema';
import type { Catalog } from '../data/catalog';
import { SAS_MODES, type SasMode } from '../flight/sas';
import { assemble, massParts } from '../vessel/assemble';
import type { MilestoneId } from '../data/careerSchema';
import type { CareerState } from './state';

/** Milestone names, for the reasons research is not yet possible. */
export const MILESTONE_LABELS: Readonly<Record<MilestoneId, string>> = {
  reach10km: 'Reach 10 km',
  reachSpace: 'Reach space',
  orbit: 'First orbit',
  returnFromSpace: 'Return from space',
  lumenFlyby: 'Lumen flyby',
  lumenOrbit: 'Orbit Lumen',
  lumenLanding: 'Land on Lumen',
  returnFromLumen: 'Return from Lumen',
  firstDocking: 'First docking',
  halcyonOrbit: 'Orbit Halcyon',
  pipVisit: 'Reach Pip',
  emberLanding: 'Land on Ember',
  vesperLanding: 'Land on Vesper',
  rustLanding: 'Land on Rust',
  rustMoonLanding: 'Land on a moon of Rust',
  firstSatellite: 'First satellite',
  firstRelay: 'First relay',
};

/** What a game may use. In Sandbox (no career) everything is allowed. */
export interface Allowed {
  /** Part ids, or null for every part. */
  readonly parts: ReadonlySet<string> | null;
  readonly tankMaxDiameterM: number;
  readonly tankMaxLengthM: number;
  /** The lowest thrust limit an engine may be set to. */
  readonly minThrustLimit: number;
  readonly sasModes: readonly SasMode[];
  readonly maneuverNodes: boolean;
  /** The heaviest vessel the launchpad takes (2026-12-01: set by research); Infinity in Sandbox or with the last launchpad node. */
  readonly launchMassLimitKg: number;
  /** Milestone X (Stellar cartography): another star, or a world round one, may be the map target. Always true in Sandbox. */
  readonly starTargets: boolean;
  /** Relativistic navigation (2026-12-19): flip and burn to another star (the trip planner) and the HUD's ship clock. Always true in Sandbox. */
  readonly relativisticNavigation: boolean;
}

/** SAS modes that need no research: off and hold. */
const BASIC_SAS: readonly SasMode[] = ['off', 'hold'];
const ALL_SAS: readonly SasMode[] = SAS_MODES;

/**
 * Everything the researched nodes allow, combined. Sizes take the largest any
 * node gives; the thrust limit takes the lowest.
 */
export function allowed(career: CareerState | null, catalog: Catalog): Allowed {
  if (!career) {
    return { parts: null, tankMaxDiameterM: Infinity, tankMaxLengthM: Infinity, minThrustLimit: 0, sasModes: ALL_SAS, maneuverNodes: true, launchMassLimitKg: Infinity, starTargets: true, relativisticNavigation: true };
  }
  const parts = new Set<string>();
  const sas = new Set<SasMode>(BASIC_SAS);
  let tankMaxDiameterM = 0;
  let tankMaxLengthM = 0;
  let minThrustLimit = 1;
  let maneuverNodes = false;
  let launchMassLimitKg = 0;
  let starTargets = false;
  let relativisticNavigation = false;
  // Retired nodes (Milestone 12t) a career researched before they were merged away still unlock what they did.
  for (const node of [...catalog.tech, ...catalog.retiredTech]) {
    if (!career.researched.includes(node.id)) continue;
    const unlocks = node.unlocks;
    for (const part of unlocks.parts ?? []) parts.add(part);
    for (const mode of unlocks.sasModes ?? []) sas.add(mode);
    tankMaxDiameterM = Math.max(tankMaxDiameterM, unlocks.tankMaxDiameterM ?? 0);
    tankMaxLengthM = Math.max(tankMaxLengthM, unlocks.tankMaxLengthM ?? 0);
    minThrustLimit = Math.min(minThrustLimit, unlocks.minThrustLimit ?? 1);
    maneuverNodes ||= unlocks.maneuverNodes ?? false;
    starTargets ||= unlocks.starTargets ?? false;
    relativisticNavigation ||= unlocks.relativisticNavigation ?? false;
    launchMassLimitKg = Math.max(launchMassLimitKg, unlocks.unlimitedLaunchMass ? Infinity : (unlocks.launchMassLimitKg ?? 0));
  }
  return {
    parts,
    tankMaxDiameterM,
    tankMaxLengthM,
    minThrustLimit,
    sasModes: ALL_SAS.filter((mode) => sas.has(mode)),
    maneuverNodes,
    // A career whose research names no launchpad (an old save) is not refused: no limit.
    launchMassLimitKg: launchMassLimitKg > 0 ? launchMassLimitKg : Infinity,
    starTargets,
    relativisticNavigation,
  };
}

/**
 * The name of the research that unlocks each SAS mode needing one (the first
 * such node in the tree), for the HUD's locked icons. Off and hold need none.
 */
export function sasModeUnlocks(catalog: Catalog): Partial<Record<SasMode, string>> {
  const names: Partial<Record<SasMode, string>> = {};
  for (const node of catalog.tech) {
    for (const mode of node.unlocks.sasModes ?? []) names[mode] ??= node.name;
  }
  return names;
}

/**
 * Why a node cannot be researched now, or null if it can. `scienceMode`: a Science game is KSP's Science mode (Milestone KS),
 * where a node needs only the nodes before it and its science, not milestones.
 */
export function researchBlocker(career: CareerState, nodeId: string, catalog: Catalog, scienceMode = false): string | null {
  const node = catalog.tech.find((candidate) => candidate.id === nodeId);
  if (!node) return 'There is no such research.';
  if (career.researched.includes(node.id)) return 'Already researched.';
  const missing = node.requires.filter((id) => !career.researched.includes(id));
  if (missing.length > 0) {
    const names = missing.map((id) => catalog.tech.find((candidate) => candidate.id === id)?.name ?? id);
    return `Needs ${names.join(' and ')} first.`;
  }
  const unreached = scienceMode ? [] : (node.requiresMilestones ?? []).filter((id) => !career.milestones.includes(id));
  if (unreached.length > 0) return `Needs the milestone${unreached.length > 1 ? 's' : ''} ${unreached.map((id) => MILESTONE_LABELS[id]).join(' and ')} first.`;
  const anyOf = scienceMode ? [] : (node.requiresAnyMilestone ?? []);
  if (anyOf.length > 0 && !anyOf.some((id) => career.milestones.includes(id))) return `Needs one of the milestones ${anyOf.map((id) => MILESTONE_LABELS[id]).join(', ')} first.`;
  if (career.science < node.costScience) return `Needs ${node.costScience} science; you have ${Math.floor(career.science)}.`;
  return null;
}

/** The node that unlocks a part, for telling the player what to research. */
export const nodeUnlockingPart = (partId: string, catalog: Catalog): string | null =>
  catalog.tech.find((node) => node.unlocks.parts?.includes(partId))?.name ?? null;

const TOLERANCE = 1e-6;

/** What in a design is not allowed yet, in words. Empty when it may be launched. */
export function lockedIssues(blueprint: Blueprint, rules: Allowed, catalog: Catalog): string[] {
  const issues: string[] = [];
  for (const part of massParts(assemble(blueprint, catalog))) {
    const name = part.def.name;
    if (rules.parts && !rules.parts.has(part.def.id)) {
      const node = nodeUnlockingPart(part.def.id, catalog);
      issues.push(part.def.retired && !node ? `${name} is retired: it can no longer be built in a new career.` : `${name} is not researched yet${node ? ` (${node})` : ''}.`);
      continue;
    }
    if (part.def.tank) {
      if (part.diameterM > rules.tankMaxDiameterM + TOLERANCE) {
        issues.push(`Tanks wider than ${rules.tankMaxDiameterM} m need more research.`);
      }
      if (part.heightM > rules.tankMaxLengthM + TOLERANCE) {
        issues.push(`Tanks longer than ${rules.tankMaxLengthM} m need more research.`);
      }
    }
    // A resizable part (nose cone, stack decoupler, fairing...) wider than its catalog size needs the same research as a tank that
    // wide (2026-12-17: the message names the part, not always nose cones).
    if (part.def.resize && part.diameterM > part.def.diameterM + TOLERANCE && part.diameterM > rules.tankMaxDiameterM + TOLERANCE) {
      issues.push(`A ${part.def.name} wider than ${Math.max(rules.tankMaxDiameterM, part.def.diameterM)} m needs more research.`);
    }
    if (part.def.engine && part.thrustLimit < rules.minThrustLimit - TOLERANCE) {
      issues.push(`Thrust limits below ${Math.round(rules.minThrustLimit * 100)}% need more research.`);
    }
  }
  return [...new Set(issues)];
}

/**
 * The rules widened to allow every part of a lent design (2026-12-01: the guided first launch in a Career or Science game
 * flies the starter rocket, whatever has been researched): its parts, tanks as large as its own, and its engines' thrust limits.
 */
export function withLoan(rules: Allowed, blueprint: Blueprint, catalog: Catalog): Allowed {
  if (!rules.parts) return rules;
  const parts = new Set(rules.parts);
  let tankMaxDiameterM = rules.tankMaxDiameterM;
  let tankMaxLengthM = rules.tankMaxLengthM;
  let minThrustLimit = rules.minThrustLimit;
  for (const part of massParts(assemble(blueprint, catalog))) {
    parts.add(part.def.id);
    if (part.def.engine) minThrustLimit = Math.min(minThrustLimit, part.thrustLimit);
    if (part.def.tank) {
      tankMaxDiameterM = Math.max(tankMaxDiameterM, part.diameterM);
      tankMaxLengthM = Math.max(tankMaxLengthM, part.heightM);
    }
  }
  return { ...rules, parts, tankMaxDiameterM, tankMaxLengthM, minThrustLimit };
}
