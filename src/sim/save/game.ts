import type { GameRecords } from '../world/records';
import { z } from 'zod';
import type { Catalog } from '../data/catalog';
import { DataError, parseData } from '../data/errors';
import { MILESTONE_IDS } from '../data/careerSchema';
import { BLUEPRINT_FORMAT_VERSION, BlueprintSchema, upgradeBlueprint } from '../data/blueprintSchema';
import { stackIssues, stagingIssues } from '../vessel/blueprint';
import { activeEngine, autoStage } from '../vessel/staging';
import { assemble } from '../vessel/assemble';
import { withStoredPlaces } from '../vessel/placement';
import { sizePart } from '../vessel/sizing';
import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { dockRefusal, vesselAssembly } from '../vessel/merged';
import type { Tuning } from '../data/tuningSchema';
import { DOCK_SEPARATOR, type VesselState, type WorldState } from '../world/state';
import { WorldSchema } from './worldSchema';
import { experimentDefs, parseSubjectKey, subjectKey, subjectPayout, subjectValues, transmitShare } from '../career/experiments';

/**
 * The save format: the whole world, plus the two earlier worlds the revert
 * buttons go back to. Every change to what is saved bumps the version and
 * adds a step to `MIGRATIONS`, with a fixture of the old version kept in
 * `fixtures/` so that it goes on loading.
 */
export const SAVE_FORMAT_VERSION = 34;
const SAVE_KIND = 'delta-horizon-save';

/** What a save holds besides its envelope. */
export interface SaveContents {
  readonly world: WorldState;
  /** The world "revert to launch" restores, if a flight is in progress. */
  readonly revertToLaunch: WorldState | null;
  /** The world "revert to builder" restores, if the flight was launched from the builder. */
  readonly revertToBuilder: WorldState | null;
  /** The game's records (Milestone UX, format 16), kept beside the world; absent in older saves. */
  readonly records?: GameRecords;
}

/** A world as it is saved: the warp level by kind and factor in place of its index. */
export type SavedWorld = Omit<WorldState, 'warpIndex'> & { readonly warp: SavedWarp };

/** A save as written: the worlds keep the warp level as kind and factor. */
export interface SaveFile {
  readonly kind: typeof SAVE_KIND;
  readonly formatVersion: number;
  readonly world: SavedWorld;
  readonly revertToLaunch: SavedWorld | null;
  readonly revertToBuilder: SavedWorld | null;
}

/** A warp level by what it is, which stays the same when levels are added to the list. */
export interface SavedWarp {
  readonly kind: 'physics' | 'rails';
  readonly factor: number;
}

/** The warp levels of save format 6 and before, by index: the physics levels, then the rails levels. */
const VERSION_6_WARP_LEVELS: readonly SavedWarp[] = [
  { kind: 'physics', factor: 1 },
  { kind: 'physics', factor: 2 },
  { kind: 'physics', factor: 3 },
  { kind: 'physics', factor: 4 },
  { kind: 'rails', factor: 10 },
  { kind: 'rails', factor: 100 },
  { kind: 'rails', factor: 1000 },
  { kind: 'rails', factor: 10000 },
  { kind: 'rails', factor: 100000 },
];

/** The rails levels of the list: the ordinary ones, then the deep ones offered between the stars (Milestone N, format 27). */
const allRailsLevels = (tuning: Tuning): number[] => [...tuning.railsWarpLevels, ...tuning.deepSpaceWarpLevels];

/** The warp level a world is at, by kind and factor. A deep level (Milestone N) is a rails level. */
export function savedWarp(warpIndex: number, tuning: Tuning): SavedWarp {
  const physics = tuning.physicsWarpLevels.length;
  return warpIndex < physics
    ? { kind: 'physics', factor: tuning.physicsWarpLevels[warpIndex]! }
    : { kind: 'rails', factor: allRailsLevels(tuning)[warpIndex - physics]! };
}

/** The index of a saved warp level in the current list, or null if the list has no such level. */
export function warpIndexFor(warp: SavedWarp, tuning: Tuning): number | null {
  const index = (warp.kind === 'physics' ? tuning.physicsWarpLevels : allRailsLevels(tuning)).indexOf(warp.factor);
  if (index < 0) return null;
  return warp.kind === 'physics' ? index : tuning.physicsWarpLevels.length + index;
}

const toSaved = (world: WorldState, tuning: Tuning): SavedWorld => {
  // The step carried by warp in ship time (Milestone R) is not saved.
  const { warpIndex, crewStepCarry: _carry, ...rest } = world;
  return { ...rest, warp: savedWarp(warpIndex, tuning) };
};

