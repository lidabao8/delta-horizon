import { acrossSpanM, alongSpanM, fuelOf, partUp, type Assembly, type PropellantState, type StackPart } from './assemble';

/**
 * Which tanks feed which engines, and in what order.
 *
 * - **Fire:** every engine can fire (2026-12-16). One whose nozzle is not clear
 *   (`canFire` false: a part joined to its nozzle face or lying in the plume)
 *   fires anyway, and its exhaust heats the part in the way (`plumeTarget`).
 *   Until then it could fire only when clear: the last part of its column.
 * - **Reach:** an engine draws on every tank it reaches by walking the
 *   attachment tree. A stack decoupler is a wall. A radial decoupler with
 *   crossfeed on lets propellant flow inward only: an engine on its parent's
 *   side reaches the side column beyond it, never the other way round.
 * - **Drain order:** each tank has a drop number, the soonest stage at which a
 *   decoupler between it and the root fires (never, for tanks that stay). An
 *   engine draws only on the reachable tanks with the soonest drop number that
 *   still hold propellant: its tier.
 * - **Pools:** engines whose tiers share a tank draw on one pool, the union of
 *   their tiers, which drains by the same fraction in every tank.
 *
 * For a single stack there is one engine that can fire, its reach is the
 * tanks above it up to the next decoupler, and they all share one drop
 * number: one pool, exactly as the stack rules always had.
 */

/** What never changes for an assembly: the engines that can fire, and what each reaches. */
interface Topology {
  /**
   * `antimatterReach` (Milestone A): for an engine that burns antimatter too (`engine.antimatter`), the Penning traps it reaches by
   * the same walk. Absent for every other engine.
   */
  readonly engines: readonly { readonly part: StackPart; readonly reach: readonly StackPart[]; readonly antimatterReach?: readonly StackPart[] }[];
  /** RCS blocks (Milestone 7), each reaching tanks from where it is mounted, by the same walk. */
  readonly thrusters: readonly { readonly part: StackPart; readonly reach: readonly StackPart[] }[];
  readonly dropStage: ReadonlyMap<string, number>;
}

const topologies = new WeakMap<Assembly, Topology>();

/** Parts may touch; they block only by overlapping more than this (m). */
const PLUME_TOLERANCE_M = 1e-6;

/**
 * Whether an engine's nozzle is clear: no other part lies in the plume, a
 * strip as wide as the engine and one engine diameter long, starting at the
 * nozzle face (the face opposite the engine's top, wherever it points). A part
 * joined to the nozzle face lies in it, so this covers "something is attached
 * below the engine" as well as a part hung in the way.
 */
export function canFire(assembly: Assembly, engine: StackPart): boolean {
  const up = partUp(engine);
  const plumeM = engine.diameterM;
  const halfAlongM = alongSpanM(engine) / 2;
  const halfAcrossM = acrossSpanM(engine) / 2;
  const centreAlongM = engine.bottomM + halfAlongM;
  // The strip: along `nozzle`, which is the opposite of the engine's up.
  const alongRange: [number, number] =
    up.along === 0 ? [centreAlongM - halfAlongM, centreAlongM + halfAlongM] : up.along > 0 ? [centreAlongM - halfAlongM - plumeM, centreAlongM - halfAlongM] : [centreAlongM + halfAlongM, centreAlongM + halfAlongM + plumeM];
  const acrossRange: [number, number] =
    up.across === 0 ? [engine.acrossM - halfAcrossM, engine.acrossM + halfAcrossM] : up.across > 0 ? [engine.acrossM - halfAcrossM - plumeM, engine.acrossM - halfAcrossM] : [engine.acrossM + halfAcrossM, engine.acrossM + halfAcrossM + plumeM];
  return !assembly.allParts.some((part) => {
    if (part === engine) return false;
    const partAlongMin = part.bottomM;
    const partAlongMax = part.bottomM + alongSpanM(part);
    const partAcrossMin = part.acrossM - acrossSpanM(part) / 2;
    const partAcrossMax = part.acrossM + acrossSpanM(part) / 2;
    return (
      partAlongMin < alongRange[1] - PLUME_TOLERANCE_M &&
      alongRange[0] < partAlongMax - PLUME_TOLERANCE_M &&
      partAcrossMin < acrossRange[1] - PLUME_TOLERANCE_M &&
      acrossRange[0] < partAcrossMax - PLUME_TOLERANCE_M
    );
  });
}

