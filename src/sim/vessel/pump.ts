import { fuelOf, type Assembly, type PropellantState, type StackPart } from './assemble';

/**
 * Pumping propellant by hand between the tanks of one vessel (Milestone 7
 * step A7). It happens at once when asked, so it has no warp catch-up to
 * define. Pure: the command in `world/commands.ts` decides when it is allowed.
 */

/** Why two tanks cannot be pumped between, or null when they can. */
export type PumpBlocker = 'sameTank' | 'notATank' | 'otherFuel' | 'walled' | null;

/**
 * Whether a part stops propellant moving through it: a stack decoupler, a
 * radial decoupler without crossfeed, and a docking port. A radial decoupler
 * with crossfeed lets the player pump either way.
 */
export const stopsPumping = (part: StackPart): boolean =>
  Boolean(part.def.decoupler) || (Boolean(part.def.radialDecoupler) && !part.crossfeed) || Boolean(part.def.dockingPort);

/**
 * The tanks connected to `fromId` without passing a part that stops pumping
 * (the tank itself included). A docked port (Milestone 7b step B7) lets the
 * pump through to the port it is docked to, so propellant crosses a dock;
 * engines still never draw across one.
 */
export function pumpableTanks(assembly: Assembly, fromId: string): StackPart[] {
  const byId = new Map(assembly.allParts.map((part) => [part.instanceId, part]));
  const start = byId.get(fromId);
  if (!start) return [];
  const children = new Map<string, StackPart[]>();
  for (const part of assembly.allParts) {
    if (part.parentId === null) continue;
    children.set(part.parentId, [...(children.get(part.parentId) ?? []), part]);
  }
  const docked = new Map<string, string>();
  for (const dock of assembly.docks ?? []) {
    docked.set(dock.hostPortId, dock.portId);
    docked.set(dock.portId, dock.hostPortId);
  }
  const seen = new Set<string>([start.instanceId]);
  const queue: StackPart[] = [start];
  const tanks: StackPart[] = [];
  while (queue.length > 0) {
    const part = queue.shift()!;
    if (part.propellantCapacityKg > 0) tanks.push(part);
    // A wall is reached but not passed; a docked port is no wall, and leads on to its partner.
    const across = docked.get(part.instanceId);
    if (part !== start && stopsPumping(part) && across === undefined) continue;
    const parent = part.parentId === null ? undefined : byId.get(part.parentId);
    const dockedTo = across === undefined ? undefined : byId.get(across);
    for (const next of [...(parent ? [parent] : []), ...(children.get(part.instanceId) ?? []), ...(dockedTo ? [dockedTo] : [])]) {
      if (seen.has(next.instanceId)) continue;
      seen.add(next.instanceId);
      queue.push(next);
    }
  }
  return tanks;
}

/** Why propellant cannot be pumped from one tank to another, or null when it can. */
export function pumpBlocker(assembly: Assembly, fromId: string, toId: string): PumpBlocker {
  if (fromId === toId) return 'sameTank';
  const from = assembly.allParts.find((part) => part.instanceId === fromId);
  const to = assembly.allParts.find((part) => part.instanceId === toId);
  // A solid motor's propellant is its own and cannot be pumped into or out of it (Milestone 10).
  if (!from || !to || from.propellantCapacityKg <= 0 || to.propellantCapacityKg <= 0 || from.def.engine?.solid || to.def.engine?.solid) return 'notATank';
  // Fuels never mix (Milestone F): chemical propellant, deuterium and helium-3 move only between tanks that hold the same.
  if (fuelOf(from) !== fuelOf(to)) return 'otherFuel';
  return pumpableTanks(assembly, fromId).some((tank) => tank.instanceId === toId) ? null : 'walled';
}

/**
 * The propellant after moving up to `amountKg` (Infinity: all that fits)
 * from one tank to another: no more than the source holds, no more than the
 * destination has room for. Mass is conserved exactly: the source loses
 * exactly what the destination gains, and a source emptied is set to 0.
 * Returns the moved amount too. The caller checks `pumpBlocker` first.
 */
export function pump(
  assembly: Assembly,
  propellant: PropellantState,
  fromId: string,
  toId: string,
  amountKg: number,
): { propellant: PropellantState; movedKg: number } {
  const to = assembly.allParts.find((part) => part.instanceId === toId);
  const held = propellant[fromId] ?? 0;
  const there = propellant[toId] ?? 0;
  const room = Math.max(0, (to?.propellantCapacityKg ?? 0) - there);
  const movedKg = Math.max(0, Math.min(amountKg, held, room));
  if (movedKg <= 0) return { propellant, movedKg: 0 };
  // What leaves arrives: the destination gains movedKg, the source keeps held − movedKg (exactly 0
  // when it is all moved). The two new amounts sum to the old within the last bit of rounding.
  return { propellant: { ...propellant, [fromId]: movedKg === held ? 0 : held - movedKg, [toId]: there + movedKg }, movedKg };
}
