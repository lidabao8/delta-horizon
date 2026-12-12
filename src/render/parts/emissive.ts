import type { Graphics } from 'pixi.js';

/**
 * Parts that glow by themselves (2026-12-12): a hot radiator's panels give off their own light, so they must not go dark in a planet's
 * shadow the way lit paint does. A part marks the fills that glow with `emissive(() => …)`. The hull is drawn as usual (the lit
 * colour), and a second pass through `emissionPen` keeps only the marked fills, drawn over the lit hull unlit.
 */

let glowing = false;
let emissionPass = false;

/**
 * Runs `draw` as the self-lit pass (2026-12-12): parts that ask `inEmissionPass` then give the light they emit (a hot radiator's
 * dull red to orange) rather than their lit colour, so in shadow only the glow shows.
 */
export function withEmissionPass(draw: () => void): void {
  const was = emissionPass;
  emissionPass = true;
  try {
    draw();
  } finally {
    emissionPass = was;
  }
}

/** Whether the drawing under way is the self-lit pass. */
export function inEmissionPass(): boolean {
  return emissionPass;
}

/** Runs `draw` with its fills marked as glowing. */
export function emissive(draw: () => void): void {
  const was = glowing;
  glowing = true;
  try {
    draw();
  } finally {
    glowing = was;
  }
}

/**
 * A stand-in for `g` that draws only the glowing fills: every other path is dropped when it would be filled or stroked. Methods that
 * return the graphics return the stand-in, so chained calls stay on it.
 */
export function emissionPen(g: Graphics): Graphics {
  const proxy: Graphics = new Proxy(g, {
    get(target, prop) {
      if (prop === 'fill' || prop === 'stroke') {
        return (...args: unknown[]) => {
          if (glowing) (target[prop] as (...a: unknown[]) => unknown).apply(target, args);
          else target.beginPath();
          return proxy;
        };
      }
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const out = (value as (...a: unknown[]) => unknown).apply(target, args);
        return out === target ? proxy : out;
      };
    },
  });
  return proxy;
}
