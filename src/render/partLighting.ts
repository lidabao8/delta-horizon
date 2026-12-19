import { Filter, GlProgram, Matrix, type Container, type FilterSystem, type RenderSurface, type Texture } from 'pixi.js';
import { isSideways, type Assembly, type StackPart } from '../sim/vessel/assemble';
import { CAPSULE_TOP, noseHalf } from './parts/command';
import { engineKind, engineProfile } from './parts/engines';
import { SHIELD_RIM, shieldHalf } from './parts/recovery';
import { shroudsOf } from './flightView/shrouds';
import { leaned, leanOf } from './flightView/lean';
import { MAX_POINT_LIGHTS, WRAP, type PointLight } from './sceneLights';

/**
 * Dynamic part lighting (Milestone LF, the user's lighting requirement of 2026-11-29).
 *
 * Parts are drawn flat: their colours, panel lines, rivets and outlines, with no light or shade painted in. A WebGL filter
 * then lights every pixel of a vessel from the real direction of the sun. For each pixel it finds the part under it from
 * that part's true geometry (a solid of revolution: a cylinder, a cone or frustum, a bell in three frusta, an ogive in three),
 * rebuilds the surface normal there in three dimensions (the part's round side bulging toward the viewer), and shades it:
 * ambient + diffuse (Lambert) + a small specular highlight. The light direction is given in the vessel's own drawing frame,
 * so turning the vessel, or the sun moving, changes which side is lit; in a planet's shadow only the ambient remains.
 *
 * 2026-12-12 (the user: engine light, "realistic lighting"): the same normals also take the light of point lights (burning engines,
 * explosions, re-entry plasma; `sceneLights.ts`), each by the true 3D direction from the surface to the light and falling off with
 * distance, and not dimmed by the planet's shadow. The sun has a colour (warm when low in the air), the ambient two (a touch of the
 * sky's hue on faces turned up, of the planet's on faces turned down), and a hot hull glows by itself (`setGlow`), in shadow too.
 *
 * What this is not: it lights each surface by its own orientation only. Parts do not cast shadows on one another (a booster
 * does not darken the core beside it), and nothing self-shadows. The planet's shadow is one factor for the whole vessel (lit or
 * not, from the sim's sunlight test), not a shadow cast across it. Cast shadows between parts are a separate, optional feature
 * that is not built.
 */

/** The most shapes one vessel's lighting can know; parts beyond these are lit as flat surfaces facing the viewer. */
export const MAX_SHAPES = 96;

/**
 * One solid of revolution in the vessel's drawing frame (metres; x across with the sim's left as −x, y along the axis):
 * its base centre, its axis (unit), its length, and its radius at the base and at the far end.
 */
export interface LitShape {
  readonly ox: number;
  readonly oy: number;
  readonly ax: number;
  readonly ay: number;
  readonly lengthM: number;
  readonly rBaseM: number;
  readonly rEndM: number;
}

/** The profile of a part along its own axis, as frusta from its base (t = 0) to its top (t = 1). */
export function profile(part: StackPart): { readonly t0: number; readonly t1: number; readonly r0: number; readonly r1: number }[] {
  const d = part.diameterM;
  const half = d / 2;
  const def = part.def;
  if (def.command && !def.command.uncrewed) return [{ t0: 0, t1: 1, r0: half, r1: CAPSULE_TOP * d }];
  // Each engine form's own outline (Milestone PA): its nozzle in three frusta, then its body pieces.
  if (def.engine) return engineProfile(engineKind(def), d, part.heightM).map((piece) => ({ t0: piece.t0, t1: piece.t1, r0: piece.r0 * d, r1: piece.r1 * d }));
  if (def.shape === 'cone') {
    const r = (t: number) => d * noseHalf(t);
    return [
      { t0: 0, t1: 0.4, r0: r(0), r1: r(0.4) },
      { t0: 0.4, t1: 0.75, r0: r(0.4), r1: r(0.75) },
      { t0: 0.75, t1: 1, r0: r(0.75), r1: r(1) },
    ];
  }
  // An inflated shield (Milestone PA): its stacked rings narrow to the hub.
  if (def.heatShield?.inflatedDiameterM && d > def.diameterM * 1.3) {
    const hub = Math.min(half * 0.32, 0.55);
    return [{ t0: 0, t1: 0.8, r0: half, r1: hub }, { t0: 0.8, t1: 1, r0: hub, r1: hub }];
  }
  if (def.decoupler && part.topFraction !== undefined) return [{ t0: 0, t1: 1, r0: half, r1: half * part.topFraction }];
  if (def.shape === 'taper') return [{ t0: 0, t1: 1, r0: half, r1: half * (def.topFraction ?? 0.5) }];
  if (def.heatShield && !def.heatShield.inflatedDiameterM) {
    // The rounded dish (Milestone PA): four frusta following its curve, then the rim.
    const aspect = part.heightM / d;
    const dishT = 1 - SHIELD_RIM;
    const ts = [0, 0.12, 0.3, 0.55, 1].map((k) => k * dishT);
    const pieces = ts.slice(1).map((t1, i) => ({ t0: ts[i]!, t1, r0: half * shieldHalf(ts[i]!, aspect), r1: half * shieldHalf(t1, aspect) }));
    return [...pieces, { t0: dishT, t1: 1, r0: half, r1: half }];
  }
  if (def.dockingPort?.kind === 'stack') return [{ t0: 0, t1: 1, r0: half, r1: half * 0.8 }];
  if (def.generator) return [{ t0: 0, t1: 1, r0: half * 0.6, r1: half * 0.6 }];
  return [{ t0: 0, t1: 1, r0: half, r1: half }];
}

