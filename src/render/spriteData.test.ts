import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testSim } from '../sim/testing/sim';
import { spritePaths } from './sprites';

const { catalog } = testSim();
const publicDir = join(__dirname, '../../public');

/** The pixel size of a PNG file, from its header (the IHDR chunk); null if it is not a PNG. */
function pngSize(path: string): { w: number; h: number } | null {
  const bytes = readFileSync(path);
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
}

describe('part sprites match their parts', () => {
  const withSprite = Object.values(catalog.parts).filter((part) => part.sprite);

  it('exist for the first set (capsule, tank, four engines, decoupler)', () => {
    expect(withSprite.map((part) => part.id).sort()).toEqual(['capsule', 'decoupler', 'engine-a', 'engine-l', 'engine-v', 'solid-motor', 'tank']);
  });

  it('every referenced image exists and is a PNG', () => {
    for (const path of spritePaths(catalog)) {
      expect(existsSync(join(publicDir, path)), path).toBe(true);
      expect(pngSize(join(publicDir, path)), path).not.toBeNull();
    }
  });

  it('a fixed part’s image is its size in metres at its pixels per metre, within a pixel', () => {
    for (const part of withSprite.filter((p) => !p.sprite!.top)) {
      const size = pngSize(join(publicDir, part.sprite!.image))!;
      expect(Math.abs(size.w - part.diameterM * part.sprite!.pixelsPerM), `${part.id} width`).toBeLessThanOrEqual(1);
      expect(Math.abs(size.h - part.heightM * part.sprite!.pixelsPerM), `${part.id} height`).toBeLessThanOrEqual(1);
    }
  });

  it('a tank’s three pieces share one width, the diameter, and its caps fit in the shortest tank', () => {
    const tank = catalog.parts['tank']!;
    const sprite = tank.sprite!;
    const [middle, top, bottom] = [sprite.image, sprite.top!, sprite.bottom!].map((path) => pngSize(join(publicDir, path))!);
    expect(middle!.w).toBe(top!.w);
    expect(middle!.w).toBe(bottom!.w);
    expect(Math.abs(middle!.w - tank.diameterM * sprite.pixelsPerM)).toBeLessThanOrEqual(1);
    // The shortest a tank can be (its minimum length) must hold both caps.
    const minLengthM = tank.tank!.minLengthM;
    expect((top!.h + bottom!.h) / sprite.pixelsPerM, `caps against the ${minLengthM} m minimum length`).toBeLessThan(minLengthM);
  });

  it('all the images together stay under 8 MB of pixels (Milestone LF: three times the resolution)', () => {
    let pixels = 0;
    for (const path of spritePaths(catalog)) {
      const size = pngSize(join(publicDir, path))!;
      pixels += size.w * size.h * 4;
    }
    expect(pixels).toBeLessThan(8 * 1024 * 1024);
  });
});
