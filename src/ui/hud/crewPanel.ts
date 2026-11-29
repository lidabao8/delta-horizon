import { el, svg, TextCell } from '../dom';

/**
 * Crew portraits (Milestone LF, A2.13): a framed portrait for each crewed capsule of the flown vessel, bottom right, as KSP
 * shows its crew. There is no crew in the sim yet (Milestone 13), so who sits in a capsule is derived, not saved: a name
 * and a face picked deterministically from the vessel's and the capsule's ids. The same capsule always shows the same
 * person; nothing is stored, and Milestone 13 can replace this with a real crew.
 */
export interface CrewCard {
  readonly key: string;
  readonly kind: 'crew' | 'probe';
  readonly name: string;
  /** Picks the face: skin, hair and suit colours. */
  readonly seed: number;
}

const FIRST = ['Ada', 'Bram', 'Cyd', 'Dara', 'Elio', 'Fenna', 'Gus', 'Hollis', 'Ines', 'Jory', 'Kaia', 'Linus', 'Maren', 'Nico', 'Odile', 'Pell', 'Quinn', 'Rosa', 'Soren', 'Tilde', 'Ulla', 'Vito', 'Wren', 'Yara', 'Zane'];
const LAST = ['Ashby', 'Brook', 'Calder', 'Dunmore', 'Ellery', 'Frost', 'Garland', 'Hale', 'Ingram', 'Jessop', 'Keel', 'Lark', 'Morrow', 'Nash', 'Orwin', 'Pryce', 'Rook', 'Sterling', 'Thorne', 'Vance', 'Wilder'];

/** A stable number from a string (FNV-1a). */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The person in a capsule: the same name every time for the same vessel and capsule. */
export function crewName(vesselId: string, capsuleId: string): string {
  const h = hashString(`${vesselId}/${capsuleId}`);
  return `${FIRST[h % FIRST.length]} ${LAST[Math.floor(h / FIRST.length) % LAST.length]}`;
}

const SKIN = [0xf1c9a5, 0xe0ac7e, 0xc68642, 0x8d5524, 0xffdbac, 0xa86b3c];
const HAIR = [0x2b1d14, 0x5a3a22, 0xb5792a, 0xe6c068, 0x1a1a1a, 0x8a3b1e];
const SUIT = [0xe8e8e8, 0xff8a1e, 0xdfe6ef];

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** A portrait: helmet, face, hair, eyes and a smile, in the game's flat outlined style. */
function face(seed: number): SVGSVGElement {
  const root = svg('svg', { viewBox: '0 0 60 64', class: 'crew-face' });
  const skin = hex(SKIN[seed % SKIN.length]!);
  const hair = hex(HAIR[Math.floor(seed / 7) % HAIR.length]!);
  const suit = hex(SUIT[Math.floor(seed / 49) % SUIT.length]!);
  root.append(
    svg('rect', { x: 0, y: 0, width: 60, height: 64, fill: '#2a3a52' }),
    svg('path', { d: 'M6 64 Q8 46 30 44 Q52 46 54 64 Z', fill: suit, stroke: '#17191d', 'stroke-width': 1.5 }),
    svg('circle', { cx: 30, cy: 28, r: 22, fill: '#dfe6ef', stroke: '#17191d', 'stroke-width': 1.5 }),
    svg('circle', { cx: 30, cy: 29, r: 17, fill: '#0d1a2a', opacity: 0.85 }),
    svg('ellipse', { cx: 30, cy: 31, rx: 12, ry: 13, fill: skin, stroke: '#17191d', 'stroke-width': 1 }),
    svg('path', { d: `M18 ${26 - (seed % 3)} Q30 ${12 + (seed % 4)} 42 ${26 - (seed % 3)} Q36 20 30 21 Q24 20 18 ${26 - (seed % 3)} Z`, fill: hair }),
    svg('circle', { cx: 25.5, cy: 31, r: 1.8, fill: '#17191d' }),
    svg('circle', { cx: 34.5, cy: 31, r: 1.8, fill: '#17191d' }),
    svg('path', { d: seed % 2 ? 'M25 37 Q30 41 35 37' : 'M25.5 37.5 Q30 40 34.5 37.5', fill: 'none', stroke: '#17191d', 'stroke-width': 1.6, 'stroke-linecap': 'round' }),
    svg('path', { d: 'M14 20 Q20 10 30 9', fill: 'none', stroke: '#ffffff', 'stroke-width': 2, opacity: 0.45, 'stroke-linecap': 'round' }),
  );
  return root;
}

/** A probe core's card: the core itself. */
function probe(): SVGSVGElement {
  const root = svg('svg', { viewBox: '0 0 60 64', class: 'crew-face' });
  root.append(
    svg('rect', { x: 0, y: 0, width: 60, height: 64, fill: '#1f2a1f' }),
    svg('rect', { x: 14, y: 20, width: 32, height: 26, fill: '#7b8594', stroke: '#17191d', 'stroke-width': 1.5 }),
    svg('circle', { cx: 30, cy: 33, r: 7, fill: '#1c2a3d', stroke: '#17191d' }),
    svg('circle', { cx: 30, cy: 33, r: 2.5, fill: '#7ee05a' }),
    svg('line', { x1: 30, y1: 20, x2: 30, y2: 9, stroke: '#cfd6e2', 'stroke-width': 1.5 }),
    svg('circle', { cx: 30, cy: 8, r: 2.5, fill: '#cfd6e2' }),
  );
  return root;
}

export class CrewPanel {
  readonly element = el('div', 'crew-panel');
  private key = '';

  update(cards: readonly CrewCard[]): void {
    const key = cards.map((c) => `${c.key}:${c.name}`).join('|');
    this.element.hidden = cards.length === 0;
    if (key === this.key) return;
    this.key = key;
    this.element.replaceChildren();
    for (const card of cards.slice(0, 4)) {
      const frame = el('div', `crew-card crew-${card.kind}`);
      frame.append(card.kind === 'crew' ? face(card.seed) : probe());
      const name = el('div', 'crew-name');
      new TextCell(name).set(card.name);
      frame.append(name);
      this.element.append(frame);
    }
  }
}
