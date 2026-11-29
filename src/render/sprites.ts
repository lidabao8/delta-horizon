import { Assets, Matrix, Texture, type Graphics } from 'pixi.js';
import type { Catalog } from '../sim/data/catalog';
import type { PartDef } from '../sim/data/partSchema';

/**
 * Part sprites (Milestone S). Every image named by a part's `sprite` is loaded once at start-up; a part whose images are
 * not (yet) loaded is drawn by the generated shapes instead. Drawing only: nothing in the sim reads a sprite.
 */

const textures = new Map<string, Texture>();

/** Every image path the catalog's parts refer to. */
export function spritePaths(catalog: Pick<Catalog, 'parts'>): string[] {
  const paths = new Set<string>();
  for (const part of Object.values(catalog.parts)) {
    const sprite = part.sprite;
    if (!sprite) continue;
    paths.add(sprite.image);
    if (sprite.top) paths.add(sprite.top);
    if (sprite.bottom) paths.add(sprite.bottom);
  }
  return [...paths];
}

/**
 * Loads all the sprites. A file that fails to load is left out (its part keeps the generated drawing); resolves once all
 * have settled. `onSlow` is called if it takes more than `slowMs`, for a loading note.
 */
export async function loadSprites(catalog: Pick<Catalog, 'parts'>, onSlow?: () => void, slowMs = 400): Promise<number> {
  const timer = onSlow ? setTimeout(onSlow, slowMs) : undefined;
  const base = import.meta.env.BASE_URL;
  await Promise.all(
    spritePaths(catalog).map(async (path) => {
      try {
        const texture = (await Assets.load(`${base}${path}`)) as Texture;
        // The middle of a tank repeats down the part; the others are drawn once.
        texture.source.style.addressMode = 'repeat';
        texture.source.style.scaleMode = 'linear';
        // Milestone LF: mipmaps, so a part picture shrunk far below its size stays smooth instead of shimmering.
        texture.source.style.mipmapFilter = 'linear';
        texture.source.autoGenerateMipmaps = true;
        texture.source.updateMipmaps();
        textures.set(path, texture);
      } catch (error) {
        console.warn(`Sprite ${path} did not load; its part keeps the generated drawing.`, error);
      }
    }),
  );
  if (timer) clearTimeout(timer);
  return textures.size;
}

/**
 * The matrix that places one copy of a texture on a rectangle of `w` × `h` metres whose top-left (drawing y up) is at (`x`,
 * `top`). PixiJS reads a fill matrix as mapping the texture's pixels into the shape's space, and the drawing's y is up while
 * the image's is down, hence the negative y scale.
 */
const fit = (texture: Texture, x: number, top: number, w: number, h: number): Matrix => new Matrix(w / texture.width, 0, 0, -h / texture.height, x, top);

/**
 * Draws a part from its sprite, on the part's rectangle (`cx` the centre line, `y` the base, `h` tall, `d` wide, metres,
 * y up). Returns false, drawing nothing, when the part has no sprite or its images are not loaded, so the caller draws the
 * generated shapes. A tank is its bottom cap, the middle repeated, and its top cap, at the width scale of its diameter.
 */
export function drawSprite(g: Graphics, def: PartDef, cx: number, y: number, h: number, d: number): boolean {
  const sprite = def.sprite;
  if (!sprite) return false;
  const body = textures.get(sprite.image);
  if (!body) return false;
  const left = cx - d / 2;
  if (sprite.top && sprite.bottom) {
    const top = textures.get(sprite.top);
    const bottom = textures.get(sprite.bottom);
    if (!top || !bottom) return false;
    const metresPerPx = d / body.width;
    const capTop = top.height * metresPerPx;
    const capBottom = bottom.height * metresPerPx;
    // Too short for two caps and a middle: the generated drawing handles it.
    if (h < capTop + capBottom + 0.02) return false;
    const middleH = h - capTop - capBottom;
    g.rect(left, y + capBottom, d, middleH).fill({ texture: body, textureSpace: 'global', matrix: fit(body, left, y + h - capTop, d, body.height * metresPerPx) });
    g.rect(left, y + h - capTop, d, capTop).fill({ texture: top, textureSpace: 'global', matrix: fit(top, left, y + h, d, capTop) });
    g.rect(left, y, d, capBottom).fill({ texture: bottom, textureSpace: 'global', matrix: fit(bottom, left, y + capBottom, d, capBottom) });
    return true;
  }
  g.rect(left, y, d, h).fill({ texture: body, textureSpace: 'global', matrix: fit(body, left, y + h, d, h) });
  return true;
}
