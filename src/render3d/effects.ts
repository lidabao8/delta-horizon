import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import type { EngineKind } from '../sim/vessel/engineForm';

/**
 * 3D effects for the 3D look (3D look plan; first used by the 3D part gallery's scenarios, 2026-12-21): engine plumes, the heat
 * glow of re-entry, the vapor cone near Mach 1 and a star field. Drawing only. Every edge fades (the user's rule for the flow
 * effects, 2026-12-17: smooth, no box edges).
 *
 * Shapes follow the part frame of `partModels.ts`: an engine part's group has its nozzle exit at its origin and its exhaust down −y.
 */

/** Exhaust colors (the same families as the 2D `plumeColors`: chemical orange, fusion blue-white, electric blue, beam core white). */
export interface PlumeColors {
  readonly outer: number;
  readonly core: number;
}

const CHEMICAL: PlumeColors = { outer: 0xff9a3c, core: 0xfff2c4 };
const FUSION: PlumeColors = { outer: 0x4da6ff, core: 0xd8f3ff };
const ELECTRIC: PlumeColors = { outer: 0x3f78ff, core: 0x9cc2ff };
const BEAM_CORE: PlumeColors = { outer: 0xe4e9f2, core: 0xffffff };

export function plumeColorsFor(kind: EngineKind): PlumeColors {
  if (kind === 'ion' || kind === 'resisto') return ELECTRIC;
  if (kind === 'fusion' || kind === 'torch' || kind === 'catalyzed') return FUSION;
  if (kind === 'beamCore') return BEAM_CORE;
  return CHEMICAL;
}

/** `sea`: thick air squeezes the plume narrow and long. `vacuum`: it spreads wide and fades fast. */
export type PlumeAir = 'sea' | 'vacuum';

/** The plume's cone in the part frame: radius at the nozzle, radius at the far end, length (all metres). */
export function plumeShape(exitRadiusM: number, air: PlumeAir, kind: EngineKind): { readonly startR: number; readonly endR: number; readonly lengthM: number } {
  const electric = kind === 'ion' || kind === 'resisto';
  const scale = electric ? 0.6 : 1;
  if (air === 'sea') return { startR: exitRadiusM * 0.95, endR: exitRadiusM * 0.7, lengthM: exitRadiusM * 12 * scale };
  return { startR: exitRadiusM, endR: exitRadiusM * 3.2, lengthM: exitRadiusM * 6 * scale };
}

const plumeVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vAlong = 1.0 - uv.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const plumeFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uOuter;
  uniform vec3 uCore;
  uniform float uStrength;
  uniform float uTime;
  uniform float uFade;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    #include <logdepthbuf_fragment>
    // Bright where the surface faces the eye (the middle of the plume), fading to nothing at its silhouette and its far end.
    float facing = pow(abs(dot(normalize(vNormalV), normalize(vViewV))), 1.6);
    float along = pow(clamp(1.0 - vAlong, 0.0, 1.0), uFade);
    float flicker = 0.92 + 0.08 * sin(uTime * 37.0 + vAlong * 11.0);
    vec3 color = mix(uCore, uOuter, smoothstep(0.0, 0.6, vAlong));
    float a = facing * along * uStrength * flicker;
    gl_FragColor = vec4(color * a, a);
  }
`;

/** Every shader material the effects made, so the caller can advance their time. */
const timed: ShaderMaterial[] = [];
/** Forgets every effect made so far (before a rebuild), so the list does not grow. */
export function resetEffects(): void {
  timed.length = 0;
}
export function tickEffects(timeS: number): void {
  for (const m of timed) m.uniforms.uTime!.value = timeS;
}

function plumeMaterial(outer: number, core: number, strength: number, fade: number): ShaderMaterial {
  const m = new ShaderMaterial({
    uniforms: {
      uOuter: { value: new Color(outer) },
      uCore: { value: new Color(core) },
      uStrength: { value: strength },
      uTime: { value: 0 },
      uFade: { value: fade },
    },
    vertexShader: plumeVertex,
    fragmentShader: plumeFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  timed.push(m);
  return m;
}

/** An engine's plume, in its part frame (nozzle exit at the origin, exhaust down −y): an outer glow and a hot core. */
export function makePlume(kind: EngineKind, exitRadiusM: number, air: PlumeAir): Group {
  const group = new Group();
  const colors = plumeColorsFor(kind);
  const { startR, endR, lengthM } = plumeShape(exitRadiusM, air, kind);
  const fade = air === 'sea' ? 1.2 : 2.2;
  const outer = new Mesh(new CylinderGeometry(startR, endR, lengthM, 32, 1, true), plumeMaterial(colors.outer, colors.core, air === 'sea' ? 1.1 : 0.7, fade));
  outer.position.y = -lengthM / 2;
  const coreLength = lengthM * (air === 'sea' ? 0.55 : 0.35);
  const core = new Mesh(new CylinderGeometry(startR * 0.55, startR * 0.25, coreLength, 24, 1, true), plumeMaterial(colors.core, 0xffffff, 1.4, 1));
  core.position.y = -coreLength / 2;
  outer.renderOrder = 2;
  core.renderOrder = 3;
  group.add(outer, core);
  return group;
}

const heatVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vNormalW;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const heatFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uFlow;
  uniform float uHeat;
  varying vec3 vNormalW;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    #include <logdepthbuf_fragment>
    // The air comes from −uFlow: faces turned into it glow, from dull red through orange to white-yellow at full heat.
    float windward = pow(max(dot(normalize(vNormalW), -uFlow), 0.0), 1.5);
    float rim = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewV))), 2.0) * 0.35;
    float h = clamp(windward * uHeat * 1.2 + rim * uHeat, 0.0, 1.0);
    vec3 color = mix(vec3(0.75, 0.12, 0.02), vec3(1.0, 0.55, 0.12), smoothstep(0.1, 0.55, h));
    color = mix(color, vec3(1.0, 0.95, 0.75), smoothstep(0.6, 1.0, h));
    float a = h;
    gl_FragColor = vec4(color * a, a);
  }
`;

