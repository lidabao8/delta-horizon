import { describe, expect, it } from 'vitest';
import { CloudRingView } from './cloudField';

describe('the map cloud ring culls to the wedge on screen (2026-12-13)', () => {
  it('shows a few slices for a narrow wedge, and all of them for the whole world', () => {
    const ring = new CloudRingView('cull-test', 640_000, 70_000);
    const slices = () => ring.container.children.filter((child) => child.label !== 'shapes');
    ring.cull({ fromRad: 0.1, toRad: 0.2 }, 0);
    const shown = ring.container.children.filter((child) => child.visible).length;
    expect(shown).toBeLessThan(10);
    ring.cull(null, 0);
    expect(slices().every((child) => child.visible)).toBe(true);
    ring.destroy();
  });
});