/** Back to a world in memory; a level the list does not have is reported by `worldIssues` and loads as 1×. */
const fromSaved = (world: SavedWorld, tuning: Tuning): WorldState => ({
  // The fields in `WorldState`'s own order, so a loaded world serializes exactly as the one saved.
  timeS: world.timeS,
  vessels: world.vessels,
  activeVesselId: world.activeVesselId,
  nextVesselNumber: world.nextVesselNumber,
  warpIndex: warpIndexFor(world.warp, tuning) ?? 0,
  warpTarget: world.warpTarget,
  target: world.target,
  landedOn: world.landedOn,
  career: world.career,
  rules: world.rules,
  ...(world.flags ? { flags: world.flags } : {}),
});

const EnvelopeSchema = z.looseObject({
  kind: z.literal(SAVE_KIND, { error: 'this is not a Delta Horizon save' }),
  formatVersion: z.number().int().positive(),
});

const ContentsSchema = z.strictObject({
  kind: z.literal(SAVE_KIND),
  formatVersion: z.literal(SAVE_FORMAT_VERSION),
  world: WorldSchema,
  revertToLaunch: WorldSchema.nullable(),
  revertToBuilder: WorldSchema.nullable(),
  records: z
    .strictObject({
      highestM: z.record(z.string(), z.number().finite()),
      fastestMS: z.record(z.string(), z.number().finite()),
      farthestFromHomeM: z.number().finite(),
      longestFlightS: z.number().finite(),
      landings: z.record(z.string(), z.number().int().nonnegative()),
      /** Fastest trip from launch into each gas giant's sphere of influence (s) (Milestone F, format 21); absent in older saves. */
      fastestTripS: z.record(z.string(), z.number().finite().positive()).optional(),
      /** Milestone A (format 29): antimatter made (kg), when it first passed 1 ng, 1 g and 1 t, the first star trip. */
      antimatterMadeKg: z.number().finite().nonnegative().optional(),
      firstAntimatterS: z.strictObject({ ng: z.number().finite().optional(), g: z.number().finite().optional(), t: z.number().finite().optional() }).optional(),
      firstStarTrip: z.strictObject({ starId: z.string().min(1), shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      /** Milestone I (format 30): the first ramjet and the first sail trips to another star. */
      firstRamjetTrip: z.strictObject({ starId: z.string().min(1), shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      firstSailTrip: z.strictObject({ starId: z.string().min(1), shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      /** Milestone T (format 31): the first visits to the Twins, Lantern and the Maw, the closest to the Maw, the largest clock gap. */
      firstTwins: z.strictObject({ shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      firstLantern: z.strictObject({ shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      firstMaw: z.strictObject({ shipS: z.number().finite().positive(), homeS: z.number().finite().positive() }).optional(),
      closestMawRatio: z.number().finite().positive().optional(),
      largestClockGapS: z.number().finite().nonnegative().optional(),
    })
    .optional(),
});

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Applies `change` to each world in a save: the current one and the two revert points. */
const eachWorld = (file: Raw, change: (world: Raw) => Raw): Raw => ({
  ...file,
  world: isRecord(file['world']) ? change(file['world']) : file['world'],
  revertToLaunch: isRecord(file['revertToLaunch']) ? change(file['revertToLaunch']) : (file['revertToLaunch'] ?? null),
  revertToBuilder: isRecord(file['revertToBuilder']) ? change(file['revertToBuilder']) : (file['revertToBuilder'] ?? null),
});

/**
 * Version 6 (Milestone 3) stores staging on the parts. Each vessel's
 * blueprint becomes format 2 and gets the automatic stage numbers of what is
 * left of it; `engineIgnited` becomes `nextStage`: past the stage of the
 * engine at the bottom if it was lit, and past the parachutes' stage if they
 * are no longer stowed. Debris gets 0. Legs are out. A blueprint that cannot
 * be read is left alone, so the full validation afterwards reports it.
 */
function migrateVesselTo6(vessel: Raw, catalog: Catalog): Raw {
  const { engineIgnited, ...rest } = vessel;
  const base: Raw = { ...rest, nextStage: 0, legs: { deployed: true, changedAtS: null } };
  if (!isRecord(vessel['blueprint'])) return base;
  const parsed = BlueprintSchema.safeParse({ ...vessel['blueprint'], formatVersion: BLUEPRINT_FORMAT_VERSION });
  // Saves of this age hold format 4 blueprints (sizes as they were); the step to version 17 scales them.
  if (!parsed.success || stackIssues(parsed.data, catalog).length > 0) {
    return { ...base, blueprint: { ...vessel['blueprint'], formatVersion: 4 } };
  }
  const blueprint = { ...autoStage(parsed.data, catalog), formatVersion: 4 } as unknown as typeof parsed.data;
  if (vessel['isDebris'] === true) return { ...base, blueprint };
  const stageOf = (id: string) => blueprint.parts.find((part) => part.id === id)?.stage ?? -1;
  let nextStage = 0;
  const engine = activeEngine(assemble(blueprint, catalog));
  if (engineIgnited === true && engine) nextStage = stageOf(engine.instanceId) + 1;
  const parachute = vessel['parachute'];
  if (isRecord(parachute) && parachute['status'] !== 'stowed') {
    for (const part of blueprint.parts) {
      if (catalog.parts[part.partId]?.parachute) nextStage = Math.max(nextStage, stageOf(part.id) + 1);
    }
  }
  return { ...base, blueprint, nextStage };
}

/**
 * Version 8 (Milestone 7): a vessel's one maneuver node becomes a list, each
 * node naming the body it is planned around, with no change of sphere ahead
 * of it (as every node was until then); the RCS input starts at rest. A node
 * that cannot be read is passed on, so the validation afterwards reports it.
 */
function migrateVesselTo8(vessel: Raw): Raw {
  const { node, ...rest } = vessel;
  const nodes = node === null || node === undefined ? [] : [isRecord(node) ? { ...node, bodyId: vessel['bodyId'], spheresAhead: 0 } : node];
  return { ...rest, translate: { along: 0, across: 0 }, nodes };
}

/** Each entry upgrades a save from the version of its key to the next one. */
const MIGRATIONS: Readonly<Record<number, (file: Raw, catalog: Catalog) => Raw>> = {
  // Version 1 had no record of first landings, no maneuver nodes, and held only the current world.
  1: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      landedOn: world['landedOn'] ?? [],
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, node: vessel['node'] ?? null } : vessel))
        : world['vessels'],
    })),
  // Version 3 added the armed parachute. Nothing in a version 2 save needs to change.
  2: (file) => file,
  // Version 4 added careers: games saved before it are Sandbox games, and no vessel carries science yet.
  3: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      career: world['career'] ?? null,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, records: vessel['records'] ?? [] } : vessel))
        : world['vessels'],
    })),
  // Version 5 records how much of each vessel's launch was paid from the career's own funds; before it, all of it was.
  4: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, fundedShare: vessel['fundedShare'] ?? 1 } : vessel))
        : world['vessels'],
    })),
  5: (file, catalog) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo6(vessel, catalog) : vessel))
        : world['vessels'],
    })),
  // Version 7 (Milestone 4) saves the warp level as kind and factor, read through version 6's list of levels, and adds the "warp to" target.
  6: (file) =>
    eachWorld(file, (world) => {
      // The step carried by warp in ship time (Milestone R) is not saved.
  const { warpIndex, crewStepCarry: _carry, ...rest } = world;
      const level = typeof warpIndex === 'number' ? VERSION_6_WARP_LEVELS[warpIndex] : undefined;
      // An index outside the old list is passed on as it was, so the validation afterwards reports it.
      return { ...rest, warp: level ?? warpIndex, warpTarget: null };
    }),
  // Version 8 (Milestone 7) adds the target, the RCS input and the list of maneuver nodes; and the 10× rails
  // level is gone (user decision, 2026-11-15), so a world saved at it loads at 100× rails, the slowest there is.
  7: (file) =>
    eachWorld(file, (world) => {
      const warp = world['warp'];
      const wasTenTimes = isRecord(warp) && warp['kind'] === 'rails' && warp['factor'] === 10;
      return {
        ...world,
        warp: wasTenTimes ? { kind: 'rails', factor: 100 } : warp,
        target: null,
        vessels: Array.isArray(world['vessels'])
          ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo8(vessel) : vessel))
          : world['vessels'],
      };
    }),
  // Version 9 (Milestone 7b) adds docked partners and the control part: nothing is docked, each vessel is controlled from its own capsule.
  8: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels'])
        ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? { ...vessel, docked: [], controlPartId: null } : vessel))
        : world['vessels'],
    })),
  // Version 10 (Milestone 7b) gives each dock its lead (the partner itself, as every dock was made) and each vessel
  // and partner a list of switched-off engines (none).
  9: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo10(vessel) : vessel)) : world['vessels'],
    })),
  // Version 11 (Milestone 5b): blueprints are format 3 (any main part may hang from the side of a tank or capsule). Nothing else changes.
  10: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo11(vessel) : vessel)) : world['vessels'],
    })),
  // Version 12 (Milestone SFS): blueprints are format 4: every part has a `place`, written from what the stacking rules made of the design.
  11: (file, catalog) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo12(vessel, catalog) : vessel)) : world['vessels'],
    })),
  // Version 13 (Milestone 8a): the game's rules (Standard for every old game), the career's experiment lists, and the science a vessel carries.
  12: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      rules: world['rules'] ?? { preset: 'standard', fundsRewardMult: 1, scienceRewardMult: 1, partCostMult: 1, startFundsMult: 1, revertAllowed: true, quickloadAllowed: true, scienceMode: false },
      career: isRecord(world['career'])
        ? { experiments: [], experimentsReturned: [], flybys: [], sampleBonus: [], ...world['career'] }
        : (world['career'] ?? null),
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo13(vessel) : vessel)) : world['vessels'],
    })),
  // Version 14 (Milestone 10): the rules gain a heat multiplier (1) and the structure switch (on); a vessel may carry heat (absent when cold).
  13: (file) =>
    eachWorld(file, (world) => ({
      ...world,
      rules: isRecord(world['rules']) ? { heatMultiplier: 1, structureFailure: true, engineHeat: true, ...world['rules'] } : world['rules'],
    })),
  // Version 15 (Milestone 9): a vessel may carry charge (absent when its batteries are full, as every vessel's were). Nothing to add.
  14: (file) => file,
  // Version 16 (Milestone UX): optional sandbox cheats in the rules, planted flags, a vessel's lights, records beside the world. All
  // absent in older saves, which mean none, off and empty. Nothing to add.
  15: (file) => file,
  // Version 17 (2026-11-30): every part is 0.8 of its size, so each vessel's blueprint (and each docked partner's) is rewritten in format 5.
  16: (file) => eachWorld(file, (world) => ({ ...world, vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo17(vessel) : vessel)) : world['vessels'] })),
  // Version 18 (Milestone KS, KSP-style science): the career's experiment lists and situation lists become science collected per
  // subject; results on board are renamed to their subjects; flyby results, which no longer exist, are dropped.
  17: (file, catalog) =>
    eachWorld(file, (world) => ({
      ...world,
      career: isRecord(world['career']) ? migrateCareerTo18(world['career'], catalog) : (world['career'] ?? null),
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? migrateVesselTo18(vessel, catalog) : vessel)) : world['vessels'],
    })),
  // Version 18's tree started at "basics" (Engine A, tanks to 9.5 m). 2026-12-01: a solid-motor "start" node comes first and
  // "basics" became Liquid engines (tanks to 2.5 m). A career gets "start", and one that had "basics" keeps its long tanks through
  // the retired node "liquidBasics".
  18: (file) =>
    eachWorld(file, (world) => {
      const career = world['career'];
      if (!isRecord(career) || !Array.isArray(career['researched'])) return world;
      const researched = career['researched'].filter((id: unknown): id is string => typeof id === 'string');
      const next = [...(researched.includes('start') ? [] : ['start']), ...researched, ...(researched.includes('basics') && !researched.includes('liquidBasics') ? ['liquidBasics'] : [])];
      return { ...world, career: { ...career, researched: next } };
    }),
  // Version 19's tanks held propellant at 1953 kg/m³ (solids 3320); 2026-12-01 they hold the real 1000 (solids 1700). A vessel in
  // flight keeps what it carried only up to its tanks' new capacity, so no tank is fuller than full.
  19: (file, catalog) =>
    eachWorld(file, (world) => ({
      ...world,
      vessels: Array.isArray(world['vessels']) ? world['vessels'].map((vessel: unknown) => (isRecord(vessel) ? clampPropellant(vessel, catalog) : vessel)) : world['vessels'],
    })),
  // Version 21 (Milestone F): a vessel's fusion engine states, the fastest trips to the gas giants among the records, and the
  // "fusion tanks start" rule. All optional, and absent in older saves, which mean cold engines, no trips and the mode's default.
  20: (file) => file,
  // Version 22 (2026-12-05): a vessel's burn program. Optional, and absent in older saves, which means none.
  21: (file) => file,
  // Version 23 (2026-12-05): the flip and burn program (a body, an optional cruise speed, whether it coasts). Older saves have none.
  22: (file) => file,
  // Version 24 (2026-12-12): a landed vessel's `tiltRad`, the tilt it touched down with. Optional, and absent in older saves, which
  // means upright, as every landed vessel stood before.
  23: (file) => file,
  // Version 25 (2026-12-12): a landed vessel's `heightM`, the height it came to rest at, so landing no longer moves it. Optional,
  // and absent in older saves, which means standing where it was placed before.
  24: (file) => file,
  // Version 26 (2026-12-13): a landed vessel's `r` and `v`, its physics state while its physics still runs (landed is only a label).
  // Optional, and absent in older saves, which means pinned to the ground at its landed fields, as every landed vessel stood before.
  25: (file) => file,
  // Version 27 (Milestone N, 2026-12-13): a vessel may be in the Neighborhood (the space between the stars) or in Cinder's system,
  // and the warp may be a deep level (10⁷× or 10⁸×, saved as rails). Nothing an older save holds changes.
  26: (file) => file,
  // Version 28 (Milestone R, 2026-12-14): a vessel's `clockLagS`, how far its own clock is behind home time. Optional, and absent
  // in older saves, which means 0: no vessel could go fast enough for its clock to fall behind before.
  27: (file) => file,
  // Version 29 (Milestone A, 2026-12-15): a vessel's `machines` (rings, power plants and antimatter reactors switched on) and the
  // antimatter records. Optional, and absent in older saves, which means everything off and nothing made. Traps' contents ride in
  // `propellant`, and a plant's fuel in its part's params, which older saves already carry.
  28: (file) => file,
  // Version 30 (Milestone I, 2026-12-15): a vessel's `dust` (shield ablator used, front-part dose, path flown through dust) and
  // `laserLit`, and the first ramjet and sail trips among the records. Optional, and absent in older saves, which means no dust
  // met, no beam lighting the sails and no such trips: nothing could meet dust or fly a sail before.
  29: (file) => file,
  // Version 31 (Milestone T, 2026-12-15): the first visits to the Twins, Lantern and the Maw, the closest approach to the Maw and
  // the largest clock gap among the records. Optional, and absent in older saves, which means none: none of these places existed.
  30: (file) => file,
  // Version 32 (Milestone X, 2026-12-15): the Fusion node split into four (Fusion drives keeps the id `fusion`; Fusion reactors,
  // Droplet radiators and Zero boil-off cryo are new) and star targets need Stellar cartography. A career that researched `fusion`
  // gets the three new Fusion era nodes and Stellar cartography, so it keeps every part it had (the Cryo-Cooler, the Fusion Power
  // Plant) and can still choose another star as its target. Nothing else changes.
  31: (file) =>
    eachWorld(file, (world) => {
      const career = world['career'];
      if (!isRecord(career) || !Array.isArray(career['researched'])) return world;
      const researched = career['researched'].filter((id: unknown): id is string => typeof id === 'string');
      if (!researched.includes('fusion')) return world;
      const added = FUSION_SPLIT_GRANTS.filter((id) => !researched.includes(id));
      return added.length === 0 ? world : { ...world, career: { ...career, researched: [...researched, ...added] } };
    }),
  // Version 33 (2026-12-17): a vessel's burn program may be a flight plan (`kind: 'plan'`, its steps and where it is in them).
  // Older saves cannot hold one, so they load unchanged.
  32: (file) => file,
  // Version 34 (2026-12-17): a flight plan may hold a node step (a burn placed on the map: prograde and radial Δv). A format 33
  // plan has none, so it loads unchanged.
  33: (file) => file,
};

