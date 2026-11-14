import { describe, expect, it } from 'vitest';
import { boosterRocket } from '../../sim/testing/designs';
import { legLander } from '../../sim/testing/landers';
import { testSim } from '../../sim/testing/sim';
import { assemble } from '../../sim/vessel/assemble';
import { deployedLegs } from '../../sim/vessel/massProps';
import { engineStatus } from '../../sim/world/advanceVessel';
import { spawnOnPad } from '../../sim/world/spawn';
import { activeVessel, emptyWorld } from '../../sim/world/state';
import { stepWorld } from '../../sim/world/step';
import { LEG_PAD_M, legPose, legsOutFraction } from './legs';
import { drawnX, plumeSources } from './vesselGraphic';

const sim = testSim();
const deployTimeS = sim.catalog.tuning.legs.deployTimeS;

describe('plumes', () => {
  it('a vessel with two lit side engines and its core engine has three plumes, each at its own nozzle', () => {
    let world = spawnOnPad(emptyWorld(), boosterRocket(), 'cradle', sim).world;
    world = stepWorld(world, [{ type: 'stage' }, { type: 'setThrottle', value: 1 }], sim).world;
    const vessel = activeVessel(world)!;
    const assembly = assemble(vessel.blueprint, sim.catalog);
    const burning = engineStatus(vessel, assembly).burningEngines.map(({ engine, output }) => ({ id: engine.part.instanceId, output }));
    const plumes = plumeSources(assembly, burning);
    expect(plumes.map((plume) => plume.id).sort()).toEqual(['be-l', 'be-r', 'engine']);
    const byId = Object.fromEntries(plumes.map((plume) => [plume.id, plume]));
    // The left booster (positive across in the sim) is drawn on the left: negative x.
    expect(byId['be-l']!.x).toBeLessThan(0);
    expect(byId['be-r']!.x).toBe(-byId['be-l']!.x);
    expect(byId['engine']!.x).toBe(-0);
    for (const plume of plumes) {
      const engine = assembly.allParts.find((part) => part.instanceId === plume.id)!;
      expect(plume.y).toBe(engine.bottomM);
      expect(plume.x).toBe(drawnX(engine));
      expect(plume.output).toBe(1);
    }
  });

  it('an engine that has flamed out, or is not lit, has none while the others keep theirs', () => {
    const assembly = assemble(boosterRocket(), sim.catalog);
    expect(plumeSources(assembly, [{ id: 'engine', output: 0.6 }])).toEqual([
      expect.objectContaining({ id: 'engine', output: 0.6 }),
    ]);
    expect(plumeSources(assembly, [])).toEqual([]);
    expect(plumeSources(assembly, [{ id: 'be-l', output: 0 }])).toEqual([]);
  });
});

describe('landing legs as drawn', () => {
  const assembly = assemble(legLander(), sim.catalog);
  const leg = assembly.sideParts.find((part) => part.instanceId === 'leg-l')!;

  it('swing out and in over the deploy time, from the vessel’s leg state', () => {
    expect(legsOutFraction({ deployed: true, changedAtS: null }, 50, deployTimeS)).toBe(1);
    expect(legsOutFraction({ deployed: false, changedAtS: null }, 50, deployTimeS)).toBe(0);
    expect(legsOutFraction({ deployed: true, changedAtS: 10 }, 10 + deployTimeS / 2, deployTimeS)).toBeCloseTo(0.5, 12);
    expect(legsOutFraction({ deployed: false, changedAtS: 10 }, 10 + deployTimeS / 4, deployTimeS)).toBeCloseTo(0.75, 12);
    expect(legsOutFraction({ deployed: true, changedAtS: 10 }, 10 + 2 * deployTimeS, deployTimeS)).toBe(1);
  });

  it('fully out, stand where the sim puts the feet; folded, lie within the leg as mounted', () => {
    const sim3 = deployedLegs(assembly).find((candidate) => candidate.id === 'leg-l')!;
    const out = legPose(assembly, leg, 1);
    // The underside of the pad is the sim's foot, and its outer edge is the sim's foot's outer edge.
    expect(out.foot.y).toBe(sim3.footM);
    expect(out.foot.x + out.outward * (out.padWidthM / 2)).toBeCloseTo(-sim3.footAcrossM, 12);
    // The left leg is drawn on the left, and reaches outwards.
    expect(out.outward).toBe(-1);
    expect(out.foot.x).toBeLessThan(drawnX(leg));
    const folded = legPose(assembly, leg, 0);
    expect(folded.foot.y).toBe(leg.bottomM);
    expect(folded.foot.x).toBe(drawnX(leg));
    expect(folded.foot.y + LEG_PAD_M).toBeLessThan(leg.bottomM + leg.heightM);
  });

  it('pass smoothly between, the foot moving down and out as the legs deploy', () => {
    const poses = [0, 0.25, 0.5, 0.75, 1].map((f) => legPose(assembly, leg, f));
    for (let i = 1; i < poses.length; i += 1) {
      expect(poses[i]!.foot.y).toBeLessThan(poses[i - 1]!.foot.y);
      expect(poses[i]!.foot.x).toBeLessThan(poses[i - 1]!.foot.x);
      expect(poses[i]!.hinge).toEqual(poses[0]!.hinge);
    }
  });
});