/** Parts with no round body to light (flat panels, struts, legs drawn apart): lit as flat surfaces. */
const flat = (part: StackPart): boolean => Boolean(part.def.leg || part.def.solar || part.def.antenna || part.def.strut || part.def.beam || part.def.radiator || part.def.rcs);

/** The lit shapes of every part of an assembly, in drawing order (a later shape wins where two overlap). */
export function litShapes(assembly: Assembly, inFlight = false): LitShape[] {
  const shapes: LitShape[] = [];
  // Surface-mounted parts have no lit shape: they sit on their host, and a shape of their own would box them in a differently shaded rectangle.
  const parts = [...assembly.sideParts, ...[...assembly.columns].reverse().flatMap((column) => [...column].reverse())];
  for (const part of parts) {
    if (flat(part)) continue;
    const cx = -part.acrossM;
    // The part's own axis in the drawing: up, down (turned end for end), or a quarter turn either way (Milestone SFS).
    let ax = 0;
    let ay = 1;
    if (isSideways(part)) {
      ax = part.turns === 1 ? -1 : 1;
      ay = 0;
    } else if (part.reversed) ay = -1;
    // Every part is placed about its centre (upright, turned end for end, lying down, or an overlay).
    let centre = { x: cx, y: part.centreM };
    // A part leaning on a slanted wall (2026-12-01) is lit where it is drawn.
    const lean = leanOf(assembly, part);
    if (lean) {
      centre = leaned(lean, centre);
      ax = -Math.sin(lean.angleRad);
      ay = Math.cos(lean.angleRad);
    }
    const ox = centre.x - (ax * part.heightM) / 2;
    const oy = centre.y - (ay * part.heightM) / 2;
    for (const piece of profile(part)) {
      const startM = piece.t0 * part.heightM;
      const lengthM = (piece.t1 - piece.t0) * part.heightM;
      if (lengthM <= 1e-6) continue;
      shapes.push({ ox: ox + ax * startM, oy: oy + ay * startM, ax, ay, lengthM, rBaseM: piece.r0, rEndM: piece.r1 });
    }
  }
  // A decoupler's shroud is a round shell: lit as itself. In the builder it stands behind the engine (the engine's shape wins over it);
  // launched it is opaque over the engine (its shape wins).
  const shrouds = shroudsOf(assembly, inFlight).map((shroud): LitShape => ({ ox: shroud.cx, oy: shroud.bottomY, ax: 0, ay: 1, lengthM: shroud.heightM, rBaseM: shroud.diameterM / 2, rEndM: shroud.topDiameterM / 2 }));
  return [...shapes, ...shrouds];
}

/** Packs shapes for the shader: two vec4 each, (ox, oy, ax, ay) and (length, rBase, rEnd, 0). */
export function packShapes(shapes: readonly LitShape[], out = new Float32Array(MAX_SHAPES * 8)): { data: Float32Array; count: number } {
  const count = Math.min(MAX_SHAPES, shapes.length);
  out.fill(0);
  for (let i = 0; i < count; i += 1) {
    const s = shapes[i]!;
    out.set([s.ox, s.oy, s.ax, s.ay, s.lengthM, s.rBaseM, s.rEndM, 0], i * 8);
  }
  return { data: out, count };
}

