import { Container, GlProgram, Mesh, MeshGeometry, type Renderer, Shader } from 'pixi.js';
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

// Both stages start with the GLSL ES 3.00 line: PixiJS only compiles a shader as WebGL 2 GLSL when the source names that version,
// and treats any other source as GLSL ES 1.00 (2026-12-17 fix: without it the live site's compile failed and nothing was drawn).
const vertex = /* glsl */ `#version 300 es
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

const fragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 vPos;
out vec4 finalColor;

uniform vec4 uColor;
uniform int uMode;
// Rows: (front, back) of row 2i in xy, of row 2i + 1 in zw.
uniform vec4 uRows[${ROW_VECS}];
// yMin, yMax, the silhouette's front and back.
uniform vec4 uSpan;
// Each row's exposure to the oncoming air (flowRows.ts), four rows a vector.
uniform vec4 uExpose[${FLOW_ROWS / 4}];
// Re-entry: alpha (fade × brightness), envelope length, spread, lead.
uniform vec4 uLook;
// Re-entry: rim thickness, colour shift (0..1), shimmer (-1..1), unused.
uniform vec4 uLook2;
// Aero: vapor, shock, tan(Mach angle), widest x.
uniform vec4 uAero;
// Aero: vapor length, vapor flare (outer width over inner), shock length, air streaks.
uniform vec4 uAero2;
// Animation: wall-clock time (s), how much the texture moves (0 with reduced flashing), seed, unused.
uniform vec4 uAnim;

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

// Between two colour stops, eased so the colour has no corner at a stop (a plain straight blend shows a band there).
vec4 ease(vec4 a, vec4 b, float f) { return mix(a, b, smoothstep(0.0, 1.0, clamp(f, 0.0, 1.0))); }

// Five-stop ramps (straight colour, alpha), the same stops as the shapes' gradients.
vec4 ramp(float t, vec4 c0, vec4 c1, vec4 c2, vec4 c3, vec4 c4, vec3 o) {
  if (t < o.x) return ease(c0, c1, t / o.x);
  if (t < o.y) return ease(c1, c2, (t - o.x) / (o.y - o.x));
  if (t < o.z) return ease(c2, c3, (t - o.y) / (o.z - o.y));
  return ease(c3, c4, (t - o.z) / (1.0 - o.z));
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
  return u < 0.4 ? ease(vec4(1.0, 0.98, 0.941, 1.0), vec4(1.0, 0.91, 0.729, 0.96), u / 0.4) : ease(vec4(1.0, 0.91, 0.729, 0.96), vec4(1.0, 0.808, 0.91, 0.8), (u - 0.4) / 0.6);
}
vec4 haloColor(float u) {
  return u < 0.45 ? ease(vec4(1.0, 0.675, 0.306, 1.0), vec4(1.0, 0.408, 0.157, 0.9), u / 0.45) : ease(vec4(1.0, 0.408, 0.157, 0.9), vec4(1.0, 0.29, 0.588, 0.7), (u - 0.45) / 0.55);
}
vec4 airColor(float t) {
  return t < 0.25 ? ease(vec4(1.0, 1.0, 1.0, 0.62), vec4(0.922, 0.949, 1.0, 0.24), t / 0.25) : ease(vec4(0.922, 0.949, 1.0, 0.24), vec4(0.863, 0.91, 1.0, 0.0), (t - 0.25) / 0.75);
}

float rowY(int j) { return uSpan.x + (uSpan.y - uSpan.x) * float(j) / float(ROWS - 1); }
float exposeAt(int j) {
  vec4 v = uExpose[j / 4];
  int k = j - (j / 4) * 4;
  return k == 0 ? v.x : k == 1 ? v.y : k == 2 ? v.z : v.w;
}
bool emptyRow(vec2 r) { return r.x > r.y; }

// How far p is from the segment a-b, and where along it (0..1) the nearest point lies.
vec2 segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1.0e-8), 0.0, 1.0);
  return vec2(length(p - a - ab * t), t);
}

// Inside the silhouette (soft-edged, 0..1), and the front of p's own row.
float bodyMask(vec2 p, vec2 r, float aa) {
  if (emptyRow(r)) return 0.0;
  return smoothstep(r.x - aa, r.x + aa, p.x) * (1.0 - smoothstep(r.y - aa, r.y + aa, p.x)) * sideCover(p.y, aa);
}

// Smooth maximum: like max(a, b), but it rounds the crease where two pieces cross over a width k, so no edge shows a corner.
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + 0.25 * k * h * h;
}
float rowStep() { return max(uSpan.y - uSpan.x, 1.0e-3) / float(ROWS - 1); }

// The face the air meets, as one continuous line (2026-12-17, third round): piece j runs from row j's front to row j + 1's
// when both have one, and a front with no neighbour on either side is a single point. For p it gives the front's x level with
// p (fx), how far p lies across the flow beyond the piece's ends (off, 0 beside it), the exposure there (ex), and the piece's
// two ends. Neighbouring pieces share their ends, so every field built from them is continuous: no beads at the rows.
bool facePiece(int j, vec2 p, out float fx, out float off, out float ex, out vec2 a, out vec2 b) {
  vec2 r = rowAt(j);
  if (emptyRow(r)) return false;
  bool hasNext = j + 1 < ROWS && !emptyRow(rowAt(j + 1));
  bool hasPrev = j > 0 && !emptyRow(rowAt(j - 1));
  if (!hasNext && hasPrev) return false;
  float y0 = rowY(j);
  float e0 = exposeAt(j);
  a = vec2(r.x, y0);
  b = a;
  float e1 = e0;
  if (hasNext) {
    b = vec2(rowAt(j + 1).x, rowY(j + 1));
    e1 = exposeAt(j + 1);
  }
  float s = b.y > a.y ? clamp((p.y - a.y) / (b.y - a.y), 0.0, 1.0) : 0.0;
  fx = mix(a.x, b.x, s);
  off = abs(p.y - clamp(p.y, a.y, b.y));
  ex = mix(e0, e1, s);
  return true;
}

// The glow round the exposed face: the strongest of the pieces' (exposure × fall-off with distance), so it is continuous; its
// colour leans to the pieces that light p most. Returns (glow 0..1, colour position 0 = white-hot .. 1 = cool).
vec2 faceGlow(vec2 p, float inner, float outer) {
  float best = 0.0;
  float wSum = 0.0;
  float uSum = 0.0;
  for (int j = 0; j < ROWS; j++) {
    float fx; float off; float ex; vec2 a; vec2 b;
    if (!facePiece(j, p, fx, off, ex, a, b)) continue;
    vec2 seg = segment(p, a, b);
    float exAt = mix(exposeAt(j), j + 1 < ROWS ? exposeAt(j + 1) : exposeAt(j), b == a ? 0.0 : seg.y);
    float g = exAt * (1.0 - smoothstep(inner, outer, seg.x));
    best = max(best, g);
    float w = g * g * g * g;
    wSum += w;
    uSum += w * (1.0 - exAt);
  }
  return vec2(best, wSum > 1.0e-6 ? uSum / wSum : 1.0);
}

// The envelope the face sheds downstream: a wedge opening at "slope" behind the face, "r0" wide at the face; m inside its
// edge (negative outside).
float envelope(vec2 p, float slope, float r0) {
  float best = -1.0e9;
  float k = 2.0 * rowStep();
  for (int j = 0; j < ROWS; j++) {
    float fx; float off; float ex; vec2 a; vec2 b;
    if (!facePiece(j, p, fx, off, ex, a, b)) continue;
    float dx = p.x - fx;
    // Ahead of the face it falls off with the distance ahead, so nothing shows upstream.
    best = smax(best, slope * max(dx, 0.0) + r0 * clamp(dx / r0 + 1.0, 0.0, 1.0) + min(dx + r0, 0.0) - off, k);
  }
  return best;
}

// The shock: a cone at the Mach angle behind the face, its tip rounded and standing "standoff" ahead (x: m inside its edge);
// and in y, the same for a narrow wedge that holds the air streaks.
vec2 shockCone(vec2 p, float slope, float standoff, float streakSlope) {
  vec2 best = vec2(-1.0e9);
  float k = 2.0 * rowStep();
  for (int j = 0; j < ROWS; j++) {
    float fx; float off; float ex; vec2 a; vec2 b;
    if (!facePiece(j, p, fx, off, ex, a, b)) continue;
    float dx = p.x - fx;
    best.x = smax(best.x, slope * (dx + standoff) - (sqrt(off * off + standoff * standoff) - standoff), k);
    best.y = smax(best.y, streakSlope * max(dx, 0.0) + min(dx, 0.0) - off, k);
  }
  return best;
}

// Smooth value noise (quintic, so it has no creases) for the flowing texture: it moves continuously in space and time.
float hash21(vec2 q) {
  q = fract(q * vec2(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
float vnoise(vec2 q) {
  vec2 i = floor(q);
  vec2 f = fract(q);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Texture carried downstream at "speed" (m/s), "along" m long and "across" m wide; 0..1.
float flowTexture(vec2 p, float along, float across, float speed) {
  vec2 q = vec2((p.x - uAnim.x * speed) / along, p.y / across) + uAnim.z;
  return 0.65 * vnoise(q) + 0.35 * vnoise(q * 2.03 + vec2(17.1, 5.3));
}

void main(void) {
  vec2 p = vPos;
  float aa = fwidth(p.x) + fwidth(p.y);
  float front = uSpan.z;
  float midY = 0.5 * (uSpan.x + uSpan.y);
  float halfW = max(0.2, 0.5 * (uSpan.y - uSpan.x));
  vec2 own = profileAt(p.y);
  // Nothing is drawn over the parts themselves but the thin hot layer on the face: the effects start at the outline.
  float body = bodyMask(p, own, aa);
  float ownEx = 0.0;
  if (!emptyRow(own)) {
    float f = (p.y - uSpan.x) / max(uSpan.y - uSpan.x, 1.0e-4) * float(ROWS - 1);
    int i0 = int(clamp(floor(f), 0.0, float(ROWS - 1)));
    int i1 = min(i0 + 1, ROWS - 1);
    ownEx = mix(exposeAt(i0), exposeAt(i1), clamp(f - float(i0), 0.0, 1.0));
  }
  float inFace = p.x - own.x;
  vec4 c = vec4(0.0);

  if (uMode == 0 || uMode == 1) {
    float L = max(uLook.y, 0.1);
    float thick = max(uLook2.x, 1.0e-3);
    float lead = uLook.w;
    if (uMode == 1) {
      // The white-hot rim: a thin line on the exposed face, a little into the hull and a little out.
      vec2 face = faceGlow(p, 0.15 * thick, thick + aa);
      float outside = face.x;
      float inside = ownEx * (1.0 - smoothstep(0.0, 0.2 * thick * ownEx + aa, inFace));
      float band = mix(outside, inside, body);
      float u = mix(face.y, 1.0 - ownEx, body);
      c = pm(rimColor(u).rgb, rimColor(u).a * band * clamp(uLook.x * (0.82 + 0.12 * uLook2.z), 0.0, 1.0));
    } else {
      // The envelope: shed from the face, flaring to "spread" a third of the way back and narrowing toward the tail.
      float spread = uLook.z;
      float t = clamp((p.x - front) / L, 0.0, 1.0);
      float r0 = lead + 0.5 * thick;
      float slope = 0.1 + (spread - 1.0) * halfW / (0.35 * L);
      float width = halfW * (spread - 0.45 * spread * smoothstep(0.35, 1.0, t));
      float inside = min(envelope(p, slope, r0), width - abs(p.y - midY));
      float edge = 0.4 * (r0 + slope * max(0.0, p.x - front)) + aa;
      float cover = smoothstep(0.0, edge, inside) * (1.0 - body) * (1.0 - smoothstep(0.8, 1.0, t));
      // Plasma streaming back: a soft texture carried downstream, in place of separate rays and sparks.
      float tex = flowTexture(p, 0.12 * L + 0.2, 0.18 * halfW + 0.05, 1.2 * L + 2.0);
      cover *= mix(1.0, 0.75 + 0.5 * tex, uAnim.y * smoothstep(0.0, 0.15, t));
      float shift = uLook2.y;
      float baseA = clamp(uLook.x * (0.64 + 0.18 * (1.0 - abs(shift - 0.5) * 2.0)), 0.0, 1.0);
      float accentA = clamp(uLook.x * abs(shift - 0.5) * 0.85, 0.0, 1.0);
      vec4 base = envelopeBase(t);
      vec4 accent = shift >= 0.5 ? envelopeHot(t) : envelopeViolet(t);
      vec4 env = over(pm(accent.rgb, accent.a * accentA * cover), pm(base.rgb, base.a * baseA * cover));
      // The halo: orange to magenta, wider than the rim, round the exposed face.
      vec2 face = faceGlow(p, 0.42 * thick, 2.8 * thick + aa);
      float outside = face.x;
      float inside2 = ownEx * (1.0 - smoothstep(0.0, 0.6 * thick * ownEx + aa, inFace));
      float halo = mix(outside, inside2, body);
      float u = mix(face.y, 1.0 - ownEx, body);
      float haloA = clamp(uLook.x * (0.44 + 0.12 * uLook2.z), 0.0, 1.0);
      c = over(pm(haloColor(u).rgb, haloColor(u).a * halo * haloA), env);
    }
  } else {
    float Ls = max(uAero2.z, 0.1);
    float sizeM = Ls / 2.2;
    vec4 shock = vec4(0.0);
    vec2 cone = vec2(-1.0e9);
    if (uAero.y > 0.005 || uAero2.w > 0.005) cone = shockCone(p, max(uAero.z, 0.1), 0.04 * sizeM, 0.12);
    if (uAero.y > 0.005) {
      // The shock (2026-12-17, made easy to see): a bright line where the cone meets the open air, never thinner than about
      // two pixels, a soft glow either side of it, and the whole cone lightly filled, so it reads against any sky.
      float d = cone.x;
      float w = max(0.035 * sizeM + 0.02 * max(0.0, p.x - front), 2.0 * aa);
      float line = exp(-(d / w) * (d / w));
      float glow = exp(-(d / (4.0 * w)) * (d / (4.0 * w)));
      float inside = smoothstep(-w, w, d) * (1.0 - body);
      float fade = 1.0 - smoothstep(0.5, 1.0, clamp((p.x - front) / Ls, 0.0, 1.0));
      float a = uAero.y * fade * min(1.0, 0.85 * line + 0.25 * glow + 0.16 * inside);
      shock = pm(vec3(0.922, 0.949, 1.0), a);
    }
    // Air streaks: faint lines carried back along the hull at high dynamic pressure, from the whole face, not from points.
    vec4 streaks = vec4(0.0);
    if (uAero2.w > 0.005) {
      float wedge = smoothstep(-0.04 * sizeM, 0.04 * sizeM, cone.y) * (1.0 - body);
      float along = clamp((p.x - front) / Ls, 0.0, 1.0);
      float fade = smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.4, 1.0, along));
      float tex = flowTexture(p, 0.6 * sizeM + 0.3, 0.05 * sizeM + 0.02, 2.5 * Ls + 4.0);
      float lines = smoothstep(0.45, 0.9, mix(0.6, tex, max(uAnim.y, 0.35)));
      streaks = pm(vec3(0.902, 0.941, 1.0), uAero2.w * 0.32 * wedge * fade * lines);
    }
    // The vapor shell: a bell from the widest section, flaring back and fading, round the outside of the hull.
    vec4 vapor = vec4(0.0);
    if (uAero.x > 0.005) {
      float Lv = max(uAero2.x, 0.1);
      float uu = (p.x - uAero.w) / Lv;
      if (uu > -0.05 && uu < 1.05) {
        float reach = halfW * (1.05 + (uAero2.y - 1.05) * sqrt(clamp(uu, 0.0, 1.0)));
        float cover = (1.0 - smoothstep(0.8 * reach, reach + aa, abs(p.y - midY))) * smoothstep(-0.05, 0.02, uu) * (1.0 - body);
        vec4 col = airColor(clamp(uu, 0.0, 1.0));
        vapor = pm(col.rgb, col.a * cover * min(1.0, 1.1 * uAero.x));
      }
    }
    c = over(streaks, over(vapor, shock));
  }
  finalColor = c * uColor.a;
}
`;