/** Milestone X: what a career that researched the old single Fusion node gets in format 32. */
export const FUSION_SPLIT_GRANTS: readonly string[] = ['fusion-reactors', 'droplet-radiators', 'zero-boiloff-cryo', 'stellar-cartography'];

/** Each tank's capacity (kg) of a raw vessel and its docked partners, by the key its propellant is stored under. */
function tankCapacities(vessel: Raw, catalog: Catalog, prefix: string, out: Map<string, number>): void {
  const blueprint = vessel['blueprint'];
  if (isRecord(blueprint) && Array.isArray(blueprint['parts'])) {
    for (const part of blueprint['parts']) {
      if (!isRecord(part) || typeof part['id'] !== 'string' || typeof part['partId'] !== 'string' || !catalog.parts[part['partId']]?.tank) continue;
      out.set(prefix + part['id'], sizePart(part as unknown as PartInstance, blueprint as unknown as Blueprint, catalog).propellantCapacityKg);
    }
  }
  if (Array.isArray(vessel['docked'])) {
    for (const dock of vessel['docked']) {
      if (isRecord(dock) && typeof dock['dockId'] === 'string' && isRecord(dock['partner'])) tankCapacities(dock['partner'], catalog, `${prefix}${dock['dockId']}${DOCK_SEPARATOR}`, out);
    }
  }
}

