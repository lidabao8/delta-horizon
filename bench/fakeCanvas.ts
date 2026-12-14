/**
 * Bench support only: a do-nothing canvas so the views can be built in Node.
 * Textures drawn once (glows, gradients) cost nothing here; text measures as
 * 0.6 em per character. Install with installFakeCanvas() before importing views.
 */
function context2d(canvas: { width: number; height: number }): unknown {
  const target: Record<string, unknown> = {
    canvas,
    measureText: (text: string) => {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font ?? '10px'))?.[1] ?? 10);
      return { width: text.length * size * 0.6, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2, fontBoundingBoxAscent: size * 0.8, fontBoundingBoxDescent: size * 0.2 };
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createPattern: () => ({}),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    font: '10px sans-serif',
  };
  return new Proxy(target, {
    get: (t, key) => (key in t ? t[key as string] : () => {}),
    set: (t, key, value) => ((t[key as string] = value), true),
  });
}

class FakeCanvasElement {}

function fakeCanvas(): unknown {
  const canvas = Object.assign(new FakeCanvasElement(), { width: 300, height: 150, style: {} }) as unknown as Record<string, unknown>;
  canvas.getContext = (kind: string) => (kind === '2d' ? context2d(canvas as { width: number; height: number }) : null);
  canvas.toDataURL = () => '';
  canvas.addEventListener = () => {};
  return canvas;
}

export function installFakeCanvas(): void {
  const g = globalThis as Record<string, unknown>;
  if (g.document) return;
  g.document = {
    createElement: (tag: string) => (tag === 'canvas' ? fakeCanvas() : { style: {}, appendChild: () => {}, setAttribute: () => {} }),
    fonts: { add: () => {}, check: () => true, ready: Promise.resolve() },
    addEventListener: () => {},
    body: { appendChild: () => {} },
  };
  g.window ??= globalThis;
  g.HTMLCanvasElement = FakeCanvasElement;
  g.CanvasRenderingContext2D = class {};
}