let program: GlProgram | null = null;
let available: boolean | undefined;

function flowProgram(): GlProgram {
  return GlProgram.from({ vertex, fragment, name: 'flow-fx' });
}

/**
 * The check in the renderer itself, the first time a flow quad is drawn: the renderer must be WebGL 2 and PixiJS's own program
 * must have linked. If not, `flowShaderAvailable` says no from then on and the flight view goes back to the shapes.
 */
function checkInRenderer(renderer: Renderer): void {
  if (available === false || checkedInRenderer) return;
  checkedInRenderer = true;
  try {
    const r = renderer as unknown as {
      type?: number;
      gl?: WebGL2RenderingContext;
      context?: { webGLVersion?: number };
      shader?: { _getProgramData?: (p: GlProgram) => { program?: WebGLProgram } };
    };
    const gl = r.gl;
    const data = program && r.shader?._getProgramData ? r.shader._getProgramData(program) : undefined;
    const linked = Boolean(gl && data?.program && gl.getProgramParameter(data.program, gl.LINK_STATUS));
    if (r.context?.webGLVersion !== 2 || !linked) {
      console.warn('Flow shader could not run in this renderer; drawing the flow effects as shapes.');
      available = false;
    }
  } catch {
    available = false;
  }
}
let checkedInRenderer = false;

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
    // The exact sources PixiJS will compile, after its own steps (version line, precision, program name).
    program ??= flowProgram();
    const vs = compile(gl.VERTEX_SHADER, program.vertex ?? '');
    const fs = compile(gl.FRAGMENT_SHADER, program.fragment ?? '');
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