/**
 * The light in a vessel's drawing frame, as a unit 3-vector: the sun's direction in the plane, tipped toward the viewer
 * so the side facing the camera is lit when the sun is beside the vessel. `sunWorldRad` is the direction from the vessel to
 * the star in the body's (non-rotating) frame; `vesselAngleRad` the direction its nose points.
 */
export function lightInDrawing(sunWorldRad: number, vesselAngleRad: number): [number, number, number] {
  // The drawing's +y is the nose (world angle vesselAngleRad); its +x is a quarter turn clockwise from it.
  const rel = sunWorldRad - (vesselAngleRad - Math.PI / 2);
  const inPlane = 0.75;
  const toward = Math.sqrt(1 - inPlane * inPlane);
  return [Math.cos(rel) * inPlane, Math.sin(rel) * inPlane, toward];
}

/** The builder's light: the same model, from straight on and a little above, so the shading is the same on both sides of a part. */
export const BUILDER_LIGHT: [number, number, number] = [0, 0.3, Math.sqrt(1 - 0.3 * 0.3)];

/**
 * The brightness factor the shader applies at a point of a round surface, for tests and for reasoning about the look:
 * `u` across the part (−1 its −x edge, 1 its +x edge), `slope` dr/dalong, the light in drawing terms with the part upright.
 */
export function shadeAt(u: number, slope: number, light: readonly [number, number, number], sun: number, ambient = AMBIENT): number {
  const nz = Math.sqrt(Math.max(0, 1 - u * u));
  const len = Math.hypot(u, slope, nz);
  const n = [u / len, -slope / len, nz / len];
  const diffuse = Math.max(0, n[0]! * light[0] + n[1]! * light[1] + n[2]! * light[2]) * sun * DIFFUSE;
  return ambient + diffuse;
}

