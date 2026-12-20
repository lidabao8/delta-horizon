import { Container, Filter, GlProgram, Rectangle, type FilterSystem, type Renderer, type RenderSurface, type Texture } from 'pixi.js';
import { SHADOW_RADII } from './flightView/compactLook';

/**
 * 2026-12-20 (the user: "fix all of them", the black hole look): gravitational lensing round the Maw, as a WebGL filter over the
 * background sky (the star field, the far stars and the star's glow). Drawing only: nothing here changes the sim.
 *
 * Each pixel near the Maw shows the sky from where a point lens bends its light: a pixel at distance θ from the lens centre shows
 * the sky at β = θ (1 − θE² / θ²) (the point-lens equation, sources at infinity). A star behind the hole is stretched into arcs
 * round the Einstein radius θE and seen a second time inside it on the far side; no light comes from inside the shadow. Surface
 * brightness is kept, so stars brighten only by growing into arcs, as real lensed stars do.
 *
 * The game is a side view, so there is no true distance from the eye to the hole. The eye is taken to stand above the view at
 * `OBSERVER_HEIGHT` times the view's half diagonal (a narrow lens, about 28°), which gives θE = √(2 r_s H) in the plane of the hole:
 * zoomed out the ring grows in metres but shrinks against the screen, as a far observer would see it.
 *
 * The lens is drawn in the map, where the Maw is seen: the flight view's widest zoom (a few thousand km) is far smaller than the
 * shadow (about 7.7 million km in radius), so there the Maw keeps its shapes (`compactLook.ts`).
 *
 * When WebGL 2 can't build the shader, `lensShaderAvailable` says no and the views keep the plain shapes and the map adds a faint ring at the Einstein radius.
 * The dev build can force the shapes with `window.__dhLensShader = false`.
 */

/** The eye's height above the view, in view half diagonals. */
export const OBSERVER_HEIGHT = 4;

/** The Einstein radius (m) in the plane of a hole of Schwarzschild radius `rsM`, seen in a view `viewHalfDiagonalM` across (half). */
export function einsteinRadiusM(rsM: number, viewHalfDiagonalM: number): number {
  return Math.sqrt(2 * rsM * OBSERVER_HEIGHT * Math.max(0, viewHalfDiagonalM));
}

/** A lens on screen: its centre, Einstein radius and shadow radius, in screen pixels. */
export interface ScreenLens {
  readonly x: number;
  readonly y: number;
  readonly einsteinPx: number;
  readonly shadowPx: number;
}

/** The Einstein ring never sits closer to the shadow's edge than this (a share of the shadow radius), so zoomed in close it hugs it. */
export const MIN_RING_OVER_SHADOW = 1.15;

/**
 * A hole's lens on screen from its centre (px), its Schwarzschild radius in px and its Einstein radius in px: the shadow at √27/2
 * Schwarzschild radii, and the ring kept just outside it.
 */
export function screenLens(x: number, y: number, rsPx: number, einsteinPx: number): ScreenLens {
  const shadowPx = SHADOW_RADII * rsPx;
  return { x, y, shadowPx, einsteinPx: Math.max(einsteinPx, MIN_RING_OVER_SHADOW * shadowPx) };
}

/** Below this the bending moves no star by a visible amount, and the filter is left off. */
const MIN_SHIFT_PX = 0.5;
/** The most the filter's area grows past the screen on each side (px), so the sky the lens pulls in from off screen is there. */
const MAX_PAD_PX = 1024;

/**
 * Whether a lens needs the filter this frame, and if so the area to filter (screen pixels): the screen, grown by the Einstein
 * radius (the furthest an outer image's light is pulled from), capped. Null when it moves no pixel visibly, or when the whole
 * screen is inside the shadow (black anyway).
 */
