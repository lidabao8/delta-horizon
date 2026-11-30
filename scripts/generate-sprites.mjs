// Generates the part sprites (Milestone S) into public/sprites/ as PNG files, from the sizes in data/parts.json.
// Run with: npm run sprites. The shapes follow the vector drawing (src/render/flightView/engineGraphic.ts) and are
// drawn flat (no baked lighting: see Milestone LF), with panel detail and outlines. No dependencies.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PPM = 240;
const parts = Object.fromEntries(JSON.parse(readFileSync(join(root, 'data/parts.json'), 'utf8')).parts.map((p) => [p.id, p]));

const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const COLOR = {
  capsule: hex(0xd9dee6), capsuleShade: hex(0xaab2bf), window: hex(0x1c2a3d), tank: hex(0xe9ebee), band: hex(0x8d96a3),
  block: hex(0x5b626e), bell: hex(0x3a3f48), solid: hex(0x9a5444), dec: hex(0x2d3139), stripe: hex(0xe0b23a),
};

// Milestone LF: no light or shade is painted into a sprite. The part-lighting filter (src/render/partLighting.ts) lights
// every part from the real sun direction, so a sprite carries only its colours and surface detail (seams, rivets, bands,
// a fine grain). `light` is kept as a flat 1 so the shapes below read the same.
function light() {
  return 1;
}
const mul = (rgb, k) => rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
let seed = 12345;
const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5);

/** Renders a w × h image; `at(u, v)` takes u across (−1 to 1) and v up (0 bottom to 1 top) and returns [r, g, b] or null. 4 samples a pixel. */
function render(w, h, at) {
  const out = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py += 1) {
    for (let px = 0; px < w; px += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const c = at(((px + sx) / w) * 2 - 1, 1 - (py + sy) / h);
        // A colour may carry a fourth number, its opacity (a glassy part); without one it is opaque.
        if (c) { const al = c[3] ?? 1; r += c[0] * al; g += c[1] * al; b += c[2] * al; a += al; }
      }
      const i = (py * w + px) * 4;
      if (a > 0) { out[i] = Math.round(r / a); out[i + 1] = Math.round(g / a); out[i + 2] = Math.round(b / a); out[i + 3] = Math.round((a / 4) * 255); }
    }
  }
  return { w, h, data: out };
}