/** Light strength terms: what is left in full shadow, how strongly the sun lights, and the specular highlight. */
export const AMBIENT = 0.3;
export const DIFFUSE = 0.7;
export const SPECULAR = 0.04;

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

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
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
uniform mat3 uToLocal;
uniform vec4 uLight;
uniform vec4 uTerms;
uniform int uCount;
uniform vec4 uShapes[${MAX_SHAPES * 2}];
uniform vec4 uSunColor;
uniform vec4 uAmbUp;
uniform vec4 uAmbDown;
uniform int uLightCount;
uniform vec4 uLights[${MAX_POINT_LIGHTS * 3}];

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a <= 0.0) { finalColor = c; return; }
  vec2 p = (uToLocal * vec3(vGlobal, 1.0)).xy;
  // Default: a flat surface facing the viewer.
  vec3 n = vec3(0.0, 0.0, 1.0);
  // Depth cues painted whatever the sun does (SFS's look): the round sides fall off dark, and each solid's ends hold a thin contact shadow.
  float depth = 1.0;
  // How far the surface stands in front of the drawing's plane (m): a round part bulges toward the viewer by its radius.
  float zs = 0.0;
  for (int i = 0; i < ${MAX_SHAPES}; i++) {
    if (i >= uCount) break;
    vec4 a = uShapes[i * 2];
    vec4 b = uShapes[i * 2 + 1];
    vec2 axis = a.zw;
    vec2 across = vec2(axis.y, -axis.x);
    vec2 d = p - a.xy;
    float along = dot(d, axis);
    float len = b.x;
    if (along < -0.03 || along > len + 0.03) continue;
    float t = clamp(along / len, 0.0, 1.0);
    float r = mix(b.y, b.z, t);
    float s = dot(d, across);
    if (r <= 0.0 || abs(s) > r + 0.04) continue;
    float u = clamp(s / r, -1.0, 1.0);
    float slope = (b.z - b.y) / len;
    vec3 nl = normalize(vec3(u, -slope, sqrt(max(0.0, 1.0 - u * u))));
    n = vec3(across * nl.x + axis * nl.y, nl.z);
    zs = r * nl.z;
    // Vertical bands only: the sides fall off dark by their distance from the middle line, whatever the height, so a shadow never
    // curves round a part's corners.
    depth = 1.0 - 0.32 * pow(abs(u), 3.0);
  }
  if (uTerms.w > 1.5) { finalColor = vec4(fract(vGlobal.x / 100.0), fract(vGlobal.y / 100.0), 0.0, 1.0) * c.a; return; }
  if (uTerms.w > 0.5) { finalColor = vec4(fract(p.x), fract(p.y), n.z < 0.999 ? 1.0 : 0.0, 1.0) * c.a; return; }
  vec3 L = uLight.xyz;
  float sun = uLight.w;
  float diffuse = max(dot(n, L), 0.0) * sun * uTerms.y;
  vec3 h = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, h), 0.0), 30.0) * uTerms.z * sun;
  // Ambient: the sky's tint on faces turned up (away from the planet), the planet's on faces turned down. uAmbUp.w is the "up" x,
  // uAmbDown.w its y, in this drawing's frame.
  float up = 0.5 + 0.5 * dot(n.xy, vec2(uAmbUp.w, uAmbDown.w));
  vec3 ambient = mix(uAmbDown.rgb, uAmbUp.rgb, up) * (uTerms.x / ${AMBIENT.toFixed(4)});
  vec3 lit = (ambient + uSunColor.rgb * diffuse) * depth;
  // Point lights (engines, explosions, plasma): wrapped Lambert from the true direction to each, 1 / (1 + (d / reach)^2), and an
  // engine's own body hiding its flame from what stands straight above its nozzle.
  vec3 P = vec3(p, zs);
  vec3 emit = vec3(0.0);
  for (int i = 0; i < ${MAX_POINT_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 la = uLights[i * 3];
    vec4 lb = uLights[i * 3 + 1];
    vec4 ld = uLights[i * 3 + 2];
    vec3 lv = la.xyz - P;
    float d2 = max(dot(lv, lv), 1e-6);
    float lambert = max((dot(n, lv * inversesqrt(d2)) + ${WRAP.toFixed(3)}) / ${(1 + WRAP).toFixed(3)}, 0.0);
    float fall = 1.0 / (1.0 + d2 / (la.w * la.w));
    float shadow = 1.0;
    if (ld.w > 0.0) {
      vec2 q = p - (la.xy - ld.xy * ld.z);
      float alongFlame = dot(q, ld.xy);
      float sideways = abs(dot(q, vec2(-ld.y, ld.x)));
      shadow = 1.0 - 0.55 * smoothstep(0.0, 0.3 * ld.w, -alongFlame) * (1.0 - smoothstep(ld.w * 0.85, ld.w * 1.3, sideways));
    }
    emit += lb.rgb * (lb.w * lambert * fall * shadow);
  }
  // A soft shoulder, so a face right beside a flame glows hot without clipping to flat white.
  emit = emit / (1.0 + 0.3 * emit);
  // Colours arrive premultiplied by alpha. The hull's own glow (heat) shows its tinted colour whatever lights it.
  finalColor = vec4(c.rgb * (lit + emit + uSunColor.w) + uSunColor.rgb * spec * c.a, c.a);
}
`;

let program: GlProgram | null = null;

/** The lighting filter for one vessel (or the builder's rocket). Set its shapes when the parts change, its light every frame. */
export class PartLightingFilter extends Filter {
  private readonly packed = new Float32Array(MAX_SHAPES * 8);
  private readonly toLocal = new Matrix();

  constructor() {
    program ??= GlProgram.from({ vertex, fragment, name: 'part-lighting' });
    super({
      glProgram: program,
      // Milestone LF: render at the screen's full resolution, anti-aliased (Pixi's filter defaults are resolution 1, no AA).
      resolution: 'inherit',
      antialias: 'inherit',
      resources: {
        lightUniforms: {
          uToLocal: { value: new Matrix(), type: 'mat3x3<f32>' },
          uBounds: { value: new Float32Array(4), type: 'vec4<f32>' },
          uLight: { value: new Float32Array([0, 1, 0, 1]), type: 'vec4<f32>' },
          uTerms: { value: new Float32Array([AMBIENT, DIFFUSE, SPECULAR, 0]), type: 'vec4<f32>' },
          uCount: { value: 0, type: 'i32' },
          uShapes: { value: new Float32Array(MAX_SHAPES * 8), type: 'vec4<f32>', size: MAX_SHAPES * 2 },
          // The sun's colour; w is the hull's own glow (heat).
          uSunColor: { value: new Float32Array([1, 1, 1, 0]), type: 'vec4<f32>' },
          // The ambient's two colours; w holds the drawing's "up" (away from the planet), x in uAmbUp and y in uAmbDown.
          uAmbUp: { value: new Float32Array([AMBIENT, AMBIENT, AMBIENT, 0]), type: 'vec4<f32>' },
          uAmbDown: { value: new Float32Array([AMBIENT, AMBIENT, AMBIENT, 1]), type: 'vec4<f32>' },
          uLightCount: { value: 0, type: 'i32' },
          uLights: { value: new Float32Array(MAX_POINT_LIGHTS * 12), type: 'vec4<f32>', size: MAX_POINT_LIGHTS * 3 },
        },
      },
    });
  }

  /** Records where on screen this pass covers (the filter system's bounds for it), then runs the shader. */
  override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
    const bounds = (filterManager as unknown as { _activeFilterData?: { bounds: { minX: number; minY: number } } })._activeFilterData?.bounds;
    if (bounds) {
      const b = this.uniforms.uBounds as Float32Array;
      b[0] = bounds.minX;
      b[1] = bounds.minY;
    }
    filterManager.applyFilter(this, input, output, clearMode);
  }

  /** Dev check: draws local metres (red, green) and where a shape was found (blue) instead of the lighting. */
  set debug(mode: number | boolean) {
    (this.uniforms.uTerms as Float32Array)[3] = Number(mode);
  }

  private get uniforms(): Record<string, unknown> {
    return (this.resources as { lightUniforms: { uniforms: Record<string, unknown> } }).lightUniforms.uniforms;
  }

  /** The shapes of the parts, in the lit container's own coordinates (metres). */
  setShapes(shapes: readonly LitShape[]): void {
    const { data, count } = packShapes(shapes, this.packed);
    const u = this.uniforms;
    (u.uShapes as Float32Array).set(data);
    u.uCount = count;
  }

  /**
   * Point lights this frame, in the lit container's coordinates (metres, the drawing's frame); beyond the shader's limit the rest are
   * left out (merge them first with `mergeLights`).
   */
  setPointLights(lights: readonly PointLight[]): void {
    const u = this.uniforms;
    const out = u.uLights as Float32Array;
    const count = Math.min(MAX_POINT_LIGHTS, lights.length);
    for (let i = 0; i < count; i += 1) {
      const l = lights[i]!;
      out.set([l.x, l.y, l.z, Math.max(1e-3, l.reachM), l.r, l.g, l.b, l.intensity, l.dirX, l.dirY, l.offsetM, l.halfWidthM], i * 12);
    }
    u.uLightCount = count;
  }

  /** The sun's colour (white in space, warmer low in the air). */
  setSunColor(color: readonly [number, number, number]): void {
    (this.uniforms.uSunColor as Float32Array).set([color[0], color[1], color[2]], 0);
  }

  /** The ambient's colour on faces turned up and down, and which way is up in the drawing (unit; away from the planet). */
  setAmbient(up: readonly [number, number, number], down: readonly [number, number, number], upDir: readonly [number, number]): void {
    const u = this.uniforms;
    (u.uAmbUp as Float32Array).set([up[0], up[1], up[2], upDir[0]]);
    (u.uAmbDown as Float32Array).set([down[0], down[1], down[2], upDir[1]]);
  }

  /** The hull glowing by itself (heat): how strongly, 0 for none. Its colour is the hull's own tinted colour. */
  setGlow(strength: number): void {
    (this.uniforms.uSunColor as Float32Array)[3] = Math.max(0, strength);
  }

  /**
   * The light this frame: its direction in the lit container's coordinates (a unit vector) and the sun's strength
   * (1 in full sunlight, 0 in shadow). `target` is the lit container, whose transform maps the screen back to metres.
   */
  setLight(target: Container, light: readonly [number, number, number], sun: number): void {
    const u = this.uniforms;
    const l = u.uLight as Float32Array;
    l[0] = light[0];
    l[1] = light[1];
    l[2] = light[2];
    l[3] = Math.max(0, Math.min(1.2, sun));
    // The transform this frame (not last frame's world transform): screen pixels back to the container's metres.
    target.getGlobalTransform(this.toLocal, false).invert();
    (u.uToLocal as Matrix).copyFrom(this.toLocal);
  }
}