function topology(assembly: Assembly): Topology {
  let found = topologies.get(assembly);
  if (found) return found;

  const byId = new Map(assembly.allParts.map((part) => [part.instanceId, part]));
  const children = new Map<string, StackPart[]>();
  for (const part of assembly.allParts) {
    if (part.parentId === null) continue;
    const list = children.get(part.parentId) ?? [];
    list.push(part);
    children.set(part.parentId, list);
  }

  /** Tanks reachable from `engine`, in walk order: up its column first, so a stack lists them bottom to top. */
  const reachOf = (engine: StackPart, fuel = fuelOf(engine)): StackPart[] => {
    const reach: StackPart[] = [];
    const seen = new Set<string>([engine.instanceId]);
    const queue: { part: StackPart; from: string | null }[] = [{ part: engine, from: null }];
    while (queue.length > 0) {
      const { part, from } = queue.shift()!;
      // An engine reaches only tanks of the fuel it burns (`fuelOf`): liquid engines and RCS liquid tanks, a fusion engine its own
      // fuel's, a solid motor solid fuel. A solid motor's fuel is its own: it draws on no other motor, nor they on it.
      if (part.propellantCapacityKg > 0 && (!part.def.engine?.solid || part === engine) && fuelOf(part) === fuel) reach.push(part);
      if (engine.def.engine?.solid && part === engine) continue;
      let next: StackPart[];
      // A stack decoupler and a docking port are walls (engines never draw across a dock).
      if ((part.def.decoupler || part.def.dockingPort) && part !== engine) next = [];
      else if (part.def.radialDecoupler) {
        // Inward only: arriving from the part it is mounted on, crossfeed opens the way out to its side column.
        next = from === part.parentId && part.crossfeed ? (children.get(part.instanceId) ?? []) : [];
      } else {
        const parent = part.parentId === null ? undefined : byId.get(part.parentId);
        next = [...(parent ? [parent] : []), ...(children.get(part.instanceId) ?? [])];
      }
      for (const neighbour of next) {
        if (seen.has(neighbour.instanceId)) continue;
        seen.add(neighbour.instanceId);
        queue.push({ part: neighbour, from: part.instanceId });
      }
    }
    return reach;
  };

  // 2026-12-16 (the user): every engine fires, a blocked one too; its exhaust heats the part in the way (`plumeTarget`).
  const engines = assembly.allParts
    .filter((part) => part.def.engine !== undefined)
    .map((part) => (part.def.engine?.antimatter ? { part, reach: reachOf(part), antimatterReach: reachOf(part, 'antimatter') } : { part, reach: reachOf(part) }));

  const thrusters = assembly.sideParts.filter((part) => part.def.rcs !== undefined).map((part) => ({ part, reach: reachOf(part) }));

  const dropStage = new Map<string, number>();
  for (const tank of assembly.allParts) {
    if (tank.propellantCapacityKg <= 0) continue;
    let soonest = Infinity;
    for (let current: StackPart | undefined = tank; current; current = current.parentId === null ? undefined : byId.get(current.parentId)) {
      if ((current.def.decoupler || current.def.radialDecoupler) && current.stage !== null) soonest = Math.min(soonest, current.stage);
    }
    dropStage.set(tank.instanceId, soonest);
  }

  found = { engines, thrusters, dropStage };
  topologies.set(assembly, found);
  return found;
}

/** The engines that can fire (every engine since 2026-12-16), each with the tanks it reaches in walk order. */
export const fireableEngines = (assembly: Assembly): Topology['engines'] => topology(assembly).engines;

