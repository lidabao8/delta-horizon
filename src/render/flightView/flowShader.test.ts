import { DOMAdapter, GlProgram } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { flowShaderSource } from './flowShader';

describe('flow shader sources', () => {
  // 2026-12-17: PixiJS compiles a shader as GLSL ES 3.00 only when its source names that version; without it the live site
  // compiled the flow shader as GLSL ES 1.00, which failed, and nothing was drawn.
  it('name GLSL ES 3.00 on the first line of both stages', () => {
    expect(flowShaderSource.vertex.startsWith('#version 300 es\n')).toBe(true);
    expect(flowShaderSource.fragment.startsWith('#version 300 es\n')).toBe(true);
  });

  it('keep GLSL ES 3.00 after PixiJS prepares them', () => {
    // Node has no canvas: a stand-in with no WebGL lets PixiJS fall back to its default precision.
    const adapter = DOMAdapter.get();
    const createCanvas = adapter.createCanvas;
    adapter.createCanvas = (() => ({ getContext: () => null })) as unknown as typeof adapter.createCanvas;
    let program: GlProgram;
    try {
      program = new GlProgram({ vertex: flowShaderSource.vertex, fragment: flowShaderSource.fragment, name: 'flow-fx-test' });
    } finally {
      adapter.createCanvas = createCanvas;
    }
    expect(program.vertex!.startsWith('#version 300 es')).toBe(true);
    expect(program.fragment!.startsWith('#version 300 es')).toBe(true);
    // The ES 1.00 stand-ins PixiJS adds for old shaders must not be there.
    expect(program.fragment).not.toContain('gl_FragColor');
    expect(program.vertex).not.toContain('#define in attribute');
  });

  // 2026-12-17 (third round): the face is one continuous line and the plasma and air streaks are a texture that moves on
  // wall-clock time, so the shader needs the animation uniform; the single-nearest-face pick, which jumped between pieces, is gone.
  it('read the animation uniform and build the face from continuous pieces', () => {
    expect(flowShaderSource.fragment).toContain('uniform vec4 uAnim;');
    expect(flowShaderSource.fragment).not.toContain('nearestFace(');
  });

  // Sixth round: the lines follow smooth curves by true distance (even width, no zig-zag along the row pieces), and every quad
  // fades out before its edges, so no straight cut-off shows.
  it('reads the smooth curves and fades out before the quad edges', () => {
    expect(flowShaderSource.fragment).toContain('uniform vec4 uCurves[');
    expect(flowShaderSource.fragment).toContain('curveDistance(');
    expect(flowShaderSource.fragment).not.toContain('facePiece(');
    expect(flowShaderSource.fragment).toContain('domainFade(p)');
  });
});