/** A raw vessel with every tank's propellant at most its capacity. */
function clampPropellant(vessel: Raw, catalog: Catalog): Raw {
  if (!isRecord(vessel['propellant'])) return vessel;
  const capacity = new Map<string, number>();
  tankCapacities(vessel, catalog, '', capacity);
  const propellant: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(vessel['propellant'])) {
    const cap = capacity.get(key);
    propellant[key] = typeof value === 'number' && cap !== undefined ? Math.min(value, cap) : value;
  }
  return { ...vessel, propellant };
}

/**
 * An old result key (`partId@body:band[#region]`, Milestone 8d) as a subject of the KSP-style science (Milestone KS), or null
 * when it no longer pays (a flyby, a band the experiment no longer has there). The region stays only where the experiment is
 * biome-dependent in that band.
 */
export function subjectFromOldKey(key: string, catalog: Catalog): string | null {
  const { experimentId: oldId, bodyId, band, regionId } = parseSubjectKey(key);
  // Old keys began with the instrument's part id; the subject is named by the experiment the part carries.
  const experimentId = catalog.parts[oldId]?.instrument?.id ?? oldId;
  const experiment = experimentDefs(catalog).get(experimentId);
  if (!experiment || band === 'flyby' || !experiment.bands.includes(band as never)) return null;
  const situation = `${bodyId}:${band}`;
  const subject = subjectKey(experimentId, situation, experiment.biomeBands.includes(band as never) ? regionId : null);
  return subjectValues(subject, catalog).cap > 0 ? subject : null;
}