/** The GLSL sources as written, for tests. */
export const flowShaderSource = { vertex, fragment };

/** One effect layer's quad for one vessel: a container turned to the flow, holding the mesh scaled to the effect's domain. */
export class FlowFxQuad {
  /** Place it at the vessel's centre, turned to the flow (`flowRotation`), like the effect shapes. */
  readonly container = new Container();
  private readonly mesh: Mesh<MeshGeometry, Shader>;
  private readonly uniforms: Record<string, unknown>;

  constructor(mode: FlowShaderMode) {
    program ??= flowProgram();
    const shader = new Shader({
      glProgram: program,
      resources: {
        flowUniforms: {
          uDomain: { value: new Float32Array([0, 0, 1, 1]), type: 'vec4<f32>' },
          uMode: { value: MODE_INDEX[mode], type: 'i32' },
          uRows: { value: new Float32Array(ROW_VECS * 4), type: 'vec4<f32>', size: ROW_VECS },
          uSpan: { value: new Float32Array(4), type: 'vec4<f32>' },
          uExpose: { value: new Float32Array(FLOW_ROWS), type: 'vec4<f32>', size: FLOW_ROWS / 4 },
          uLook: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLook2: { value: new Float32Array(4), type: 'vec4<f32>' },
          uAero: { value: new Float32Array(4), type: 'vec4<f32>' },
          uAero2: { value: new Float32Array(4), type: 'vec4<f32>' },
          uAnim: { value: new Float32Array(4), type: 'vec4<f32>' },
        },
      },
    });
    this.uniforms = (shader.resources as { flowUniforms: { uniforms: Record<string, unknown> } }).flowUniforms.uniforms;
    const geometry = new MeshGeometry({ positions: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    this.mesh = new Mesh({ geometry, shader });
    this.container.addChild(this.mesh);
    this.container.onRender = (renderer: Renderer): void => checkInRenderer(renderer);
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
    (this.uniforms.uExpose as Float32Array).set(rows.expose);
  }

  /** Re-entry: alpha, envelope length (m), spread, how far the envelope leads the face (m), rim thickness (m), colour shift, shimmer. */
  setReentry(alpha: number, lengthM: number, spread: number, leadM: number, thickM: number, colorShift: number, shimmer: number): void {
    (this.uniforms.uLook as Float32Array).set([alpha, lengthM, spread, leadM]);
    (this.uniforms.uLook2 as Float32Array).set([thickM, colorShift, shimmer, 0]);
  }

  /** Aero: strengths, tan of the Mach angle, where the vapor starts, its length and flare, the shock's length, air streaks (0..1). */
  setAero(vapor: number, shock: number, tanMach: number, widestX: number, vaporLengthM: number, vaporFlare: number, shockLengthM: number, streaks: number): void {
    (this.uniforms.uAero as Float32Array).set([vapor, shock, tanMach, widestX]);
    (this.uniforms.uAero2 as Float32Array).set([vaporLengthM, vaporFlare, shockLengthM, streaks]);
  }

  /**
   * The flowing texture: wall-clock seconds (smooth at any time warp), how much it moves and varies (0..1; 0 with reduced
   * flashing), and a per-vessel seed so two craft don't look the same.
   */
  setAnim(timeS: number, motion: number, seed: number): void {
    (this.uniforms.uAnim as Float32Array).set([timeS % 1000, motion, seed, 0]);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
