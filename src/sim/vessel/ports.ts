import type { Assembly, StackPart } from './assemble';

/**
 * Docking ports (Milestone 7). A stack port's open face points along the
 * vessel's axis, toward whichever end has nothing attached: up (toward the
 * nose) on top of a column, down at the bottom. A port with parts on both
 * ends has no open face. A side port's open face points outward, across the
 * axis: `left` is the vessel's positive across.
 */
export type PortFacing = 'up' | 'down' | 'left' | 'right';

/** Which way a docking port's open face points, or null for a part that is not a port, or a port closed on both ends. */
export function portFacing(assembly: Assembly, port: StackPart): PortFacing | null {
  const kind = port.def.dockingPort?.kind;
  if (!kind) return null;
  if (kind === 'side') return port.acrossM > 0 ? 'left' : 'right';
  const neighbours = assembly.allParts.filter(
    (part) => part.column === port.column && (part.instanceId === port.parentId || part.parentId === port.instanceId),
  );
  const above = neighbours.some((part) => part.centreM > port.centreM);
  const below = neighbours.some((part) => part.centreM < port.centreM);
  if (above && below) return null;
  return above ? 'down' : 'up';
}

/** The vessel's docking ports with an open face, and where each points. */
export function openPorts(assembly: Assembly): { readonly part: StackPart; readonly facing: PortFacing }[] {
  const ports: { part: StackPart; facing: PortFacing }[] = [];
  for (const part of assembly.allParts) {
    const facing = portFacing(assembly, part);
    if (facing) ports.push({ part, facing });
  }
  return ports;
}