/**
 * The career at format 18: what the old lists said was paid becomes science collected, at today's values. A result brought home
 * counts as one return; one only sent as one sending. The science in the bank is kept; the old automatic situation science is
 * simply no longer tracked.
 */
function migrateCareerTo18(career: Raw, catalog: Catalog): Raw {
  const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
  const returned = new Set(strings(career['experimentsReturned']));
  const collected: Record<string, number> = isRecord(career['scienceCollected']) ? { ...(career['scienceCollected'] as Record<string, number>) } : {};
  for (const key of new Set([...strings(career['experiments']), ...returned])) {
    const subject = subjectFromOldKey(key, catalog);
    if (!subject) continue;
    const scalar = returned.has(key) ? 1 : transmitShare(subject, catalog);
    collected[subject] = (collected[subject] ?? 0) + subjectPayout(subject, collected[subject] ?? 0, catalog, scalar);
  }
  const { recorded: _a, returned: _b, experiments: _c, experimentsReturned: _d, flybys: _e, sampleBonus: _f, ...rest } = career;
  return { ...rest, scienceCollected: collected };
}

/** A vessel (or docked partner) at format 18: its results renamed to their subjects; ones that no longer pay dropped. */
function migrateVesselTo18(vessel: Raw, catalog: Catalog): Raw {
  const science = Array.isArray(vessel['science'])
    ? vessel['science'].flatMap((result: unknown) => {
        if (!isRecord(result) || typeof result['key'] !== 'string') return [result];
        const subject = subjectFromOldKey(result['key'], catalog);
        return subject ? [{ ...result, key: subject }] : [];
      })
    : vessel['science'];
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) => (isRecord(dock) && isRecord(dock['partner']) ? { ...dock, partner: migrateVesselTo18(dock['partner'], catalog) } : dock))
    : vessel['docked'];
  return { ...vessel, science, docked };
}

