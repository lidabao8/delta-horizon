import { Container, Graphics, Rectangle, type Application } from 'pixi.js';
import type { Catalog } from '../../sim/data/catalog';
import { assemble } from '../../sim/vessel/assemble';
import { blueprintFromStack } from '../../sim/vessel/blueprint';
import { defaultParams } from '../../sim/vessel/builder';
import { drawVessel } from '../flightView/vesselGraphic';
import { tierFor } from '../parts/kit';
import { BUILDER_LIGHT, PartLightingFilter, litShapes } from '../partLighting';

const BOX_PX = 44;

/**
 * One small picture per part, drawn once from the same code that draws the
 * part in flight and in the builder, as image data URLs by part id. A part
 * that cannot be drawn is left out (the grid then shows its name alone).
 */
export async function partThumbnails(app: Application, catalog: Catalog): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const part of catalog.partList) {
    try {
      const params = defaultParams(catalog, part.id);
      const assembly = assemble(blueprintFromStack('thumb', [{ id: 'part', partId: part.id, ...(params ? { params } : {}) }]), catalog);
      const graphic = new Graphics();
      // Milestone PA: the detail tier for the thumbnail's own scale (its box, drawn at four times the resolution).
      const sizeM = Math.max(assembly.heightM - assembly.lowestM, ...assembly.allParts.map((part) => part.diameterM), 0.1);
      drawVessel(graphic, assembly, 0, false, {}, tierFor((BOX_PX * 4) / sizeM / 2));
      const holder = new Container();
      holder.addChild(graphic);
      const bounds = graphic.getLocalBounds();
      const scale = Math.min(BOX_PX / Math.max(bounds.width, 0.01), BOX_PX / Math.max(bounds.height, 0.01));
      holder.scale.set(scale, -scale);
      holder.position.set(BOX_PX / 2 - (bounds.x + bounds.width / 2) * scale, BOX_PX / 2 + (bounds.y + bounds.height / 2) * scale);
      const frame = new Container();
      frame.addChild(holder);
      // Milestone LF: lit by the same part lighting as the builder and flight.
      const light = new PartLightingFilter();
      light.setShapes(litShapes(assembly));
      graphic.filters = [light];
      light.setLight(graphic, BUILDER_LIGHT, 1);
      out[part.id] = await app.renderer.extract.base64({ target: frame, frame: new Rectangle(0, 0, BOX_PX, BOX_PX), resolution: 4 });
      frame.destroy({ children: true });
    } catch (error) {
      // This part gets no picture.
      console.warn(`No picture for ${part.id}:`, error);
    }
  }
  return out;
}
