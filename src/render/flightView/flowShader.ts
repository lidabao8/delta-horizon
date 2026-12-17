import { Container, GlProgram, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { FLOW_ROWS, type FlowRows } from './flowRows';

/**
 * The flow shader (2026-12-17, step 2 of the smooth flow effects): the re-entry envelope, the hot rim and its halo, the vapor shell
 * and the shock envelope drawn by a fragment shader from the vessel's real silhouette (`flowRows.ts`), so they fit any shape with
 * soft edges and nothing to tear or overlap. One quad per effect layer, in the flow frame (x downstream, y across); colours match
 * the shapes they replace in `flowFx.ts`. Rays and sparks stay shapes. When WebGL 2 can't build the shader, `flowShaderAvailable`
 * says no and the flight view draws the shapes instead.
 */

export type FlowShaderMode = 'glow' | 'rim' | 'aero';
const MODE_INDEX: Record<FlowShaderMode, number> = { glow: 0, rim: 1, aero: 2 };

const vertex = /* glsl */ `
in vec2 aPosition;
out vec2 vPos;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uDomain;

void main(void) {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  // The quad is the unit square scaled to the domain by its transform; vPos is the flow frame in metres.
  vPos = uDomain.xy + aPosition * uDomain.zw;
}
`;

const ROW_VECS = FLOW_ROWS / 2;

const fragment = /* glsl */ `
precision highp float;
in vec2 vPos;
out vec4 finalColor;

uniform vec4 uColor;
uniform int uMode;
// Rows: (front, back) of row 2i in xy, of row 2i + 1 in zw.
uniform vec4 uRows[${ROW_VECS}];
// yMin, yMax, the silhouette's front and back.
uniform vec4 uSpan;
// Re-entry: alpha (fade × brightness), envelope length, spread, lead.
uniform vec4 uLook;
// Re-entry: rim thickness, colour shift (0..1), shimmer (-1..1), unused.
uniform vec4 uLook2;
// Aero: vapor, shock, tan(Mach angle), widest x.
uniform vec4 uAero;
// Aero: vapor length, vapor flare (outer width over inner), shock length, nose y.
uniform vec4 uAero2;

const int ROWS = ${FLOW_ROWS};
const float EMPTY = 1.0e4;

vec2 rowAt(int i) {
  vec4 v = uRows[i / 2];
  return (i - (i / 2) * 2) == 0 ? v.xy : v.zw;
}

// The silhouette's (front, back) across the flow at y, between rows; an empty place gives front > back.
vec2 profileAt(float y) {
  float span = max(uSpan.y - uSpan.x, 1.0e-4);
  float f = (y - uSpan.x) / span * float(ROWS - 1);
  if (f < -0.5 || f > float(ROWS - 1) + 0.5) return vec2(EMPTY, -EMPTY);
  f = clamp(f, 0.0, float(ROWS - 1));
  int i0 = int(floor(f));
  int i1 = min(i0 + 1, ROWS - 1);
  float t = f - float(i0);
  vec2 a = rowAt(i0);
  vec2 b = rowAt(i1);
  bool ea = a.x > a.y;
  bool eb = b.x > b.y;
  if (ea && eb) return vec2(EMPTY, -EMPTY);
  if (ea) return t > 0.5 ? b : vec2(EMPTY, -EMPTY);
  if (eb) return t < 0.5 ? a : vec2(EMPTY, -EMPTY);
  return mix(a, b, t);
}

// Soft fall-off past the silhouette's outermost rows, so its sides have no hard edge.
float sideCover(float y, float aa) {
  float rowH = max(uSpan.y - uSpan.x, 1.0e-4) / float(ROWS - 1);
  float soft = 0.75 * rowH + aa;
  return smoothstep(uSpan.x - soft, uSpan.x + 0.25 * rowH, y) * (1.0 - smoothstep(uSpan.y - 0.25 * rowH, uSpan.y + soft, y));
}

// Premultiplied "over": a on top of b.
vec4 over(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }
vec4 pm(vec3 rgb, float a) { return vec4(rgb * a, a); }

// Five-stop ramps (straight colour, alpha), the same stops as the shapes' gradients.
vec4 ramp(float t, vec4 c0, vec4 c1, vec4 c2, vec4 c3, vec4 c4, vec3 o) {
  if (t < o.x) return mix(c0, c1, t / o.x);
  if (t < o.y) return mix(c1, c2, (t - o.x) / (o.y - o.x));
  if (t < o.z) return mix(c2, c3, (t - o.y) / (o.z - o.y));
  return mix(c3, c4, clamp((t - o.z) / (1.0 - o.z), 0.0, 1.0));
}
vec4 envelopeBase(float t) {
  return ramp(t, vec4(1.0, 0.925, 0.784, 0.88), vec4(1.0, 0.588, 0.275, 0.56), vec4(1.0, 0.353, 0.471, 0.35), vec4(0.667, 0.275, 0.902, 0.22), vec4(0.353, 0.235, 0.784, 0.0), vec3(0.09, 0.3, 0.6));
}
vec4 envelopeHot(float t) {
  return ramp(t, vec4(1.0, 0.988, 0.922, 0.88), vec4(1.0, 0.745, 0.333, 0.56), vec4(1.0, 0.431, 0.588, 0.35), vec4(0.725, 0.353, 0.941, 0.2), vec4(0.392, 0.275, 0.824, 0.0), vec3(0.12, 0.35, 0.68));
}
vec4 envelopeViolet(float t) {
  return ramp(t, vec4(1.0, 0.863, 0.824, 0.82), vec4(1.0, 0.451, 0.412, 0.5), vec4(0.863, 0.294, 0.725, 0.33), vec4(0.529, 0.216, 0.922, 0.22), vec4(0.275, 0.176, 0.725, 0.0), vec3(0.14, 0.4, 0.7));
}
vec4 rimColor(float u) {
  return u < 0.4 ? mix(vec4(1.0, 0.98, 0.941, 1.0), vec4(1.0, 0.91, 0.729, 0.96), u / 0.4) : mix(vec4(1.0, 0.91, 0.729, 0.96), vec4(1.0, 0.808, 0.91, 0.8), (u - 0.4) / 0.6);
}
vec4 haloColor(float u) {
  return u < 0.45 ? mix(vec4(1.0, 0.675, 0.306, 1.0), vec4(1.0, 0.408, 0.157, 0.9), u / 0.45) : mix(vec4(1.0, 0.408, 0.157, 0.9), vec4(1.0, 0.29, 0.588, 0.7), (u - 0.45) / 0.55);
}
vec4 airColor(float t) {
  return t < 0.25 ? mix(vec4(1.0, 1.0, 1.0, 0.62), vec4(0.922, 0.949, 1.0, 0.24), t / 0.25) : mix(vec4(0.922, 0.949, 1.0, 0.24), vec4(0.863, 0.91, 1.0, 0.0), clamp((t - 0.25) / 0.75, 0.0, 1.0));
}

// How much of the silhouette, swept downstream by distances d0..d1 and stretched across the flow by "stretch" about "pivot",
// covers this point (0..1, soft-edged).
float swept(vec2 p, float d0, float d1, float pivot, float stretch, float lead, float aa) {
  float yq = pivot + (p.y - pivot) / max(stretch, 0.05);
  vec2 r = profileAt(yq);
  if (r.x > r.y) return 0.0;
  float soft = max(0.5 * (d1 - d0), 0.5 * aa) + aa;
  float inFront = smoothstep(r.x - lead + d0 - soft, r.x - lead + d0 + soft, p.x);
  float inBack = 1.0 - smoothstep(r.y + d1 - soft, r.y + d1 + soft, p.x);
  return inFront * inBack * sideCover(yq, aa * max(stretch, 1.0));
}

// A band on the face the air hits, from "inside" (m into the hull) to "outside" (m upstream of it), brightest at the face.
float faceBand(vec2 p, vec2 r, float inside, float outside, float aa) {
  float dist = r.x - p.x;
  return smoothstep(-inside - aa, 0.0, dist) * (1.0 - smoothstep(0.15 * outside, outside + aa, dist));
}

void main(void) {
  vec2 p = vPos;
  float aa = fwidth(p.x) + fwidth(p.y);
  float front = uSpan.z;
  float depth = max(0.1, uSpan.w - uSpan.z);
  float midY = 0.5 * (uSpan.x + uSpan.y);
  vec4 c = vec4(0.0);

  if (uMode == 0 || uMode == 1) {
    float L = max(uLook.y, 0.1);
    float thick = uLook2.x;
    vec2 r = profileAt(p.y);
    float expose = 0.0;
    float u = 1.0;
    if (r.x <= r.y) {
      u = clamp((r.x - front) / (depth * 0.65), 0.0, 1.0);
      expose = 1.0 - u;
    }
    float side = sideCover(p.y, aa);
    if (uMode == 1) {
      // The white-hot rim: thin, on the face itself.
      float th = thick * expose;
      float band = th > 1.0e-4 ? faceBand(p, r, 0.2 * th, th, aa) * side : 0.0;
      c = pm(rimColor(u).rgb, rimColor(u).a * band * clamp(uLook.x * (0.82 + 0.12 * uLook2.z), 0.0, 1.0));
    } else {
      // The envelope: the silhouette swept back, flaring to "spread" a third of the way and narrowing toward the tail.
      float spread = uLook.z;
      float cover = 0.0;
      const int N = 28;
      for (int k = 0; k < N; k++) {
        float f0 = float(k) / float(N);
        float f1 = float(k + 1) / float(N);
        float d0 = f0 * f0 * L;
        float d1 = f1 * f1 * L;
        float t = 0.5 * (d0 + d1) / L;
        float stretch = 1.0 + (spread - 1.0) * smoothstep(0.0, 0.35, t) - 0.45 * spread * smoothstep(0.35, 1.0, t);
        cover = max(cover, swept(p, d0, d1, midY, stretch, uLook.w, aa));
        if (cover > 0.999) break;
      }
      float tt = clamp((p.x - front) / L, 0.0, 1.0);
      float shift = uLook2.y;
      float baseA = clamp(uLook.x * (0.64 + 0.18 * (1.0 - abs(shift - 0.5) * 2.0)), 0.0, 1.0);
      float accentA = clamp(uLook.x * abs(shift - 0.5) * 0.85, 0.0, 1.0);
      vec4 base = envelopeBase(tt);
      vec4 accent = shift >= 0.5 ? envelopeHot(tt) : envelopeViolet(tt);
      vec4 env = over(pm(accent.rgb, accent.a * accentA * cover), pm(base.rgb, base.a * baseA * cover));
      // The halo: orange to magenta, wider than the rim, on the same face.
      float th = thick * expose;
      float halo = th > 1.0e-4 ? faceBand(p, r, 0.6 * th, 2.8 * th, aa) * side : 0.0;
      float haloA = clamp(uLook.x * (0.44 + 0.12 * uLook2.z), 0.0, 1.0);
      c = over(pm(haloColor(u).rgb, haloColor(u).a * halo * haloA), env);
    }
  } else {
    // The shock envelope: the silhouette swept back from a little ahead of it, opening at the Mach angle about the nose.
    float halfW = max(0.2, 0.5 * (uSpan.y - uSpan.x));
    float Ls = max(uAero2.z, 0.1);
    vec4 shock = vec4(0.0);
    if (uAero.y > 0.005) {
      float cover = 0.0;
      const int N = 20;
      for (int k = 0; k < N; k++) {
        float f0 = float(k) / float(N);
        float f1 = float(k + 1) / float(N);
        float d0 = f0 * f0 * Ls;
        float d1 = f1 * f1 * Ls;
        float stretch = 1.0 + uAero.z * 0.5 * (d0 + d1) / halfW;
        cover = max(cover, swept(p, d0, d1, uAero2.w, stretch, 0.04 * Ls / 2.2, aa));
        if (cover > 0.999) break;
      }
      float tt = clamp((p.x - front) / Ls, 0.0, 1.0);
      vec4 col = airColor(tt);
      shock = pm(col.rgb, col.a * cover * 0.75 * uAero.y);
    }
    // The vapor shell: from the widest section, each row's width flaring back (a square-root bell) and fading.
    vec4 vapor = vec4(0.0);
    if (uAero.x > 0.005) {
      float Lv = max(uAero2.x, 0.1);
      float uu = (p.x - uAero.w) / Lv;
      if (uu > -0.05 && uu < 1.05) {
        float stretch = 1.05 + (uAero2.y - 1.05) * sqrt(clamp(uu, 0.0, 1.0));
        float yq = midY + (p.y - midY) / stretch;
        vec2 r = profileAt(yq);
        float cover = r.x <= r.y ? sideCover(yq, aa * stretch) : 0.0;
        cover *= smoothstep(-0.05, 0.02, uu);
        vec4 col = airColor(clamp(uu, 0.0, 1.0));
        vapor = pm(col.rgb, col.a * cover * min(1.0, 1.1 * uAero.x));
      }
    }
    c = over(vapor, shock);
  }
  finalColor = c * uColor.a;
}
`;

let program: GlProgram | null = null;
let available: boolean | undefined;

/**
 * Whether this browser can build the flow shader: compiled once in a throwaway WebGL 2 context (no in tests or without a
 * document). The dev build can force the simple shapes with `window.__dhFlowShader = false`.
 */
export function flowShaderAvailable(): boolean {
  if (typeof window !== 'undefined' && (window as unknown as { __dhFlowShader?: boolean }).__dhFlowShader === false) return false;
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
        console.warn('Flow shader did not compile; drawing the flow effects as shapes.', gl.getShaderInfoLog(shader));
        return null;
      }
      return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, `#version 300 es\nprecision highp float;\n${vertex}`);
    const fs = compile(gl.FRAGMENT_SHADER, `#version 300 es\n${fragment}`);
    if (vs && fs) {
      const linked = gl.createProgram();
      if (linked) {
        gl.attachShader(linked, vs);
        gl.attachShader(linked, fs);
        gl.linkProgram(linked);
        available = Boolean(gl.getProgramParameter(linked, gl.LINK_STATUS));
        if (!available) console.warn('Flow shader did not link; drawing the flow effects as shapes.', gl.getProgramInfoLog(linked));
      }
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    available = false;
  }
  return available;
}