/** A vessel (or a docked partner's state) with its blueprint, and every docked partner's, in format 5. Safe to apply twice. */
function migrateVesselTo17(vessel: Raw): Raw {
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) => (isRecord(dock) && isRecord(dock['partner']) ? { ...dock, partner: migrateVesselTo17(dock['partner']) } : dock))
    : vessel['docked'];
  return { ...vessel, blueprint: upgradeBlueprint(vessel['blueprint']), docked };
}

/** A vessel (or a docked partner's state) that carries no experiment results yet. Safe to apply twice. */
function migrateVesselTo13(vessel: Raw): Raw {
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) => (isRecord(dock) && isRecord(dock['partner']) ? { ...dock, partner: migrateVesselTo13(dock['partner']) } : dock))
    : vessel['docked'];
  return { ...vessel, science: vessel['science'] ?? [], docked };
}

/** A vessel (or a docked partner's state) with its blueprint, and every docked partner's, in format 4 with their places. Safe to apply twice. */
function migrateVesselTo12(vessel: Raw, catalog: Catalog): Raw {
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) => (isRecord(dock) && isRecord(dock['partner']) ? { ...dock, partner: migrateVesselTo12(dock['partner'], catalog) } : dock))
    : vessel['docked'];
  const upgraded = upgradeBlueprint(vessel['blueprint']);
  const parsed = BlueprintSchema.safeParse(upgraded);
  // A blueprint that cannot be read is left alone, so the full validation afterwards reports it.
  const blueprint = parsed.success && stackIssues(parsed.data, catalog).length === 0 ? withStoredPlaces(parsed.data, catalog) : upgraded;
  return { ...vessel, blueprint, docked };
}

/** A vessel (or a docked partner's state) with its blueprint, and every docked partner's, in format 3. Safe to apply twice. */
function migrateVesselTo11(vessel: Raw): Raw {
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) => (isRecord(dock) && isRecord(dock['partner']) ? { ...dock, partner: migrateVesselTo11(dock['partner']) } : dock))
    : vessel['docked'];
  return { ...vessel, blueprint: upgradeBlueprint(vessel['blueprint']), docked };
}

/** A vessel (or a docked partner's state) with format 10's fields: a lead per dock, no engine switched off. */
function migrateVesselTo10(vessel: Raw): Raw {
  const docked = Array.isArray(vessel['docked'])
    ? vessel['docked'].map((dock: unknown) =>
        isRecord(dock) && isRecord(dock['partner'])
          ? { ...dock, lead: dock['partner']['id'] ?? '', partner: migrateVesselTo10(dock['partner']) }
          : dock,
      )
    : vessel['docked'];
  return { ...vessel, docked, disabledEngines: [] };
}

export const serializeSave = (contents: SaveContents, catalog: Catalog): SaveFile => ({
  kind: SAVE_KIND,
  formatVersion: SAVE_FORMAT_VERSION,
  world: toSaved(contents.world, catalog.tuning),
  revertToLaunch: contents.revertToLaunch && toSaved(contents.revertToLaunch, catalog.tuning),
  revertToBuilder: contents.revertToBuilder && toSaved(contents.revertToBuilder, catalog.tuning),
  ...(contents.records ? { records: contents.records } : {}),
});

/**
 * The part ids of a vessel's merged vessel: its own, then each partner's,
 * prefixed with its dock (Milestone 7b). Tanks only when `tanksOnly`.
 */
