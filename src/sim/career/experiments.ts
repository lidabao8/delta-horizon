import { longitudeAt } from '../bodies/rotation';
import { bodyRootStateAt, getBody, type Body } from '../bodies/system';
import type { Catalog } from '../data/catalog';
import type { SituationBand } from '../data/careerSchema';
import type { PartDef } from '../data/partSchema';
import type { SimContext } from '../world/context';
import { vesselKinematics } from '../world/kinematics';
import { flightReadouts } from '../world/readouts';
import type { ExperimentResult, VesselState, WorldState } from '../world/state';
import { vesselAssembly } from '../vessel/merged';
import { transmitStatus, vesselRootPosition, type TransmitStatus } from '../world/comms';
import { fieldAreas } from '../world/fieldParams';
import { bandHeightM } from './science';

/**
 * Experiments, the way KSP's Science mode does them (Milestone KS, 2026-12-01). Science comes only from experiments. Each pays per
 * *subject*: experiment × body × situation, and × biome (region) in the situations the experiment lists as biome-dependent. A
 * subject's cap is the experiment's cap times the body's multiplier for that situation; each result handed in pays
 * `(cap − collected) × base / cap`, times the experiment's transmit share when it is sent by radio instead of brought home. So a
 * first return pays most of a subject, later ones less and less, and a crew report (base = cap) pays everything at once.
 *
 * A subject key is `experiment@body:band[#region]`, for example `thermometer@cradle:lowAir` or `crewReport@lumen:landed#craters`.
 */

/** What a vessel's experiments care about where it is now: the body, the situation and the biome. Null: nowhere science is done. */
export interface Place {
  /** `body:band`. */
  readonly situation: string;
  readonly bodyId: string;
  readonly band: SituationBand;
  readonly regionId: string | null;
  /** 2026-12-19, only between the stars: whether a Bussard ramjet or magnetic sail of the vessel is switched on. */
  readonly fieldOn?: boolean;
  /** 2026-12-19, only between the stars: how far the vessel is from the nearest star (m). */
  readonly starDistanceM?: number;
}

/** The region of `body` that the body-fixed longitude `longitudeRad` lies in, if the body has regions. */
export function regionAt(body: Body, longitudeRad: number, catalog: Catalog): { id: string; name: string } | null {
  const regions = catalog.career.science.bodies[body.id]?.regions;
  if (!regions) return null;
  const deg = (longitudeRad * 180) / Math.PI;
  for (const region of regions) {
    const width = region.toDeg - region.fromDeg;
    const into = (((deg - region.fromDeg) % 360) + 360) % 360;
    if (into < width) return region;
  }
  return null;
}

/**
 * The situation of a vessel for science. Unlike the sponsorship records (`situationOf` in science.ts), standing on the home world
 * counts: KSP lets you do science at home. Air bands only exist below the top of a body's air; space bands above it.
 */
export function placeOf(vessel: VesselState, world: WorldState, sim: SimContext): Place | null {
  const body = getBody(sim.bodies, vessel.bodyId);
  const values = sim.catalog.career.science.bodies[body.id];
  if (!values) return null;
  const readouts = flightReadouts(vessel, world.timeS, sim);
  const airTopM = body.atmosphere?.topAltitudeM ?? 0;
  const heightM = bandHeightM(readouts, body);
  const band: SituationBand = readouts.landed
    ? 'landed'
    : heightM < airTopM
      ? heightM < (values.lowAirBelowM ?? airTopM)
        ? 'lowAir'
        : 'highAir'
      : heightM < values.lowSpaceBelowM
        ? 'lowSpace'
        : 'highSpace';
  if (values.situations[band] === undefined) return null;
  const kin = vesselKinematics(vessel, world.timeS, sim);
  const region = regionAt(body, longitudeAt(body, kin.r, world.timeS), sim.catalog);
  const place: Place = { situation: `${body.id}:${band}`, bodyId: body.id, band, regionId: region?.id ?? null };
  if (!body.isSpace) return place;
  // Between the stars (2026-12-19): what its own two experiments need, the field drives and the distance to the nearest star.
  const at = vesselRootPosition(vessel, world.timeS, sim);
  let starDistanceM = Infinity;
  for (const star of sim.bodies.list) {
    if (!star.isStar) continue;
    const r = bodyRootStateAt(sim.bodies, star.id, world.timeS).r;
    starDistanceM = Math.min(starDistanceM, Math.hypot(at.x - r.x, at.y - r.y));
  }
  const areas = fieldAreas(vessel, vesselAssembly(vessel, sim.catalog));
  return { ...place, fieldOn: areas.ramjetAreaM2 > 0 || areas.magSailAreaM2 > 0, starDistanceM };
}