function png({ w, h, data }) {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) { rows[y * (w * 4 + 1)] = 0; Buffer.from(data.buffer, y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1); }
  const chunk = (type, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), body])) >>> 0);
    return Buffer.concat([len, Buffer.from(type), body, crc]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const size = (id) => [Math.round(parts[id].diameterM * PPM), Math.round(parts[id].heightM * PPM)];
const shaded = (rgb, nx, grain = 0.02) => mul(rgb, light(nx) * (1 + noise() * grain));

// Engines: the same profiles as the vector drawing (engineGraphic.ts BELLS).
const BELLS = {
  'engine-a': { joint: 0.6, topHalf: 0.2, exitHalf: 0.42, flare: 1.3, block: 0.62 },
  'engine-v': { joint: 0.34, topHalf: 0.14, exitHalf: 0.5, flare: 2.2, block: 0.5 },
  'engine-l': { joint: 0.5, topHalf: 0.3, exitHalf: 0.4, flare: 1, block: 0.82 },
};

function engine(id) {
  const [w, h] = size(id);
  const bell = BELLS[id];
  return render(w, h, (u, v) => {
    if (v < bell.joint) {
      const t = v / bell.joint; // 0 at the exit, 1 at the joint
      const half = (bell.topHalf + (bell.exitHalf - bell.topHalf) * (1 - t) ** (1 / bell.flare)) * 2; // as a fraction of the part's half-width
      if (Math.abs(u) > half) return null;
      const lip = t < 0.07 ? 1.7 : 1;
      return mul(shaded(COLOR.bell, u / half), lip);
    }
    const half = bell.block;
    if (Math.abs(u) > half) return null;
    const base = id === 'engine-l' && v > 0.7 && v < 0.77 ? COLOR.stripe : COLOR.block;
    return shaded(base, u / half, 0.03);
  });
}

function solidMotor() {
  const [w, h] = size('solid-motor');
  const joint = 0.2;
  return render(w, h, (u, v) => {
    if (v < joint) {
      const t = v / joint;
      const half = 0.4 + 0.2 * t; // a short fixed nozzle, wider at the exit
      if (Math.abs(u) > half) return null;
      return shaded(COLOR.bell, u / half);
    }
    const seam = ((v - joint) * h) % 168 < 3 ? 0.8 : 1;
    const plate = v > 0.95 ? 0.7 : v < joint + 0.04 ? 0.8 : 1;
    return mul(shaded(COLOR.solid, u), seam * plate);
  });
}

function capsule() {
  const [w, h] = size('capsule');
  return render(w, h, (u, v) => {
    const half = 1 - 0.4 * v; // tapers from the full width to 60% at the top
    if (Math.abs(u) > half) return null;
    let c = v < 0.12 ? COLOR.capsuleShade : COLOR.capsule;
    // A window: a dark disc a little above the middle.
    const dx = (u * (w / 2)) / (0.12 * w), dy = ((v - 0.55) * h) / (0.12 * w);
    if (dx * dx + dy * dy < 1) c = COLOR.window;
    return shaded(c, u / half);
  });
}

// The decoupler, as in SFS: a dark studded ring at the foot, a glassy cage of pale vertical ribs (the funnel of the stage
// above showing through the gaps), and a light collar with a small funnel on top.
function decoupler() {
  const [w, h] = size('decoupler');
  const ribs = 9;
  return render(w, h, (u, v) => {
    const edge = Math.abs(u) > 0.965 ? 0.55 : 1;
    if (v < 0.13) {
      // The foot: a dark ring with a row of bright studs and a lighter lip along its top.
      const stud = Math.abs(((u + 1) * 7.5) % 1 - 0.5) < 0.17 && v > 0.04 && v < 0.1;
      return mul(stud ? hex(0xdfe4ea) : v > 0.1 ? hex(0x8a93a0) : hex(0x59606b), edge);
    }
    if (v > 0.86) {
      // The collar: pale, with a small darker funnel in the middle.
      const funnel = Math.abs(u) < 0.1 + (v - 0.86) * 0.9 && v < 0.97;
      return mul(funnel ? hex(0x9aa3b0) : hex(0xe3e7ec), edge * (v > 0.96 ? 0.8 : 1));
    }
    const cell = ((u + 1) / 2) * ribs;
    const inCell = cell - Math.floor(cell);
    const rib = inCell > 0.18 && inCell < 0.82;
    if (rib) {
      // A pale rib, a little darker toward its edges, so it reads as round.
      const k = 0.78 + 0.22 * Math.sin(((inCell - 0.18) / 0.64) * Math.PI);
      return mul(hex(0xdde8f3), k * edge);
    }
    // The gap between ribs: glass, with the dark funnel behind it widening toward the foot.
    const funnelHalf = 0.16 + (0.86 - v) * 0.5;
    if (Math.abs(u) < funnelHalf) return [...hex(0x5f6e80), 0.9];
    return [...hex(0xa8c3de), 0.5];
  });
}

// The tank in three pieces: a cap, a middle that repeats (a panel seam every half metre, seamless when tiled) and a cap.
function tankMiddle() {
  const [w] = size('tank');
  const h = PPM; // one metre tall, tiling
  return render(w, h, (u, v) => {
    const row = Math.round((1 - v) * h) % (h / 2);
    return shaded(row < 3 ? mul(COLOR.tank, 0.82) : COLOR.tank, u, 0.015);
  });
}
function tankCap(top) {
  const [w] = size('tank');
  const h = Math.round(0.14 * PPM);
  return render(w, h, (u, v) => {
    const edge = top ? v : 1 - v; // 1 at the outside end
    const bevel = edge > 0.8 ? 0.8 : 1;
    return mul(shaded(COLOR.band, u), bevel);
  });
}

// Milestone LF: SFS's outlined look. Every opaque pixel within `px` of transparency (or of an image edge that is not
// tiled) is darkened to the outline colour, so a sprite part has the same dark rim as the drawn parts.
const OUTLINE = [23, 25, 29];
function outlined(image, { px = 7, tileY = false, openTop = false, openBottom = false } = {}) {
  const { w, h, data } = image;
  const alphaAt = (x, y) => {
    if (x < 0 || x >= w) return 0;
    if (y < 0) return tileY || openTop ? 255 : 0;
    if (y >= h) return tileY || openBottom ? 255 : 0;
    return data[(y * w + x) * 4 + 3];
  };
  const out = new Uint8Array(data);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 128) continue;
      let near = false;
      for (let d = 1; d <= px && !near; d += 1) {
        if (alphaAt(x - d, y) < 128 || alphaAt(x + d, y) < 128 || alphaAt(x, y - d) < 128 || alphaAt(x, y + d) < 128) near = true;
      }
      if (near) { out[i] = OUTLINE[0]; out[i + 1] = OUTLINE[1]; out[i + 2] = OUTLINE[2]; }
    }
  }
  return { w, h, data: out };
}

/** A row of rivets: darkens small dots spaced across at height v0 (0 bottom, 1 top). */
function riveted(image, v0, spacingPx = 64) {
  const { w, h, data } = image;
  const cy = Math.round((1 - v0) * h);
  for (let cx = Math.round(spacingPx / 2); cx < w; cx += spacingPx) {
    for (let y = cy - 3; y <= cy + 3; y += 1) for (let x = cx - 3; x <= cx + 3; x += 1) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > 9) continue;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const i = (y * w + x) * 4;
      if (data[i + 3] < 128) continue;
      data[i] = Math.round(data[i] * 0.62); data[i + 1] = Math.round(data[i + 1] * 0.62); data[i + 2] = Math.round(data[i + 2] * 0.62);
    }
  }
  return image;
}

const sprites = {
  capsule: capsule(), decoupler: decoupler(), 'engine-a': engine('engine-a'), 'engine-v': engine('engine-v'), 'engine-l': engine('engine-l'),
  'solid-motor': solidMotor(), 'tank-mid': tankMiddle(), 'tank-top': tankCap(true), 'tank-bottom': tankCap(false),
};
for (const name of ['capsule', 'decoupler', 'engine-a', 'engine-v', 'engine-l', 'solid-motor']) sprites[name] = outlined(sprites[name]);
sprites['tank-mid'] = outlined(sprites['tank-mid'], { tileY: true });
sprites['tank-top'] = outlined(riveted(sprites['tank-top'], 0.45), { openBottom: true });
sprites['tank-bottom'] = outlined(riveted(sprites['tank-bottom'], 0.55), { openTop: true });
mkdirSync(join(root, 'public/sprites'), { recursive: true });
for (const [name, image] of Object.entries(sprites)) {
  writeFileSync(join(root, 'public/sprites', `${name}.png`), png(image));
  console.log(`${name}.png  ${image.w} x ${image.h}`);
}