/** The vessel's RCS blocks, each with the tanks it reaches in walk order. Empty for most vessels. */
export const rcsThrusters = (assembly: Assembly): Topology['thrusters'] => topology(assembly).thrusters;

/** The stage at which a tank leaves the vessel, or Infinity if it stays to the end. */
export const tankDropStage = (assembly: Assembly, tankId: string): number => topology(assembly).dropStage.get(tankId) ?? Infinity;

/**
 * The order an engine drains the tanks it reaches: tiers of tank ids, soonest
 * dropped first (each tier drains together). Empty for an engine that cannot
 * fire. This is what the engineer's panel's fuel flow view shows.
 */
export function drainOrder(assembly: Assembly, engineId: string): string[][] {
  const { engines, dropStage } = topology(assembly);
  const engine = engines.find((candidate) => candidate.part.instanceId === engineId);
  if (!engine) return [];
  const tiers = new Map<number, string[]>();
  for (const tank of engine.reach) {
    const drop = dropStage.get(tank.instanceId) ?? Infinity;
    tiers.set(drop, [...(tiers.get(drop) ?? []), tank.instanceId]);
  }
  return [...tiers.entries()].sort(([a], [b]) => a - b).map(([, ids]) => ids);
}

/** One pool: tanks drained together, by the same fraction, at the combined flow of its engines. */
export interface Pool {
  readonly tanks: readonly StackPart[];
  /** Propellant in the pool's tanks (kg), summed in tank order. */
  readonly amountKg: number;
}

export interface PlannedEngine {
  readonly part: StackPart;
  /** Index into `FeedPlan.pools`, or null when nothing it reaches holds propellant. */
  readonly pool: number | null;
  /** The tanks it would draw on now: the soonest-dropped reachable tanks with propellant left. */
  readonly tier: readonly StackPart[];
  /**
   * Milestone A, only for an engine that burns antimatter too: index into `FeedPlan.pools` of the traps it draws on, and those traps.
   * Such an engine burns only when both of its pools hold something, so `pool` and `antimatterPool` are null together. Absent for
   * every other engine.
   */
  readonly antimatterPool?: number | null;
  readonly antimatterTier?: readonly StackPart[];
}

export interface FeedPlan {
  readonly pools: readonly Pool[];
  /** Every engine that can fire, in assembly order. */
  readonly engines: readonly PlannedEngine[];
  /** Every RCS block, when the plan was asked to include them (RCS in use); otherwise empty. */
  readonly thrusters: readonly PlannedEngine[];
}

/**
 * Which tanks each engine that can fire draws on right now, given what the
 * tanks hold. With `withThrusters` (only while RCS is in use) the RCS blocks
 * draw by the same rules after the engines, joining an engine's pool where
 * they share a tank; without it the plan is exactly what it was before RCS
 * existed, so a vessel whose RCS is idle has the same pools.
 */
