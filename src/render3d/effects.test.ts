import { Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { makeCanopy, makeHeatShell, makePlume, makeVaporCone, plumeColorsFor, plumeShape, setEffectStrength } from './effects';

describe('3D effects', () => {
  it('squeezes a plume long and narrow in thick air, wide and short in vacuum', () => {
    const sea = plumeShape(0.4, 'sea', 'standard');
    const vac = plumeShape(0.4, 'vacuum', 'standard');
    expect(sea.endR).toBeLessThan(sea.startR);
    expect(vac.endR).toBeGreaterThan(vac.startR);
    expect(sea.lengthM).toBeGreaterThan(vac.lengthM);
  });

  it('colors exhaust by engine family, as the 2D plumes do', () => {
    expect(plumeColorsFor('standard').outer).toBe(0xff9a3c);
    expect(plumeColorsFor('fusion').outer).toBe(0x4da6ff);
    expect(plumeColorsFor('ion').outer).toBe(0x3f78ff);
    expect(plumeColorsFor('beamCore').core).toBe(0xffffff);
  });

  it('hangs a plume below the nozzle, down the part axis', () => {
    const plume = makePlume('standard', 0.4, 'sea');
    for (const child of plume.children) expect(child.position.y).toBeLessThan(0);
  });

  it('wraps a heat shell on the same surface, just outside it', () => {
    const source = new Mesh();
    const shell = makeHeatShell(source, new Vector3(0, 2, 0), 1);
    expect(shell.geometry).toBe(source.geometry);
    expect(shell.scale.x).toBeGreaterThan(1);
  });

  it('dims an effect by its strength', () => {
    const cone = makeVaporCone(3, 0.5);
    setEffectStrength(cone, 0.2);
    expect((cone.material as unknown as { uniforms: { uStrength: { value: number } } }).uniforms.uStrength.value).toBe(0.2);
  });

  it('opens a canopy above where it hangs', () => {
    const canopy = makeCanopy(4);
    expect(canopy.children[0]!.position.y).toBeGreaterThan(0);
  });
});