function mergedIds(vessel: Pick<VesselState, 'blueprint' | 'docked'>, catalog: Catalog, tanksOnly = false): string[] {
  const own = vessel.blueprint.parts.filter((part) => !tanksOnly || catalog.parts[part.partId]?.tank).map((part) => part.id);
  return [...own, ...vessel.docked.flatMap((dock) => mergedIds(dock.partner, catalog, tanksOnly).map((id) => `${dock.dockId}${DOCK_SEPARATOR}${id}`))];
}

/**
 * Checks a vessel's docked partners (format 9): part ids without the
 * separator, unique dock ids, each dock's two parts existing and being
 * docking ports, no port used twice, and the propellant's prefixed keys
 * naming the partners' tanks. (That the two ports face each other is
 * checked when the merged vessel is assembled.)
 */
function dockIssues(vessel: Pick<VesselState, 'blueprint' | 'docked' | 'propellant' | 'controlPartId'>, where: string, catalog: Catalog): string[] {
  const issues: string[] = [];
  if (vessel.docked.length === 0 && !Object.keys(vessel.propellant ?? {}).some((id) => id.includes(DOCK_SEPARATOR))) {
    if (vessel.controlPartId !== null) issues.push(`${where}.controlPartId: a vessel with nothing docked is controlled from its own capsule (null)`);
    return issues;
  }
  const isPort = (partId: string | undefined) => partId !== undefined && catalog.parts[partId]?.dockingPort !== undefined;
  /** The catalog part of a part in the merged vessel, by its merged id. */
  const partIdOf = (holder: Pick<VesselState, 'blueprint' | 'docked'>, id: string): string | undefined => {
    const at = id.indexOf(DOCK_SEPARATOR);
    if (at < 0) return holder.blueprint.parts.find((part) => part.id === id)?.partId;
    const dock = holder.docked.find((candidate) => candidate.dockId === id.slice(0, at));
    return dock ? partIdOf(dock.partner, id.slice(at + 1)) : undefined;
  };
  const check = (holder: Pick<VesselState, 'blueprint' | 'docked'>, label: string): void => {
    for (const part of holder.blueprint.parts) {
      if (part.id.includes(DOCK_SEPARATOR)) issues.push(`${label}.blueprint: part id "${part.id}" may not contain "${DOCK_SEPARATOR}"`);
    }
    const seen = new Set<string>();
    const usedHostPorts = new Set<string>();
    holder.docked.forEach((dock, index) => {
      const at = `${label}.docked[${index}]`;
      if (seen.has(dock.dockId)) issues.push(`${at}.dockId: "${dock.dockId}" is used twice`);
      seen.add(dock.dockId);
      if (!isPort(partIdOf(holder, dock.hostPortId))) issues.push(`${at}.hostPortId: "${dock.hostPortId}" is not a docking port of the vessel`);
      if (usedHostPorts.has(dock.hostPortId)) issues.push(`${at}.hostPortId: "${dock.hostPortId}" holds two partners`);
      usedHostPorts.add(dock.hostPortId);
      if (!isPort(partIdOf(dock.partner, dock.portId))) issues.push(`${at}.portId: "${dock.portId}" is not a docking port of the partner`);
      // The partner's port is taken by this dock, so none of the partner's own partners may be docked to it.
      if (dock.partner.docked.some((inner) => inner.hostPortId === dock.portId)) issues.push(`${at}.portId: port "${dock.portId}" is used twice`);
      for (const issue of [...stackIssues(dock.partner.blueprint, catalog), ...stagingIssues(dock.partner.blueprint, catalog)]) {
        issues.push(`${at}.partner.blueprint.${issue}`);
      }
      check(dock.partner, `${at}.partner`);
    });
    // A port that holds a partner cannot also be the port of a partner docked to it.
    for (const dock of holder.docked) {
      if (holder.docked.some((other) => `${other.dockId}${DOCK_SEPARATOR}${other.portId}` === dock.hostPortId)) {
        issues.push(`${label}: port "${dock.hostPortId}" is used twice`);
      }
    }
  };
  check(vessel, where);
  // Only once the records themselves are sound: that each partner can be placed at its port (the ports face each other),
  // and that the vessel is controlled from a capsule it has.
  if (issues.length === 0) {
    const refused = dockRefusal(vessel, catalog);
    if (refused) issues.push(`${where}.docked: ${refused}`);
    else if (vessel.controlPartId !== null && !vesselAssembly(vessel, catalog).allParts.some((part) => part.instanceId === vessel.controlPartId && part.def.command)) {
      issues.push(`${where}.controlPartId: "${vessel.controlPartId}" is not a capsule of the vessel`);
    }
  }
  const tanks = new Set(mergedIds(vessel, catalog, true));
  for (const id of Object.keys(vessel.propellant)) {
    if (id.includes(DOCK_SEPARATOR) && !tanks.has(id)) issues.push(`${where}.propellant: "${id}" is not a tank of a docked partner`);
  }
  return issues;
}

