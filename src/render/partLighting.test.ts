import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../sim/testing/catalog';
import { assemble } from '../sim/vessel/assemble';
import { AMBIENT, MAX_SHAPES, lightInDrawing, litShapes, packShapes, shadeAt } from './partLighting';

describe('dynamic part lighting', () => {
  it('turns the light with the vessel: a sun abeam of the nose lights one side, and the other side when the vessel turns round', () => {
    // Nose pointing up (π/2), sun to the right (0): the light points along the drawing's +x.
    const right = lightInDrawing(0, Math.PI / 2);
    // The light is tipped toward the viewer (in-plane share 0.75, Milestone LF), so an abeam sun lights along +x by 0.75.
    expect(right[0]).toBeGreaterThan(0.7);
    expect(Math.abs(right[1])).toBeLessThan(1e-9);
    // The same sun with the nose pointing down: the light is now on the drawing's −x side.
    const turned = lightInDrawing(0, -Math.PI / 2);
    expect(turned[0]).toBeLessThan(-0.7);
    // A sun straight ahead of the nose lights along the axis.
    expect(lightInDrawing(1.2, 1.2)[1]).toBeGreaterThan(0.7);
    for (const l of [right, turned]) expect(Math.hypot(...l)).toBeCloseTo(1, 9);
  });

  it('shades a cylinder round: bright on the side facing the sun, down to the ambient on the far side, and only the ambient in shadow', () => {
    const light = lightInDrawing(0, Math.PI / 2);
    const lit = shadeAt(0.8, 0, light, 1);
    const far = shadeAt(-0.95, 0, light, 1);
    expect(lit).toBeGreaterThan(far + 0.5);
    expect(far).toBeCloseTo(AMBIENT, 1);
    for (const u of [-0.9, 0, 0.9]) expect(shadeAt(u, 0, light, 0)).toBe(AMBIENT);
    // Moving the sun to the other side swaps them.
    const other = lightInDrawing(Math.PI, Math.PI / 2);
    expect(shadeAt(-0.8, 0, other, 1)).toBeCloseTo(lit, 9);
  });

  it('lights a cone by its slope: a nose cone (narrowing upward) is brighter with the sun ahead than a straight tank', () => {
    const ahead = lightInDrawing(Math.PI / 2, Math.PI / 2);
    expect(shadeAt(0, 0.6, ahead, 1)).toBeLessThan(shadeAt(0, -0.6, ahead, 1));
    expect(shadeAt(0, -0.6, ahead, 1)).toBeGreaterThan(shadeAt(0, 0, ahead, 1));
  });

  it('gives every round part of a rocket a shape, inside the shader’s limit, at its place in the drawing', () => {
    const assembly = assemble(starterRocket(), testCatalog());
    const shapes = litShapes(assembly);
    expect(shapes.length).toBeGreaterThan(assembly.allParts.length - 1);
    expect(shapes.length).toBeLessThanOrEqual(MAX_SHAPES);
    for (const s of shapes) {
      expect(s.lengthM).toBeGreaterThan(0);
      expect(Math.hypot(s.ax, s.ay)).toBeCloseTo(1, 9);
    }
    // The tallest point of any shape is the top of the rocket.
    const top = Math.max(...shapes.map((s) => s.oy + s.ay * s.lengthM));
    expect(top).toBeCloseTo(assembly.heightM, 6);
    const { data, count } = packShapes(shapes);
    expect(count).toBe(shapes.length);
    expect(data[4]).toBeCloseTo(shapes[0]!.lengthM, 6);
  });
});
