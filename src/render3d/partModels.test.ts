import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import bodiesJson from '../../data/bodies.json';
import careerJson from '../../data/career.json';
import partsJson from '../../data/parts.json';
import starterRocketJson from '../../data/starter-rocket.json';
import techJson from '../../data/tech.json';
import tuningJson from '../../data/tuning.json';
import type { Blueprint } from '../sim/data/blueprintSchema';
import { loadCatalog } from '../sim/data/catalog';
import { assemble } from '../sim/vessel/assemble';
import { blueprintFromStack, type StackEntry } from '../sim/vessel/blueprint';
import { defaultParams } from '../sim/vessel/builder';
import { profile } from '../render/partLighting';
import { buildAssemblyModel, lathePoints } from './partModels';

const catalog = loadCatalog({ parts: partsJson, bodies: bodiesJson, tuning: tuningJson, career: careerJson, tech: techJson });
const single = (partId: string) => {
  const p = defaultParams(catalog, partId);
  return assemble(blueprintFromStack(partId, [{ id: 'part', partId, ...(p ? { params: p } : {}) } as StackEntry]), catalog);
};

describe('3D part models', () => {
  it('builds a model for every visible part', () => {
    for (const part of catalog.partList.filter((p) => !p.retired)) {
      const model = buildAssemblyModel(single(part.id), { segments: 8 });
      let meshes = 0;
      model.traverse((o) => {
        if (o instanceof Mesh) meshes += 1;
      });
      expect(meshes, part.id).toBeGreaterThan(0);
      const size = new Box3().setFromObject(model).getSize(new Vector3());
      expect(Number.isFinite(size.x) && size.y > 0, part.id).toBe(true);
    }
  });

  it('follows the 2D outline: a lathe closed on the axis, as wide as the widest frustum', () => {
    const tank = single('tank').core[0]!;
    const points = lathePoints(tank);
    expect(points[0]!.x).toBe(0);
    expect(points[points.length - 1]!.x).toBe(0);
    const widest = Math.max(...profile(tank).flatMap((piece) => [piece.r0, piece.r1]));
    expect(Math.max(...points.map((p) => p.x))).toBeCloseTo(widest, 9);
    expect(points[points.length - 1]!.y).toBeCloseTo(tank.heightM, 9);
  });

  it('stands a rocket as tall as its stack, with nothing out of the plane but the round bodies', () => {
    const assembly = assemble(starterRocketJson as unknown as Blueprint, catalog);
    const box = new Box3().setFromObject(buildAssemblyModel(assembly, { segments: 16 }));
    const top = Math.max(...assembly.allParts.map((p) => p.centreM + p.heightM / 2));
    const bottom = Math.min(...assembly.allParts.map((p) => p.centreM - p.heightM / 2));
    expect(box.max.y).toBeCloseTo(top, 1);
    expect(box.min.y).toBeCloseTo(bottom, 1);
    const widest = Math.max(...assembly.allParts.map((p) => p.diameterM));
    // Tank bands stand 0.8% proud of the tank.
    expect(box.max.z).toBeLessThanOrEqual((widest / 2) * 1.01);
  });

  it('marks engines with their nozzle, for the plumes', () => {
    const model = buildAssemblyModel(single('engine-a'), { segments: 8 });
    const engine = model.children.find((child) => child.userData.engine)!;
    expect(engine.userData.engine.kind).toBe('standard');
    expect(engine.userData.engine.exitRadiusM).toBeGreaterThan(0.1);
  });
});