export function lensArea(lens: ScreenLens, screenWidth: number, screenHeight: number): { x: number; y: number; width: number; height: number } | null {
  if (!(lens.einsteinPx > 1) || !Number.isFinite(lens.x) || !Number.isFinite(lens.y)) return null;
  // The nearest and the furthest screen points from the lens centre.
  const nx = Math.min(Math.max(lens.x, 0), screenWidth) - lens.x;
  const ny = Math.min(Math.max(lens.y, 0), screenHeight) - lens.y;
  const near = Math.hypot(nx, ny);
  const fx = Math.max(Math.abs(lens.x), Math.abs(screenWidth - lens.x));
  const fy = Math.max(Math.abs(lens.y), Math.abs(screenHeight - lens.y));
  if (Math.hypot(fx, fy) <= lens.shadowPx) return null;
  // Outside the Einstein radius a point moves by θE² / θ toward the centre: too little to see once far enough off screen.
  if (near > lens.einsteinPx && (lens.einsteinPx * lens.einsteinPx) / near < MIN_SHIFT_PX) return null;
  const pad = Math.min(MAX_PAD_PX, Math.ceil(lens.einsteinPx));
  return { x: -pad, y: -pad, width: screenWidth + 2 * pad, height: screenHeight + 2 * pad };
}

const vertex = /* glsl */ `
in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vGlobal;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform vec4 uBounds;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
  // The filter's area on screen: its bounds' corner (set by the filter each pass) plus this point's share of its size.
  vGlobal = uBounds.xy + aPosition * uOutputFrame.zw;
}
`;

const fragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
in vec2 vGlobal;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uBounds;
uniform vec4 uLens;
uniform vec4 uLook;