/**
 * A glow over a round part's surface, brightest on the faces turned into the airflow. `flowWorld` is the direction the air
 * moves past the ship (for a falling ship, upward).
 */
export function makeHeatShell(source: Mesh, flowWorld: Vector3, heat: number): Mesh {
  const shell = new Mesh(
    source.geometry,
    new ShaderMaterial({
      uniforms: { uFlow: { value: flowWorld.clone().normalize() }, uHeat: { value: heat } },
      vertexShader: heatVertex,
      fragmentShader: heatFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  shell.scale.setScalar(1.015);
  shell.renderOrder = 1;
  return shell;
}

const softConeFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uTime;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    #include <logdepthbuf_fragment>
    // A thin shell: faint where it faces the eye, strongest at its silhouette, fading toward both ends.
    float edge = pow(1.0 - abs(dot(normalize(vNormalV), normalize(vViewV))), 1.5);
    float ends = smoothstep(0.0, 0.15, vAlong) * pow(1.0 - vAlong, 1.4);
    float shimmer = 0.9 + 0.1 * sin(uTime * 5.0 + vAlong * 9.0);
    float a = edge * ends * uStrength * shimmer;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function softCone(topR: number, bottomR: number, lengthM: number, color: number, strength: number): Mesh {
  const m = new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: strength }, uTime: { value: 0 } },
    vertexShader: plumeVertex,
    fragmentShader: softConeFragment,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  timed.push(m);
  const mesh = new Mesh(new CylinderGeometry(topR, bottomR, lengthM, 40, 1, true), m);
  mesh.renderOrder = 4;
  return mesh;
}

/** The white vapor cone of a rocket near Mach 1: a soft shell opening backward (down) from just below the nose. */
export function makeVaporCone(noseY: number, radiusM: number): Mesh {
  const length = radiusM * 2.4;
  const cone = softCone(radiusM * 0.9, radiusM * 2.3, length, 0xffffff, 0.55);
  cone.position.y = noseY - radiusM * 0.6 - length / 2;
  return cone;
}

/** The glowing gas that streams behind a re-entering ship (above it, as it falls tail first). */
export function makePlasmaTrail(topY: number, radiusM: number, heightM: number): Mesh {
  const length = Math.max(heightM * 1.4, radiusM * 4);
  // The cone's top (where it starts to show) is turned half a turn to sit at the ship; it widens upward, away from it.
  const trail = softCone(radiusM * 1.1, radiusM * 3.2, length, 0xff7a2a, 0.65);
  trail.rotation.x = Math.PI;
  trail.position.y = topY + length / 2 - radiusM * 0.3;
  return trail;
}

/** A sphere of faint stars around the scene. Seeded, so it is the same every time. */
export function makeStars(radiusM: number, count = 2500): Points {
  let seed = 12345;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const u = rand() * 2 - 1;
    const t = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    positions.push(radiusM * s * Math.cos(t), radiusM * u, radiusM * s * Math.sin(t));
    const b = 0.4 + 0.6 * rand() ** 3;
    const warm = rand();
    colors.push(b * (0.85 + 0.15 * warm), b * 0.9, b * (1 - 0.15 * warm));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return new Points(geometry, new PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
}

/** Sets the brightness of an effect made here (a plume part, a heat shell, a vapor cone or a trail), 0 hides it in effect. */
export function setEffectStrength(mesh: Mesh, strength: number): void {
  const m = mesh.material as ShaderMaterial;
  if (m.uniforms.uStrength) m.uniforms.uStrength.value = strength;
  if (m.uniforms.uHeat) m.uniforms.uHeat.value = strength;
}

/** Points a heat shell's glow: `flowWorld` is the way the air moves past the ship. */
export function setHeatFlow(mesh: Mesh, flowWorld: Vector3): void {
  const m = mesh.material as ShaderMaterial;
  (m.uniforms.uFlow!.value as Vector3).copy(flowWorld).normalize();
}

/** A parachute canopy: a shallow dome on its lines, opening along +y from the origin (where it hangs from the ship). */
export function makeCanopy(radiusM: number, color = 0xe8573a): Group {
  const group = new Group();
  const geometry = new SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const dome = new Mesh(geometry, new MeshStandardMaterial({ color, roughness: 0.8, side: DoubleSide }));
  dome.scale.set(radiusM, radiusM * 0.6, radiusM);
  dome.position.y = radiusM * 1.4;
  dome.castShadow = true;
  group.add(dome);
  return group;
}
