import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Tuning } from '../data/tuningSchema';
import type { Command } from '../world/commands';
import type { SimContext } from '../world/context';
import type { SimEvent } from '../world/events';
import { coreColumn } from '../vessel/tree';
import type { VesselState, WorldState } from '../world/state';
import { tickWorld } from '../world/warp';

/**
 * Test support: golden regression records. A golden record is what the sim
 * did on a fixed script, stored as JSON and compared bit-for-bit (JSON keeps
 * every double exactly). They were recorded before Milestone 3 changed the
 * vessel model, so they prove stack-only rockets still fly exactly as before.
 *
 * Records are written only when the environment variable UPDATE_GOLDEN is 1
 * (`npm run golden:update`). Do that only when a change to flight is meant,
 * and say so in the commit.
 */

/** Compare mode: see `golden`. */
export const COMPARING_GOLDEN = process.env['COMPARE_GOLDEN'] === '1';

/** The first place two JSON values differ by more than 1e-9 relative (or in shape), or null; tracks the largest relative difference. */
function compareClose(a: unknown, b: unknown, path: string, worst: { relative: number; where: string }): string | null {
  if (typeof a === 'number' && typeof b === 'number') {
    const relative = Math.abs(a - b) / Math.max(1, Math.abs(a), Math.abs(b));
    if (relative > worst.relative) {
      worst.relative = relative;
      worst.where = path;
    }
    return relative <= 1e-9 ? null : `${path}: ${a} vs ${b}`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${path}: length ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i += 1) {
      const found = compareClose(a[i], b[i], `${path}[${i}]`, worst);
      if (found) return found;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const found = compareClose((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, worst);
      if (found) return found;
    }
    return null;
  }
  return Object.is(a, b) || a === b ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

export const UPDATING_GOLDEN = process.env['UPDATE_GOLDEN'] === '1';

/**
 * The parts of a vessel that describe how it flies. Format details that may
 * change shape (how staging is stored, how the blueprint is linked) are left
 * out; the parts it has are listed by id, top first.
 */
/**
 * The first maneuver node in the shape every record made before Milestone 7
 * holds: the node a vessel had when it could have only one, without the
 * fields save format 8 added.
 */
function oldNode(vessel: VesselState) {
  const node = vessel.nodes[0];
  return node ? { timeS: node.timeS, progradeMS: node.progradeMS, radialMS: node.radialMS, remaining: node.remaining } : null;
}

export function vesselSnapshot(vessel: VesselState) {
  return {
    id: vessel.id,
    name: vessel.name,
    parts: coreColumn(vessel.blueprint).map((part) => part.id),
    propellant: vessel.propellant,
    bodyId: vessel.bodyId,
    motion: vessel.motion,
    angleRad: vessel.angleRad,
    angularRateRadS: vessel.angularRateRadS,
    throttle: vessel.throttle,
    steer: vessel.steer,
    launchedAtS: vessel.launchedAtS,
    isDebris: vessel.isDebris,
    sasMode: vessel.sasMode,
    sasHoldAngleRad: vessel.sasHoldAngleRad,
    velocityReference: vessel.velocityReference,
    parachute: vessel.parachute,
    node: oldNode(vessel),
    records: vessel.records,
    fundedShare: vessel.fundedShare,
  };
}

export function worldSnapshot(world: WorldState) {
  return {
    timeS: world.timeS,
    activeVesselId: world.activeVesselId,
    nextVesselNumber: world.nextVesselNumber,
    warpIndex: world.warpIndex,
    landedOn: world.landedOn,
    // The fields the records were taken with; the experiment lists added in Milestone 8 are not part of them.
    career: world.career && (({ experiments: _e, experimentsReturned: _r, flybys: _f, sampleBonus: _s, ...old }) => old)(world.career),
    vessels: world.vessels.map(vesselSnapshot),
  };
}

/**
 * A fuller snapshot for vessels with side parts (Milestone 3b): every part,
 * the stage counter and the legs as well. The stack-only records keep the
 * shorter `vesselSnapshot`, so they are never rewritten.
 */
export function fullVesselSnapshot(vessel: VesselState) {
  return {
    ...vesselSnapshot(vessel),
    allParts: vessel.blueprint.parts.map((part) => part.id),
    nextStage: vessel.nextStage,
    legs: vessel.legs,
  };
}

export function fullWorldSnapshot(world: WorldState) {
  return { ...worldSnapshot(world), vessels: world.vessels.map(fullVesselSnapshot) };
}

/**
 * The warp level by what it is (kind and factor), not by its place in the
 * list of levels: Milestone 4 inserts physics levels, which moves every rails
 * level's index. The Milestone 4 warp records use this, so they stay valid.
 */
export function warpOf(world: WorldState, tuning: Tuning): { kind: 'physics' | 'rails'; factor: number } {
  const physics = tuning.physicsWarpLevels.length;
  return world.warpIndex < physics
    ? { kind: 'physics', factor: tuning.physicsWarpLevels[world.warpIndex]! }
    : { kind: 'rails', factor: tuning.railsWarpLevels[world.warpIndex - physics]! };
}

/** The index of the warp level with this kind and factor in the current list of levels. */
export function warpIndexOf(tuning: Tuning, kind: 'physics' | 'rails', factor: number): number {
  const index = kind === 'physics' ? tuning.physicsWarpLevels.indexOf(factor) : tuning.railsWarpLevels.indexOf(factor);
  if (index < 0) throw new Error(`No ${kind} warp level of ${factor}×`);
  return kind === 'physics' ? index : tuning.physicsWarpLevels.length + index;
}

/** The fuller snapshot with the warp level as kind and factor in place of its index (Milestone 4 records). */
export function warpWorldSnapshot(world: WorldState, tuning: Tuning) {
  const { warpIndex: _index, ...rest } = fullWorldSnapshot(world);
  return { ...rest, warp: warpOf(world, tuning) };
}

/** Events with everything they carry, for the Milestone 3b records. */
const fullEventSnapshot = (event: SimEvent) => ({ ...event });

const eventSnapshot = (event: SimEvent) => ({
  type: event.type,
  timeS: event.timeS,
  ...('vesselId' in event ? { vesselId: event.vesselId } : {}),
});

/** What the script sees each tick: the tick number and the world. */
export type Script = (tick: number, world: WorldState) => Command[];

export interface Recording {
  readonly checkpoints: unknown[];
  readonly events: unknown[];
  readonly final: WorldState;
}

/** Runs `script` for `ticks` loop ticks, taking a snapshot every `every` ticks and at the end. `full` uses the fuller snapshots. */
export function record(
  world: WorldState,
  sim: SimContext,
  script: Script,
  ticks: number,
  every: number,
  full: boolean | 'warp' = false,
): Recording {
  const snapshot = full === 'warp' ? (w: WorldState) => warpWorldSnapshot(w, sim.catalog.tuning) : full ? fullWorldSnapshot : worldSnapshot;
  const eventsOf = full ? fullEventSnapshot : eventSnapshot;
  const checkpoints: unknown[] = [snapshot(world)];
  const events: unknown[] = [];
  let current = world;
  for (let tick = 0; tick < ticks; tick += 1) {
    const result = tickWorld(current, script(tick, current), sim);
    current = result.world;
    events.push(...result.events.map(eventsOf));
    if ((tick + 1) % every === 0 || tick === ticks - 1) checkpoints.push(snapshot(current));
  }
  return { checkpoints, events, final: current };
}

/** Round-trips through JSON, so a fresh result compares like one read from a file (−0 becomes 0, undefined goes). */
export const normalise = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const pathOf = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/**
 * Reads a golden file (path relative to this module), first writing `fresh`
 * to it when updating. When `writeOnce` is set the file is never replaced
 * once it exists: it is a record of an old format that cannot be made again.
 */
export function golden<T>(relative: string, fresh: () => T, { writeOnce = false } = {}): T {
  const path = pathOf(relative);
  if (COMPARING_GOLDEN && !writeOnce && existsSync(path)) {
    // Compare mode (`COMPARE_GOLDEN=1`): the record is read, the fresh figures are made, and the test sees the fresh ones
    // only when every number agrees within 1e-9 relative; the largest difference is printed. Used before re-recording.
    const stored = JSON.parse(readFileSync(path, 'utf8')) as T;
    const now = normalise(fresh());
    const worst = { relative: 0, where: '' };
    const problem = compareClose(stored, now, '', worst);
    process.stderr.write(`[golden] ${relative}: ${problem ?? `within 1e-9 (largest ${worst.relative.toExponential(2)} at ${worst.where || '-'})`}\n`);
    return problem === null ? now : stored;
  }
  if (UPDATING_GOLDEN && !(writeOnce && existsSync(path))) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(fresh(), null, 1)}\n`);
  }
  if (!existsSync(path)) throw new Error(`Golden file ${relative} is missing. Run npm run golden:update.`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}
