import { Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { AtmosphereDef } from '../../sim/data/bodySchema';
import { arcSegments, visibleHalfAngle, type ArcView } from './arc';

const TEXTURE_ROWS = 256;

/** Fractions of the atmosphere's height at which the mesh has a ring of vertices. */
const RING_FRACTIONS = [0, 0.015, 0.03, 0.06, 0.1, 0.15, 0.21, 0.28, 0.36, 0.46, 0.58, 0.72, 0.86, 1];

const channels = (color: number): [number, number, number] => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];

/**
 * A one-pixel-wide strip of sky colour against altitude. Opacity follows air
 * density, so the stars come through as the air thins.
 */
function skyTexture(atmosphere: AtmosphereDef, lowColor: number, highColor: number): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = TEXTURE_ROWS;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create a 2D canvas for the sky.');
  const image = context.createImageData(1, TEXTURE_ROWS);
  const low = channels(lowColor);
  const high = channels(highColor);
  for (let row = 0; row < TEXTURE_ROWS; row += 1) {
    const altitudeM = (row / (TEXTURE_ROWS - 1)) * atmosphere.topAltitudeM;
    const density = Math.exp(-altitudeM / atmosphere.scaleHeightM);
    const mix = Math.sqrt(density);
    const opacity = row === TEXTURE_ROWS - 1 ? 0 : 1 - Math.exp(-6 * density);
    for (let c = 0; c < 3; c += 1) {
      image.data[row * 4 + c] = Math.round(high[c]! + (low[c]! - high[c]!) * mix);
    }
    image.data[row * 4 + 3] = Math.round(opacity * 255);
  }
  context.putImageData(image, 0, 0);
  return Texture.from(canvas);
}

/**
 * The atmosphere, drawn as a mesh over just the visible arc of the body. Each
 * vertex samples the altitude strip, so the colour follows the curve of the
 * planet at any zoom.
 */
export class SkyLayer {
  readonly mesh: Mesh;
  private readonly geometry: MeshGeometry;
  private textureKey = '';

  constructor() {
    this.geometry = new MeshGeometry({
      positions: new Float32Array(8),
      uvs: new Float32Array(8),
      indices: new Uint32Array(6),
    });
    this.mesh = new Mesh({ geometry: this.geometry, texture: Texture.WHITE });
    this.mesh.visible = false;
  }

  update(
    view: ArcView,
    bodyRadiusM: number,
    atmosphere: AtmosphereDef | null,
    lowColor: number,
    highColor: number,
  ): void {
    if (!atmosphere) {
      this.mesh.visible = false;
      return;
    }
    const topRadiusM = bodyRadiusM + atmosphere.topAltitudeM;
    const halfAngle = visibleHalfAngle(view, topRadiusM);
    const insideShell = view.focusDistanceM < topRadiusM;
    if (halfAngle === null && !insideShell) {
      this.mesh.visible = false;
      return;
    }

    const key = `${atmosphere.topAltitudeM}/${atmosphere.scaleHeightM}/${lowColor}/${highColor}`;
    if (key !== this.textureKey) {
      this.mesh.texture = skyTexture(atmosphere, lowColor, highColor);
      this.textureKey = key;
    }

    // The widest angle any ring can need is the one that spans the whole view.
    const span =
      view.focusDistanceM > view.viewRadiusM
        ? Math.min(Math.PI, Math.asin(view.viewRadiusM / view.focusDistanceM) * 1.1 + 1e-6)
        : Math.PI;
    const columns = arcSegments(2 * span, topRadiusM, view.zoom, 128) + 1;
    const rings = RING_FRACTIONS.length;

    const positions = new Float32Array(rings * columns * 2);
    const uvs = new Float32Array(rings * columns * 2);
    for (let ring = 0; ring < rings; ring += 1) {
      const fraction = RING_FRACTIONS[ring]!;
      const radiusM = bodyRadiusM + fraction * atmosphere.topAltitudeM;
      const v = (0.5 + fraction * (TEXTURE_ROWS - 1)) / TEXTURE_ROWS;
      for (let column = 0; column < columns; column += 1) {
        const angle = view.focusAngleRad - span + (2 * span * column) / (columns - 1);
        const index = (ring * columns + column) * 2;
        positions[index] = view.centreX + radiusM * Math.cos(angle);
        positions[index + 1] = view.centreY + radiusM * Math.sin(angle);
        uvs[index] = 0.5;
        uvs[index + 1] = v;
      }
    }

    const indices = new Uint32Array((rings - 1) * (columns - 1) * 6);
    let next = 0;
    for (let ring = 0; ring < rings - 1; ring += 1) {
      for (let column = 0; column < columns - 1; column += 1) {
        const a = ring * columns + column;
        const b = a + 1;
        const c = a + columns;
        const d = c + 1;
        indices[next++] = a;
        indices[next++] = b;
        indices[next++] = c;
        indices[next++] = b;
        indices[next++] = d;
        indices[next++] = c;
      }
    }

    this.geometry.positions = positions;
    this.geometry.uvs = uvs;
    this.geometry.indices = indices;
    this.mesh.visible = true;
  }
}
