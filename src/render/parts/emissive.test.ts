import { describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import { emissionPen, emissive } from './emissive';

/** A stand-in graphics that records what is filled. */
function recorder() {
  const log: string[] = [];
  let path: string[] = [];
  const g = {
    rect(x: number) {
      path.push(`rect${x}`);
      return g;
    },
    fill(color: number) {
      log.push(`${path.join('+')}:${color}`);
      path = [];
      return g;
    },
    stroke() {
      path = [];
      return g;
    },
    beginPath() {
      path = [];
      return g;
    },
  };
  return { g: g as unknown as Graphics, log };
}

describe('emissive parts', () => {
  it('the emission pen keeps only the fills marked as glowing, and drops the paths of the rest', () => {
    const { g, log } = recorder();
    const pen = emissionPen(g);
    pen.rect(1, 0, 1, 1).fill(0x111111);
    emissive(() => {
      pen.rect(2, 0, 1, 1).fill(0xff6a14);
    });
    pen.rect(3, 0, 1, 1).fill(0x222222);
    expect(log).toEqual(['rect2:16738836']);
  });

  it('drawn straight, a marked fill is an ordinary fill', () => {
    const { g, log } = recorder();
    emissive(() => {
      g.rect(5, 0, 1, 1).fill(1);
    });
    g.rect(6, 0, 1, 1).fill(2);
    expect(log).toEqual(['rect5:1', 'rect6:2']);
  });
});