/** Checks a world against the catalog: every body and part it names must exist. */
function worldIssues(world: SavedWorld, label: string, catalog: Catalog): string[] {
  const issues: string[] = [];
  world.vessels.forEach((vessel, index) => {
    const where = `${label}.vessels[${index}] (${vessel.name})`;
    if (!catalog.bodies[vessel.bodyId]) issues.push(`${where}.bodyId: unknown body "${vessel.bodyId}"`);
    for (const issue of [...stackIssues(vessel.blueprint, catalog), ...stagingIssues(vessel.blueprint, catalog)]) {
      issues.push(`${where}.blueprint.${issue}`);
    }
    issues.push(...dockIssues(vessel, where, catalog));
    const program = vessel.burnProgram;
    if (program?.kind === 'flipBurn' && !catalog.bodies[program.bodyId]) issues.push(`${where}.burnProgram.bodyId: unknown body "${program.bodyId}"`);
    if (program?.kind === 'plan') {
      if (program.targetId !== undefined && !catalog.bodies[program.targetId]) issues.push(`${where}.burnProgram.targetId: unknown body "${program.targetId}"`);
      if (program.index > program.steps.length) issues.push(`${where}.burnProgram.index: past the plan's last step`);
      const flips = [program.inner, ...program.steps.map((step) => (step.kind === 'program' ? step.program : undefined))];
      for (const flip of flips) {
        if (flip?.kind === 'flipBurn' && !catalog.bodies[flip.bodyId]) issues.push(`${where}.burnProgram: unknown body "${flip.bodyId}" in a step`);
      }
    }
    vessel.nodes.forEach((node, at) => {
      if (!catalog.bodies[node.bodyId]) issues.push(`${where}.nodes[${at}].bodyId: unknown body "${node.bodyId}"`);
      if (at > 0 && node.timeS <= vessel.nodes[at - 1]!.timeS) issues.push(`${where}.nodes[${at}].timeS: must be later than the node before it`);
    });
  });
  if (world.target?.kind === 'body' && !catalog.bodies[world.target.id]) {
    issues.push(`${label}.target: unknown body "${world.target.id}"`);
  }
  for (const bodyId of world.landedOn) {
    if (!catalog.bodies[bodyId]) issues.push(`${label}.landedOn: unknown body "${bodyId}"`);
  }
  const career = world.career;
  if (career) {
    for (const id of career.researched) {
      if (!catalog.tech.some((node) => node.id === id) && !catalog.retiredTech.some((node) => node.id === id)) issues.push(`${label}.career.researched: unknown research "${id}"`);
    }
    for (const id of career.milestones) {
      if (!(MILESTONE_IDS as readonly string[]).includes(id)) issues.push(`${label}.career.milestones: unknown milestone "${id}"`);
    }
    if (career.launchpadLevel >= catalog.career.launchpad.length) {
      issues.push(`${label}.career.launchpadLevel: there is no launchpad level ${career.launchpadLevel}`);
    }
  }
  if (warpIndexFor(world.warp, catalog.tuning) === null) {
    issues.push(`${label}.warp: there is no ${world.warp.kind} warp level of ${world.warp.factor}×`);
  }
  return issues;
}

/**
 * Reads a save: checks the envelope, upgrades older versions step by step,
 * validates the result in full, and checks it against the catalog. Throws a
 * DataError naming `source` if anything is wrong; nothing is half-loaded.
 */
export function deserializeSave(raw: unknown, catalog: Catalog, source: string): SaveContents {
  const envelope = parseData(EnvelopeSchema, raw, source);
  if (envelope.formatVersion > SAVE_FORMAT_VERSION) {
    throw new DataError(source, [
      `it was saved by a newer version of the game (save format ${envelope.formatVersion}; this version reads up to ${SAVE_FORMAT_VERSION})`,
    ]);
  }
  let file: Raw = envelope;
  for (let version = envelope.formatVersion; version < SAVE_FORMAT_VERSION; version += 1) {
    const migrate = MIGRATIONS[version];
    if (!migrate) throw new DataError(source, [`save format ${version} can no longer be read`]);
    file = { ...migrate(file, catalog), formatVersion: version + 1 };
  }

  const parsed = parseData(ContentsSchema, file, source);
  const issues = [
    ...worldIssues(parsed.world, 'world', catalog),
    ...(parsed.revertToLaunch ? worldIssues(parsed.revertToLaunch, 'revertToLaunch', catalog) : []),
    ...(parsed.revertToBuilder ? worldIssues(parsed.revertToBuilder, 'revertToBuilder', catalog) : []),
  ];
  if (issues.length > 0) throw new DataError(source, issues);
  const loaded = (world: typeof parsed.world) => fromSaved(world, catalog.tuning);
  return {
    world: loaded(parsed.world),
    revertToLaunch: parsed.revertToLaunch && loaded(parsed.revertToLaunch),
    revertToBuilder: parsed.revertToBuilder && loaded(parsed.revertToBuilder),
    ...(parsed.records ? { records: parsed.records } : {}),
  };
}
