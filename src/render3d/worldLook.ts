import { BackSide, Color, DoubleSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

/**
 * Worlds in the 3D look (3D look plan, L2, 2026-12-21): the glow of a world's air seen from outside, and a cloud shell. Both are
 * unit spheres scaled to the world, placed by the caller at the world's centre (relative to the camera's focus). Drawing only.
 */

const shellVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
  }
`;

const airFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uCenter;
  uniform vec3 uSun;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform float uRadius;
  uniform float uTop;
  uniform float uThickness;
  varying vec3 vWorld;
  void main() {
    #include <logdepthbuf_fragment>
    // The line of sight's closest approach to the world's centre: the thicker the air it grazes, the brighter the glow.
    vec3 dir = normalize(vWorld - cameraPosition);
    float t = max(dot(uCenter - cameraPosition, dir), 0.0);
    vec3 closest = cameraPosition + dir * t;
    float height = length(closest - uCenter) - uRadius;
    float density = exp(-max(height, 0.0) / uThickness) * (1.0 - smoothstep(uTop * 0.8, uTop, height));
    float day = smoothstep(-0.25, 0.35, dot(normalize(closest - uCenter), uSun));
    vec3 color = mix(uHigh, uLow, clamp(density * 1.4, 0.0, 1.0));
    // At the day's edge the glow warms toward sunset orange.
    float dusk = smoothstep(-0.25, 0.05, dot(normalize(closest - uCenter), uSun)) * (1.0 - smoothstep(0.05, 0.35, dot(normalize(closest - uCenter), uSun)));
    color = mix(color, vec3(1.0, 0.55, 0.3), dusk * 0.6);
    float a = clamp(density, 0.0, 1.0) * (0.08 + 0.92 * day);
    gl_FragColor = vec4(color * a, a);
  }
`;

export interface AirShell {
  readonly mesh: Mesh;
  /** Each frame: where the world's centre is (scene frame), where the sun is, and the air's size and colors. */
  update(center: Vector3, sunDir: Vector3, radiusM: number, topM: number, scaleHeightM: number, low: number, high: number): void;
}

export function makeAirShell(): AirShell {
  const material = new ShaderMaterial({
    uniforms: {
      uCenter: { value: new Vector3() },
      uSun: { value: new Vector3(1, 0, 0) },
      uLow: { value: new Color() },
      uHigh: { value: new Color() },
      uRadius: { value: 1 },
      uTop: { value: 1 },
      uThickness: { value: 1 },
    },
    vertexShader: shellVertex,
    fragmentShader: airFragment,
    transparent: true,
    depthWrite: false,
    side: BackSide,
  });
  const mesh = new Mesh(new SphereGeometry(1, 96, 48), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return {
    mesh,
    update(center, sunDir, radiusM, topM, scaleHeightM, low, high) {
      mesh.position.copy(center);
      mesh.scale.setScalar(radiusM + topM);
      const u = material.uniforms;
      (u.uCenter!.value as Vector3).copy(center);
      (u.uSun!.value as Vector3).copy(sunDir).normalize();
      (u.uLow!.value as Color).set(low);
      (u.uHigh!.value as Color).set(high);
      u.uRadius!.value = radiusM;
      u.uTop!.value = topM;
      // Drawn fatter than the real scale height, so the thin air at a world's edge reads as a glow from orbit.
      u.uThickness!.value = Math.max(scaleHeightM * 2.5, topM * 0.12);
    },
  };
}

const cloudFragment = /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  uniform vec3 uCenter;
  uniform vec3 uSun;
  uniform vec3 uColor;
  uniform float uTurn;
  uniform float uCover;
  varying vec3 vWorld;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  void main() {
    #include <logdepthbuf_fragment>
    vec3 n = normalize(vWorld - uCenter);
    // Turned with the world, so the clouds ride over the same ground.
    float c = cos(-uTurn), s = sin(-uTurn);
    vec3 p = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z) * 6.0;
    float v = noise(p) * 0.5 + noise(p * 2.3) * 0.3 + noise(p * 5.1) * 0.2;
    float a = smoothstep(uCover, uCover + 0.18, v) * 0.85;
    float day = smoothstep(-0.2, 0.3, dot(n, uSun));
    vec3 color = uColor * (0.12 + 0.88 * day);
    gl_FragColor = vec4(color * a, a);
  }
`;

export interface CloudShell {
  readonly mesh: Mesh;
  update(center: Vector3, sunDir: Vector3, radiusM: number, turnRad: number, color: number): void;
}

/** Clouds at a few kilometres, as one soft shell. */
export function makeCloudShell(): CloudShell {
  const material = new ShaderMaterial({
    uniforms: {
      uCenter: { value: new Vector3() },
      uSun: { value: new Vector3(1, 0, 0) },
      uColor: { value: new Color(0xffffff) },
      uTurn: { value: 0 },
      uCover: { value: 0.55 },
    },
    vertexShader: shellVertex,
    fragmentShader: cloudFragment,
    transparent: true,
    depthWrite: false,
    // Seen from above in orbit and from below on the ground.
    side: DoubleSide,
  });
  const mesh = new Mesh(new SphereGeometry(1, 160, 80), material);
  mesh.frustumCulled = false;
  return {
    mesh,
    update(center, sunDir, radiusM, turnRad, color) {
      mesh.position.copy(center);
      mesh.scale.setScalar(radiusM);
      const u = material.uniforms;
      (u.uCenter!.value as Vector3).copy(center);
      (u.uSun!.value as Vector3).copy(sunDir).normalize();
      (u.uColor!.value as Color).set(color);
      u.uTurn!.value = turnRad;
    },
  };
}

/** The cloud deck's height above the ground (m): a few kilometres, but inside the air of a thin-aired world. */
export const cloudAltitudeM = (atmosphereTopM: number): number => Math.min(4000, atmosphereTopM * 0.1);
