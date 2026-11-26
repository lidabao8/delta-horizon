import type { Assembly } from '../sim/vessel/assemble';

/**
 * A design's outline as a small SVG (Milestone UX: cards in the design library). Pure: it reads the assembled parts' places and
 * sizes (overlay parts, which sit inside others, are left out) and draws each as a rectangle, a part on its side turned. Colours
 * follow the part's kind, so engines, tanks and the capsule read apart at a glance.
 */
export function designOutlineSvg(assembly: Assembly): string {
  const parts = assembly.allParts.filter((part) => !part.def.overlay);
  if (parts.length === 0) return '';
  const boxes = parts.map((part) => {
    const sideways = part.turns === 1 || part.turns === 3;
    const w = sideways ? part.heightM : part.diameterM;
    const h = sideways ? part.diameterM : part.heightM;
    const fill = part.def.command ? '#d8dde6' : part.def.engine ? '#5c6470' : part.def.tank ? '#b9c2cf' : part.def.parachute ? '#d9743a' : '#8a93a0';
    return { x: part.acrossM - w / 2, y: part.centreM - h / 2, w, h, fill };
  });
  const minX = Math.min(...boxes.map((box) => box.x));
  const maxX = Math.max(...boxes.map((box) => box.x + box.w));
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxY = Math.max(...boxes.map((box) => box.y + box.h));
  const pad = 0.05 * Math.max(maxX - minX, maxY - minY);
  const rects = boxes
    // SVG's y runs down; the assembly's runs up from the base.
    .map((box) => `<rect x="${(box.x - minX + pad).toFixed(3)}" y="${(maxY - box.y - box.h + pad).toFixed(3)}" width="${box.w.toFixed(3)}" height="${box.h.toFixed(3)}" fill="${box.fill}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${(maxX - minX + 2 * pad).toFixed(3)} ${(maxY - minY + 2 * pad).toFixed(3)}" role="img" aria-hidden="true">${rects}</svg>`;
}