export const subjectKey = (experimentId: string, situation: string, regionId: string | null): string => `${experimentId}@${situation}${regionId ? `#${regionId}` : ''}`;

export function parseSubjectKey(key: string): { experimentId: string; situation: string; bodyId: string; band: string; regionId: string | null } {
  const [experimentId = '', rest = ''] = key.split('@');
  const [situation = '', regionId = null] = rest.split('#');
  const [bodyId = '', band = ''] = situation.split(':');
  return { experimentId, situation, bodyId, band, regionId };
}

const defsCache = new WeakMap<Catalog, Map<string, NonNullable<PartDef['instrument']>>>();

/** Every experiment the catalog offers, by id (worked out once per catalog). */
export function experimentDefs(catalog: Catalog): ReadonlyMap<string, NonNullable<PartDef['instrument']>> {
  const cached = defsCache.get(catalog);
  if (cached) return cached;
  const defs = new Map<string, NonNullable<PartDef['instrument']>>();
  for (const part of catalog.partList) if (part.instrument && !defs.has(part.instrument.id)) defs.set(part.instrument.id, part.instrument);
  defsCache.set(catalog, defs);
  return defs;
}

/**
 * 2026-12-19: whether an experiment can pay at a body at all: the body may name the only experiments that pay there (the space between
 * the stars has its own two), and the experiment the only bodies it works at.
 */
function paysAt(experiment: NonNullable<PartDef['instrument']>, bodyId: string, catalog: Catalog): boolean {
  if (experiment.bodies && !experiment.bodies.includes(bodyId)) return false;
  const only = catalog.career.science.bodies[bodyId]?.experiments;
  return !only || only.includes(experiment.id);
}

/** A subject's cap and base value (unscaled by the game's reward rate), or zeros for a subject that pays nothing. */
export function subjectValues(key: string, catalog: Catalog): { cap: number; base: number } {
  const { experimentId, bodyId, band, regionId } = parseSubjectKey(key);
  const experiment = experimentDefs(catalog).get(experimentId);
  const science = catalog.career.science.bodies[bodyId];
  const multiplier = science?.situations[band as SituationBand];
  if (!experiment || multiplier === undefined || !paysAt(experiment, bodyId, catalog)) return { cap: 0, base: 0 };
  // A subject that cannot be recorded is worth nothing: a biome-dependent band at a body with biomes needs one of its biomes,
  // and any other band no biome at all (old or hand-made keys).
  const regions = science?.regions ?? [];
  const wantsRegion = experiment.biomeBands.includes(band as SituationBand) && regions.length > 0;
  if (wantsRegion ? !regions.some((region) => region.id === regionId) : regionId !== null) return { cap: 0, base: 0 };
  return { cap: experiment.cap * multiplier, base: experiment.base * multiplier };
}

/**
 * What handing in one result of a subject pays (unscaled), with `collected` already collected: `(cap − collected) × base / cap`,
 * times `scalar` (1 brought home, the experiment's transmit share when sent). Never below zero.
 */
export function subjectPayout(key: string, collected: number, catalog: Catalog, scalar = 1): number {
  const { cap, base } = subjectValues(key, catalog);
  if (cap <= 0) return 0;
  return Math.max(0, cap - collected) * (base / cap) * scalar;
}

/** The share of a result's value paid when it is sent: the experiment's transmit share. */
export function transmitShare(key: string, catalog: Catalog): number {
  return experimentDefs(catalog).get(parseSubjectKey(key).experimentId)?.transmit ?? 0;
}

export type ExperimentRefusal = 'notInstrument' | 'wrongPlace' | 'alreadyHeld' | 'railsWarp';

/** Whether the experiment on part `def` can run at `place`, and the subject it would record. Pure: for the command and the panel. */
export function experimentAt(def: PartDef, place: Place | null, catalog: Catalog): { key: string } | { refusal: ExperimentRefusal } {
  const experiment = def.instrument;
  if (!experiment) return { refusal: 'notInstrument' };
  if (!place || !experiment.bands.includes(place.band)) return { refusal: 'wrongPlace' };
  if (experiment.needsAir && !catalog.bodies[place.bodyId]?.atmosphere) return { refusal: 'wrongPlace' };
  if (!paysAt(experiment, place.bodyId, catalog)) return { refusal: 'wrongPlace' };
  if (experiment.needsFieldOn && place.fieldOn !== true) return { refusal: 'wrongPlace' };
  if (experiment.minStarDistanceM !== undefined && !((place.starDistanceM ?? 0) >= experiment.minStarDistanceM)) return { refusal: 'wrongPlace' };
  const regional = experiment.biomeBands.includes(place.band);
  return { key: subjectKey(experiment.id, place.situation, regional ? place.regionId : null) };
}