void main(void) {
  vec2 d = vGlobal - uLens.xy;
  float r2 = max(dot(d, d), 1e-6);
  float r = sqrt(r2);
  float re = uLens.z;
  // No light from inside the shadow.
  if (r <= uLens.w) { finalColor = vec4(0.0); return; }
  // The point-lens equation: this pixel shows the sky at β = θ (1 − θE² / θ²).
  vec2 src = uLens.xy + d * (1.0 - re * re / r2);
  vec2 uv = (src - uBounds.xy) * uInputSize.zw;
  vec4 c = vec4(0.0);
  if (uv.x >= uInputClamp.x && uv.y >= uInputClamp.y && uv.x <= uInputClamp.z && uv.y <= uInputClamp.w) c = texture(uTexture, uv);
  // The inner (second) images are squeezed toward the shadow; they fade out at its edge rather than shimmer.
  if (r < re) c *= smoothstep(uLens.w, uLens.w + 0.35 * (re - uLens.w) + 1.0, r);
  // A faint Einstein ring: the diffuse light of the whole sky behind the hole, bunched up at θE.
  float k = (r - re) / max(re * 0.08, 1.5);
  float ring = uLook.x * exp(-k * k);
  finalColor = c + vec4(vec3(0.82, 0.88, 1.0) * ring, ring);
}
`;

let program: GlProgram | null = null;
let available: boolean | undefined;
let checkedInRenderer = false;

function lensProgram(): GlProgram {
  return GlProgram.from({ vertex, fragment, name: 'lens' });
}

/** The check in the renderer itself, the first time the filter runs: WebGL 2 and a linked program, or the shapes from then on. */
function checkInRenderer(renderer: Renderer): void {
  if (available === false || checkedInRenderer) return;
  checkedInRenderer = true;
  try {
    const r = renderer as unknown as {
      gl?: WebGL2RenderingContext;
      context?: { webGLVersion?: number };
      shader?: { _getProgramData?: (p: GlProgram) => { program?: WebGLProgram } };
    };
    const gl = r.gl;
    const data = program && r.shader?._getProgramData ? r.shader._getProgramData(program) : undefined;
    const linked = Boolean(gl && data?.program && gl.getProgramParameter(data.program, gl.LINK_STATUS));
    if (r.context?.webGLVersion !== 2 || !linked) {
      console.warn('Lens shader could not run in this renderer; drawing the Maw with shapes.');
      available = false;
    }
  } catch {
    available = false;
  }
}

/**
 * Whether this browser can build the lens shader: compiled once in a throwaway WebGL 2 context (no in tests or without a document).
 */
export function lensShaderAvailable(): boolean {
  if (typeof window !== 'undefined' && (window as unknown as { __dhLensShader?: boolean }).__dhLensShader === false) return false;
  if (available !== undefined) return available;
  available = false;
  if (typeof document === 'undefined') return available;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return available;
    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn('Lens shader did not compile; drawing the Maw with shapes.', gl.getShaderInfoLog(shader));
        return null;
      }
      return shader;
    };
    // The exact sources PixiJS will compile, after its own steps.
    program ??= lensProgram();
    const vs = compile(gl.VERTEX_SHADER, program.vertex ?? '');
    const fs = compile(gl.FRAGMENT_SHADER, program.fragment ?? '');
    if (vs && fs) {
      const linked = gl.createProgram();
      if (linked) {
        gl.attachShader(linked, vs);
        gl.attachShader(linked, fs);
        gl.linkProgram(linked);
        available = Boolean(gl.getProgramParameter(linked, gl.LINK_STATUS));
        if (!available) console.warn('Lens shader did not link; drawing the Maw with shapes.', gl.getProgramInfoLog(linked));
      }
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    available = false;
  }
  return available;
}

/** The GLSL sources as written, for tests. */
export const lensShaderSource = { vertex, fragment };

/** The faint Einstein ring's strength (premultiplied alpha at its peak). */
export const RING_GLOW = 0.07;

export class LensFilter extends Filter {
  constructor() {
    program ??= lensProgram();
    super({
      glProgram: program,
      resolution: 'inherit',
      resources: {
        lensUniforms: {
          uBounds: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLens: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLook: { value: new Float32Array([RING_GLOW, 0, 0, 0]), type: 'vec4<f32>' },
        },
      },
    });
  }

  private get uniforms(): Record<string, unknown> {
    return (this.resources as { lensUniforms: { uniforms: Record<string, unknown> } }).lensUniforms.uniforms;
  }

  /** Records where on screen this pass covers, checks the program once, then runs the shader. */
  override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
    const bounds = (filterManager as unknown as { _activeFilterData?: { bounds: { minX: number; minY: number } } })._activeFilterData?.bounds;
    if (bounds) {
      const b = this.uniforms.uBounds as Float32Array;
      b[0] = bounds.minX;
      b[1] = bounds.minY;
    }
    filterManager.applyFilter(this, input, output, clearMode);
    checkInRenderer(filterManager.renderer as Renderer);
  }

  setLens(lens: ScreenLens): void {
    (this.uniforms.uLens as Float32Array).set([lens.x, lens.y, lens.einsteinPx, lens.shadowPx]);
  }
}

/**
 * The sky behind a view, with the lens over it when one is on screen. Put `container` where the star layer's container was, with
 * the star layer inside it; its own transform stays the identity, so the filter's area is in screen pixels.
 */
export class SkyLens {
  readonly container = new Container();
  private filter: LensFilter | null = null;
  private readonly area = new Rectangle();
  private on = false;

  constructor(sky: Container) {
    this.container.addChild(sky);
  }

  /** Whether the shader draws the lens (false: the views draw their shapes instead). */
  get shaderOn(): boolean {
    return lensShaderAvailable();
  }

  /** The lens this frame, or null for none. Returns whether the filter is running. */
  update(lens: ScreenLens | null, screenWidth: number, screenHeight: number): boolean {
    const area = lens && lensShaderAvailable() ? lensArea(lens, screenWidth, screenHeight) : null;
    if (!area || !lens) {
      if (this.on) {
        this.container.filters = [];
        this.on = false;
      }
      return false;
    }
    this.filter ??= new LensFilter();
    this.filter.setLens(lens);
    this.area.x = area.x;
    this.area.y = area.y;
    this.area.width = area.width;
    this.area.height = area.height;
    this.container.filterArea = this.area;
    if (!this.on) {
      this.container.filters = [this.filter];
      this.on = true;
    }
    return true;
  }
}