export function feedPlan(assembly: Assembly, propellant: PropellantState, withThrusters = false): FeedPlan {
  const { engines: engineList, thrusters: thrusterList, dropStage } = topology(assembly);
  const engines = withThrusters && thrusterList.length > 0 ? [...engineList, ...thrusterList] : engineList;
  const held = (tank: StackPart) => propellant[tank.instanceId] ?? 0;

  const tierOf = (reach: readonly StackPart[]): StackPart[] => {
    const full = reach.filter((tank) => held(tank) > 0);
    const soonest = full.reduce((lowest, tank) => Math.min(lowest, dropStage.get(tank.instanceId) ?? Infinity), Infinity);
    return full.filter((tank) => (dropStage.get(tank.instanceId) ?? Infinity) === soonest);
  };
  const tiers = engines.map(({ reach }) => tierOf(reach));
  // Milestone A: an engine that burns antimatter too draws on two pools, and burns only when both hold something.
  const antimatterTiers = engines.map((engine) => ('antimatterReach' in engine && engine.antimatterReach ? tierOf(engine.antimatterReach) : null));
  antimatterTiers.forEach((traps, index) => {
    if (traps && (traps.length === 0 || tiers[index]!.length === 0)) {
      tiers[index] = [];
      antimatterTiers[index] = [];
    }
  });

  const pools: { tanks: StackPart[]; ids: Set<string> }[] = [];
  /** Joins engines whose tiers share a tank into pools appended to `pools`; gives each engine its pool index, or null. */
  const poolsFor = (engineTiers: readonly (readonly StackPart[] | null)[]): (number | null)[] => {
    const group = engineTiers.map((_, index) => index);
    const find = (index: number): number => (group[index] === index ? index : (group[index] = find(group[index]!)));
    const firstUser = new Map<string, number>();
    engineTiers.forEach((tier, index) => {
      for (const tank of tier ?? []) {
        const other = firstUser.get(tank.instanceId);
        if (other === undefined) firstUser.set(tank.instanceId, index);
        else group[find(index)] = find(other);
      }
    });
    const poolOfGroup = new Map<number, number>();
    return engineTiers.map((tier, index) => {
      if (!tier || tier.length === 0) return null;
      const root = find(index);
      let pool = poolOfGroup.get(root);
      if (pool === undefined) {
        pool = pools.length;
        poolOfGroup.set(root, pool);
        pools.push({ tanks: [], ids: new Set() });
      }
      const target = pools[pool]!;
      for (const tank of tier) {
        if (!target.ids.has(tank.instanceId)) {
          target.ids.add(tank.instanceId);
          target.tanks.push(tank);
        }
      }
      return pool;
    });
  };
  // Engines whose tiers share a tank join one pool. The trap pools come after every fuel pool, so a plan without antimatter
  // engines is exactly what it always was.
  const matterPools = poolsFor(tiers);
  const trapPools = antimatterTiers.some((traps) => traps !== null) ? poolsFor(antimatterTiers) : null;
  const planned = engines.map(({ part }, index): PlannedEngine => {
    const base = { part, pool: matterPools[index]!, tier: tiers[index]! };
    const traps = antimatterTiers[index];
    return traps ? { ...base, antimatterPool: trapPools![index]!, antimatterTier: traps } : base;
  });

  return {
    pools: pools.map(({ tanks }) => ({ tanks, amountKg: tanks.reduce((sum, tank) => sum + held(tank), 0) })),
    engines: engines === engineList ? planned : planned.slice(0, engineList.length),
    thrusters: engines === engineList ? [] : planned.slice(engineList.length),
  };
}

/** Drains each pool to `remainingKg[i]`, every tank of a pool by the same fraction. */
export function drainPools(propellant: PropellantState, pools: readonly Pool[], remainingKg: readonly number[]): PropellantState {
  const drained: Record<string, number> = { ...propellant };
  pools.forEach((pool, index) => {
    if (pool.amountKg <= 0) return;
    const fraction = Math.max(remainingKg[index]!, 0) / pool.amountKg;
    for (const tank of pool.tanks) drained[tank.instanceId] = (propellant[tank.instanceId] ?? 0) * fraction;
  });
  return drained;
}

/**
 * Adds an engine's mass flow (kg/s) to the flows out of a plan's pools: all of it to its pool, or, for an engine that burns
 * antimatter too (Milestone A), its antimatter share to its trap pool and the rest to its fuel pool. For every other engine this is
 * the plain addition it always was.
 */
export function addEngineFlow(flows: number[], engine: PlannedEngine, flowKgS: number): void {
  const pool = engine.pool!;
  if (engine.antimatterPool == null) {
    flows[pool] = flows[pool]! + flowKgS;
    return;
  }
  const share = engine.part.def.engine?.antimatter?.share ?? 0;
  flows[pool] = flows[pool]! + flowKgS * (1 - share);
  flows[engine.antimatterPool] = flows[engine.antimatterPool]! + flowKgS * share;
}