/** The parts of a vessel that carry an experiment: instruments (overlay parts) and crewed capsules' crew reports. */
export function experimentParts(vessel: VesselState, sim: SimContext): { instanceId: string; def: PartDef }[] {
  const merged = vesselAssembly(vessel, sim.catalog);
  return [...merged.allParts, ...(merged.overlays ?? [])].filter((part) => part.def.instrument);
}

/** The results a vessel carries, across its docked partners too (each partner's under its dock prefix). */
export const allResults = (vessel: Pick<VesselState, 'science' | 'docked'>): ExperimentResult[] => [
  ...vessel.science,
  ...vessel.docked.flatMap((dock) => allResults(dock.partner).map((result) => ({ ...result, partId: `${dock.dockId}/${result.partId}` }))),
];

/** What a career has collected of a subject so far (0 when none, or in Sandbox). */
export const collectedOf = (career: { readonly scienceCollected: Readonly<Record<string, number>> } | null, key: string): number => career?.scienceCollected[key] ?? 0;

/** One experiment on the flown vessel, as the experiments panel lists it. */
export interface InstrumentRow {
  readonly partId: string;
  /** The experiment's name ("Crew report", "Thermometer"). */
  readonly name: string;
  /** `ready`: run it now; `held`: the vessel already holds this subject's result; the others say why not. */
  readonly status: 'ready' | 'held' | 'wrongPlace' | 'railsWarp';
  /** What a result from here would pay brought home now, at the game's reward rate (0 when the subject is used up). */
  readonly worth: number;
  /** The same sent by radio. */
  readonly sendWorth: number;
  /** The subject it would record, or null when nowhere. */
  readonly key: string | null;
  /** The newest result this experiment holds (its subject), which its row's Send button sends; null when it holds none. */
  readonly heldKey: string | null;
  /** What sending that result pays now, at the game's reward rate. */
  readonly heldSendWorth: number;
  /** Whether a result can be sent now (Milestone 9: a link and charge); a Sandbox game always can. */
  readonly sending: TransmitStatus;
}

/** A result the flown vessel holds, as the panel lists it: what sending it pays now, and whether it can be sent. */
export interface StoredRow {
  readonly partId: string;
  readonly key: string;
  readonly name: string;
  /** Where it was taken, in words. */
  readonly where: string;
  /** What sending it pays now, at the game's reward rate. */
  readonly sendWorth: number;
  /** What bringing it home pays now. */
  readonly returnWorth: number;
  /** Whether it can be sent now (Milestone 9: a link and charge); a Sandbox game always can. */
  readonly sending: TransmitStatus;
}

/** The experiments on the flown vessel, where they would run and what that is worth. */
export function instrumentRows(vessel: VesselState, world: WorldState, sim: SimContext, rails: boolean): InstrumentRow[] {
  const place = placeOf(vessel, world, sim);
  const held = allResults(vessel);
  const mult = world.career ? world.rules.scienceRewardMult : 0;
  const sending: TransmitStatus = world.career ? transmitStatus(world, vessel, sim) : 'ok';
  return experimentParts(vessel, sim).map((part) => {
    const found = experimentAt(part.def, place, sim.catalog);
    const name = part.def.instrument!.name;
    const mine = held.filter((result) => result.partId === part.instanceId);
    const heldKey = mine.length > 0 ? mine[mine.length - 1]!.key : null;
    const heldSendWorth = heldKey ? subjectPayout(heldKey, collectedOf(world.career, heldKey), sim.catalog, transmitShare(heldKey, sim.catalog)) * mult : 0;
    const extra = { heldKey, heldSendWorth, sending };
    if ('refusal' in found) return { partId: part.instanceId, name, status: 'wrongPlace' as const, worth: 0, sendWorth: 0, key: null, ...extra };
    const collected = collectedOf(world.career, found.key);
    const worth = subjectPayout(found.key, collected, sim.catalog) * mult;
    const sendWorth = subjectPayout(found.key, collected, sim.catalog, transmitShare(found.key, sim.catalog)) * mult;
    const status = held.some((result) => result.key === found.key) ? ('held' as const) : rails ? ('railsWarp' as const) : ('ready' as const);
    return { partId: part.instanceId, name, status, worth, sendWorth, key: found.key, ...extra };
  });
}

