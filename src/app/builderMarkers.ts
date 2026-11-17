import type { Assembly } from '../sim/vessel/assemble';
import type { StageStats, VesselStats } from '../sim/vessel/deltaV';
import type { BuilderMarkers } from '../render/builderView/builderView';
import { fullPropellant } from '../sim/vessel/assemble';
import { massProps } from '../sim/vessel/massProps';
import { faceCentre, openPorts } from '../sim/vessel/ports';

/**
 * The stage whose centre of thrust the builder marks: the one chosen in the
 * staging list (by its press number), or the first stage when none is
 * chosen. A chosen stage that burns nothing (only a parachute, say) has no
 * marker.
 */
export function markedStage(stats: VesselStats, selectedStage: number | null): StageStats | null {
  if (selectedStage === null) return stats.stages[0] ?? null;
  return stats.stages.find((stage) => stage.stage === selectedStage) ?? null;
}

/** Centre of mass full and empty, and the marked stage's centre of thrust, in drawing metres. */
export function builderMarkers(assembly: Assembly, stats: VesselStats, selectedStage: number | null): BuilderMarkers {
  const full = massProps(assembly, fullPropellant(assembly));
  const empty = massProps(assembly, {});
  const stage = markedStage(stats, selectedStage);
  const engines = stage ? assembly.allParts.filter((part) => stage.engineIds.includes(part.instanceId)) : [];
  return {
    comFull: { x: -full.comAcrossM, y: full.comM },
    comEmpty: { x: -empty.comAcrossM, y: empty.comM },
    thrust:
      stage && engines.length > 0
        ? { at: { x: -stage.thrustAcrossM, y: Math.min(...engines.map((part) => part.bottomM)) }, warning: stage.offCentre?.warning ?? false }
        : null,
  };
}

/** A docking port's marks in the builder: where its open face points, and where a partner's side port would line up. */
export interface PortMark {
  readonly at: { readonly x: number; readonly y: number };
  /** Drawing direction of the arrow (unit); zero for an alignment tick. */
  readonly dir: { readonly x: number; readonly y: number };
  readonly kind: 'face' | 'align';
}

/**
 * The marks for every docking port of an assembly, in drawing metres: an
 * arrow out of each open face, and for a side port ticks at its height on
 * both sides of the rocket (a partner's side port meets it there).
 */
export function portMarks(assembly: Assembly): PortMark[] {
  const marks: PortMark[] = [];
  for (const { part, facing } of openPorts(assembly)) {
    const face = faceCentre(part, facing);
    const dir = facing === 'up' ? { x: 0, y: 1 } : facing === 'down' ? { x: 0, y: -1 } : facing === 'left' ? { x: -1, y: 0 } : { x: 1, y: 0 };
    marks.push({ at: { x: -face.acrossM, y: face.alongM }, dir, kind: 'face' });
    if (part.def.dockingPort?.kind === 'side') {
      const reach = Math.max(...assembly.allParts.map((p) => Math.abs(p.acrossM) + p.diameterM / 2)) + 0.5;
      marks.push({ at: { x: -reach, y: part.centreM }, dir: { x: 0, y: 0 }, kind: 'align' }, { at: { x: reach, y: part.centreM }, dir: { x: 0, y: 0 }, kind: 'align' });
    }
  }
  return marks;
}
