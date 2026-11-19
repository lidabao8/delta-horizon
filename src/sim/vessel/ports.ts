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
  // A port lying on its side has no open face the dock rules can place (docks needing a quarter turn are refused).
  if (port.turns === 1 || port.turns === 3) return null;
  if (kind === 'side') {
    // Outward from the part it is mounted on, wherever that part is (a booster's inner face, a turned partner).
    const parent = port.parentId === null ? undefined : assembly.allParts.find((part) => part.instanceId === port.parentId);
    return port.acrossM - (parent?.acrossM ?? 0) > 0 ? 'left' : 'right';
  }
  const neighbours = assembly.allParts.filter(
    (part) => part.column === port.column && (part.instanceId === port.parentId || part.parentId === port.instanceId),
  );
  const above = neighbours.some((part) => part.centreM > port.centreM);
  const below = neighbours.some((part) => part.centreM < port.centreM);
  if (above && below) return null;
  return above ? 'down' : 'up';
}

/** The vessel's docking ports with an open face, and where each points. A port already docked is not open. */
export function openPorts(assembly: Assembly): { readonly part: StackPart; readonly facing: PortFacing }[] {
  const ports: { part: StackPart; facing: PortFacing }[] = [];
  const taken = new Set((assembly.docks ?? []).flatMap((dock) => [dock.hostPortId, dock.portId]));
  for (const part of assembly.allParts) {
    if (taken.has(part.instanceId)) continue;
    const facing = portFacing(assembly, part);
    if (facing) ports.push({ part, facing });
  }
  return ports;
}

/** Where a port's open face is, in the assembly's frame: the middle of the face. */
export function faceCentre(port: StackPart, facing: PortFacing): { readonly alongM: number; readonly acrossM: number } {
  switch (facing) {
    case 'up':
      return { alongM: port.bottomM + port.heightM, acrossM: port.acrossM };
    case 'down':
      return { alongM: port.bottomM, acrossM: port.acrossM };
    case 'left':
      return { alongM: port.centreM, acrossM: port.acrossM + port.diameterM / 2 };
    case 'right':
      return { alongM: port.centreM, acrossM: port.acrossM - port.diameterM / 2 };
  }
}