/** The results the flown vessel holds, with what sending or returning each pays now. */
export function storedRows(vessel: VesselState, world: WorldState, sim: SimContext): StoredRow[] {
  const sending: TransmitStatus = world.career ? transmitStatus(world, vessel, sim) : 'ok';
  const mult = world.career ? world.rules.scienceRewardMult : 0;
  const defs = experimentDefs(sim.catalog);
  return allResults(vessel).map((result) => {
    const collected = collectedOf(world.career, result.key);
    return {
      partId: result.partId,
      key: result.key,
      name: defs.get(parseSubjectKey(result.key).experimentId)?.name ?? result.key,
      where: subjectWhere(result.key, sim.catalog),
      sendWorth: subjectPayout(result.key, collected, sim.catalog, transmitShare(result.key, sim.catalog)) * mult,
      returnWorth: subjectPayout(result.key, collected, sim.catalog) * mult,
      sending,
    };
  });
}

/** Every subject the game offers, with what is collected of it: the science list (Milestone 8e, KSP-style since KS). */
export interface ScienceListRow {
  readonly key: string;
  readonly experimentId: string;
  readonly experiment: string;
  readonly bodyId: string;
  /** Where, without the body: "Landed, Dune seas". */
  readonly where: string;
  /** The subject's cap (unscaled) and what is collected of it. */
  readonly cap: number;
  readonly collected: number;
}

export const BAND_WORDS: Readonly<Record<string, string>> = {
  landed: 'Landed',
  lowAir: 'Flying low',
  highAir: 'Flying high',
  lowSpace: 'In space low',
  highSpace: 'In space high',
};

export function scienceList(career: { readonly scienceCollected: Readonly<Record<string, number>> }, catalog: Catalog): ScienceListRow[] {
  const rows: ScienceListRow[] = [];
  for (const experiment of experimentDefs(catalog).values()) {
    for (const [bodyId, science] of Object.entries(catalog.career.science.bodies)) {
      const body = catalog.bodies[bodyId];
      if (!body) continue;
      for (const band of experiment.bands) {
        if (science.situations[band] === undefined) continue;
        if ((band === 'lowAir' || band === 'highAir') && !body.atmosphere) continue;
        if (experiment.needsAir && !body.atmosphere) continue;
        if (!paysAt(experiment, bodyId, catalog)) continue;
        const regions = experiment.biomeBands.includes(band) ? (science.regions ?? []) : [];
        for (const region of regions.length > 0 ? regions : [null]) {
          const key = subjectKey(experiment.id, `${bodyId}:${band}`, region?.id ?? null);
          rows.push({
            key,
            experimentId: experiment.id,
            experiment: experiment.name,
            bodyId,
            where: `${BAND_WORDS[band] ?? band}${region ? `, ${region.name}` : ''}`,
            cap: subjectValues(key, catalog).cap,
            collected: career.scienceCollected[key] ?? 0,
          });
        }
      }
    }
  }
  return rows;
}

/** Where a subject is, in words: "in space low over Lumen, Highlands". */
export function subjectWhere(key: string, catalog: Catalog): string {
  const { bodyId, band, regionId } = parseSubjectKey(key);
  return placeWords({ bodyId, band: band as SituationBand, regionId }, catalog);
}

/** A place in words: "flying low over Cradle, Dune seas". */
export function placeWords(place: Pick<Place, 'bodyId' | 'band' | 'regionId'>, catalog: Catalog): string {
  const body = catalog.bodies[place.bodyId]?.name ?? place.bodyId;
  const region = place.regionId ? catalog.career.science.bodies[place.bodyId]?.regions?.find((candidate) => candidate.id === place.regionId)?.name : undefined;
  const where: Readonly<Record<string, string>> = { landed: 'landed on', lowAir: 'flying low over', highAir: 'flying high over', lowSpace: 'in space low over', highSpace: 'in space high over' };
  return `${where[place.band] ?? place.band} ${body}${region ? `, ${region}` : ''}`;
}

/** A subject in words: "Thermometer, in space low over Lumen, Highlands". */
export function subjectName(key: string, catalog: Catalog): string {
  const name = experimentDefs(catalog).get(parseSubjectKey(key).experimentId)?.name ?? parseSubjectKey(key).experimentId;
  return `${name}, ${subjectWhere(key, catalog)}`;
}
