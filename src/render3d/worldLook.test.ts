import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cloudAltitudeM, makeAirShell, makeCloudShell } from './worldLook';

describe('3D worlds', () => {
  it('sizes the air shell to the top of the air, centred on the world', () => {
    const air = makeAirShell();
    air.update(new Vector3(-10, -640000, 0), new Vector3(1, 0, 0), 640000, 70000, 5600, 0x7ab6e6, 0x1f4f9c);
    expect(air.mesh.scale.x).toBe(710000);
    expect(air.mesh.position.y).toBe(-640000);
  });

  it('keeps clouds low, and inside thin air', () => {
    expect(cloudAltitudeM(70000)).toBe(4000);
    expect(cloudAltitudeM(20000)).toBe(2000);
    const clouds = makeCloudShell();
    clouds.update(new Vector3(), new Vector3(0, 1, 0), 644000, 0.3, 0xffffff);
    expect(clouds.mesh.scale.x).toBe(644000);
  });
});