/** One effect layer's quad for one vessel: a container turned to the flow, holding the mesh scaled to the effect's domain. */
export class FlowFxQuad {
  /** Place it at the vessel's centre, turned to the flow (`flowRotation`), like the effect shapes. */
  readonly container = new Container();
  private readonly mesh: Mesh<MeshGeometry, Shader>;
  private readonly uniforms: Record<string, unknown>;

  constructor(mode: FlowShaderMode) {
    program ??= GlProgram.from({ vertex, fragment, name: 'flow-fx' });
    const shader = new Shader({
      glProgram: program,
      resources: {
        flowUniforms: {
          uDomain: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
          uMode: { value: MODE_INDEX[mode], type: 'i32' },
          uRows: { value: new Float32Array(ROW_VECS * 4), type: 'vec4<f32>', size: ROW_VECS },
          uSpan: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLook: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLook2: { value: new Float32Array(4), type: 'vec4<f32>' },
          uAero: { value: new Float32Array(4), type: 'vec4<f32>' },
          uAero2: { value: new Float32Array(4), type: 'vec4<f32>' },
        },
      },
    });
    this.uniforms = (shader.resources as { flowUniforms: { uniforms: Record<string, unknown> } }).flowUniforms.uniforms;
    const geometry = new MeshGeometry({ positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    this.mesh = new Mesh({ geometry, shader });
    this.container.addChild(this.mesh);
  }

  set visible(on: boolean) {
    this.container.visible = on;
  }

  /** The area the effect may cover, in the flow frame (m): the quad is drawn over it and nowhere else. */
  setDomain(x0: number, y0: number, x1: number, y1: number): void {
    const w = Math.max(1e-3, x1 - x0);
    const h = Math.max(1e-3, y1 - y0);
    this.mesh.position.set(x0, y0);
    this.mesh.scale.set(w, h);
    (this.uniforms.uDomain as Float32Array).set([x0, y0, w, h]);
  }

  setRows(rows: FlowRows): void {
    const out = this.uniforms.uRows as Float32Array;
    for (let i = 0; i < FLOW_ROWS; i += 1) {
      out[i * 2] = rows.front[i]!;
      out[i * 2 + 1] = rows.back[i]!;
    }
    (this.uniforms.uSpan as Float32Array).set([rows.yMin, rows.yMax, rows.frontMin, rows.backMax]);
  }

  /** Re-entry: alpha, envelope length (m), spread, how far the envelope leads the face (m), rim thickness (m), colour shift, shimmer. */
  setReentry(alpha: number, lengthM: number, spread: number, leadM: number, thickM: number, colorShift: number, shimmer: number): void {
    (this.uniforms.uLook as Float32Array).set([alpha, lengthM, spread, leadM]);
    (this.uniforms.uLook2 as Float32Array).set([thickM, colorShift, shimmer, 0]);
  }

  /** Aero: strengths, tan of the Mach angle, where the vapor starts, its length and flare, the shock's length and the nose's y. */
  setAero(vapor: number, shock: number, tanMach: number, widestX: number, vaporLengthM: number, vaporFlare: number, shockLengthM: number, noseY: number): void {
    (this.uniforms.uAero as Float32Array).set([vapor, shock, tanMach, widestX]);
    (this.uniforms.uAero2 as Float32Array).set([vaporLengthM, vaporFlare, shockLengthM, noseY]);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
