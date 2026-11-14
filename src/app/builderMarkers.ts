import type { Assembly } from '../sim/vessel/assemble';
import type { StageStats, VesselStats } from '../sim/vessel/deltaV';
import type { BuilderMarkers } from '../render/builderView/builderView';
import { fullPropellant } from '../sim/vessel/assemble';
import { massProps } from '../sim/vessel/massProps';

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
