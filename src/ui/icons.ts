import { svg } from './dom';

/**
 * The interface's own icon set (Milestone LF, A1.5): small two-tone glyphs on
 * a 24-unit grid, drawn for this game. `fill` shapes take the icon's main
 * colour (currentColor); `accent` shapes take `--icon-accent`.
 */
interface Glyph {
  readonly fill?: readonly string[];
  readonly stroke?: readonly string[];
  readonly accent?: readonly string[];
}

const G: Record<string, Glyph> = {
  // Window chrome
  pin: { fill: ['M9 3h6l-1 6 3 3v2h-4v7l-1 1-1-1v-7H7v-2l3-3z'] },
  hash: { stroke: ['M9 4 7 20', 'M17 4l-2 16', 'M4 9h17', 'M3 15h17'] },
  close: { stroke: ['M6 6l12 12', 'M18 6 6 18'] },
  chevronRight: { fill: ['M9 6l7 6-7 6z'] },
  chevronDown: { fill: ['M6 9h12l-6 7z'] },
  warning: { fill: ['M12 3 2 21h20z'], accent: ['M11 9h2v6h-2zM11 17h2v2h-2z'] },

  // Part kinds (staging stack, builder categories)
  capsule: { fill: ['M9 3h6l4 15H5z'], accent: ['M10.5 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0', 'M4 18h16v3H4z'] },
  probe: { fill: ['M5 7h14v10H5z'], accent: ['M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0'] },
  tank: { fill: ['M7 3h10v18H7z'], accent: ['M7 6h10v1.5H7zM7 16.5h10V18H7z'] },
  engine: { fill: ['M8 3h8v6H8z', 'M9 9h6l3 12H6z'], accent: ['M8 9h8v1.5H8z'] },
  solid: { fill: ['M8 2h8v15H8z', 'M10 17h4l2 5H8z'], accent: ['M8 5h8v2H8z'] },
  decoupler: { fill: ['M4 9h16v6H4z'], accent: ['M6 11h3v2H6zM10.5 11h3v2h-3zM15 11h3v2h-3z'] },
  radial: { fill: ['M10 3h4v18h-4z'], accent: ['M10 8h4v2h-4zM10 14h4v2h-4z'] },
  parachute: { fill: ['M3 11a9 7 0 0 1 18 0z', 'M10 18h4v3h-4z'], stroke: ['M4 11l7 7', 'M20 11l-7 7', 'M12 11v7'] },
  leg: { fill: ['M10 3h4v8h-4z', 'M4 20h8v2H4z'], stroke: ['M12 10 7 20'] },
  port: { fill: ['M6 10h12v8H6z'], accent: ['M8 6h8v4H8z'] },
  battery: { fill: ['M6 5h12v15H6z', 'M10 3h4v2h-4z'], accent: ['M13 8l-4 5h3l-1 5 4-6h-3z'] },
  solar: { fill: ['M3 6h18v12H3z'], accent: ['M3 11.3h18v1.4H3zM8.3 6h1.4v12H8.3zM14.3 6h1.4v12h-1.4z'] },
  antenna: { fill: ['M11 10h2v11h-2z'], stroke: ['M5 9a8 8 0 0 1 14 0', 'M8 11a4.5 4.5 0 0 1 8 0'] },
  rcs: { fill: ['M9 9h6v6H9z'], stroke: ['M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4'] },
  shield: { fill: ['M3 9h18l-2 6H5z'], accent: ['M5 15h14v2H5z'] },
  fairing: { fill: ['M12 2c5 4 6 10 6 20H6C6 12 7 6 12 2z'], accent: ['M11.3 4h1.4v18h-1.4z'] },
  science: { fill: ['M9 3h6v2h-1v5l5 9v2H5v-2l5-9V5H9z'], accent: ['M7.5 16h9l1.5 3h-12z'] },
  clamp: { fill: ['M4 3h5v18H4z', 'M9 9h5v3H9z'] },
  light: { fill: ['M8 9a4 4 0 1 1 8 0c0 2-2 3-2 5h-4c0-2-2-3-2-5z', 'M10 15h4v3h-4z'] },
  reactor: { fill: ['M5 5h14v14H5z'], accent: ['M12 8a4 4 0 1 0 .01 0zM11 11h2v2h-2z'] },
  wheel: { fill: ['M12 4a8 8 0 1 0 .01 0z'], accent: ['M12 8a4 4 0 1 0 .01 0z'] },
  adapter: { fill: ['M8 4h8l4 16H4z'] },
  part: { fill: ['M6 6h12v12H6z'] },
  truss: { fill: ['M3 5h18v2H3z', 'M3 17h18v2H3z'], stroke: ['M4 7l5 10 5-10 5 10'] },

  // App toolbar
  flightData: { fill: ['M4 18h3v-6H4zM10 18h3V8h-3zM16 18h3V4h-3z'] },
  resources: { fill: ['M4 5h16v3H4z', 'M4 11h12v3H4z', 'M4 17h8v3H4z'] },
  power: { fill: ['M13 2 5 13h6l-2 9 9-12h-6z'] },
  pump: { fill: ['M4 9h7v6H4zM13 9h7v6h-7z'], accent: ['M10 11h4v2h-4z'] },
  program: { fill: ['M10 3h4v9h-4z', 'M7 12h10l-2 5H9z'], accent: ['M10 18h4l-2 4z'] },
  upcoming: { fill: ['M12 3a9 9 0 1 0 .01 0z'], accent: ['M11 6h2v6.6l4 2.3-1 1.7-5-2.9z'] },
  comms: { fill: ['M11 13h2v8h-2z'], stroke: ['M7 13a5 5 0 0 1 10 0', 'M4 13a8 8 0 0 1 16 0'] },
  actionGroups: { fill: ['M3 4h8v7H3zM13 4h8v7h-8zM3 13h8v7H3zM13 13h8v7h-8z'] },
  records: { fill: ['M7 3h10v6a5 5 0 0 1-10 0z', 'M10 14h4v4h-4z', 'M7 18h10v3H7z'] },
  settings: { fill: ['M10 2h4l.6 3 2.3 1.3 2.8-1.1 2 3.5-2.3 1.9v2.8l2.3 1.9-2 3.5-2.8-1.1-2.3 1.3L14 22h-4l-.6-3-2.3-1.3-2.8 1.1-2-3.5 2.3-1.9v-2.8L2.3 8.7l2-3.5 2.8 1.1L9.4 5z'], accent: ['M12 9a3 3 0 1 0 .01 0z'] },
  map: { fill: ['M12 3a9 9 0 1 0 .01 0z'], accent: ['M3 12h18v1H3z', 'M11.5 3h1v18h-1z'] },
  engineer: { fill: ['M14 3a5 5 0 0 0-4.6 7L3 16.4V21h4.6l6.4-6.4A5 5 0 0 0 21 10l-3 3-3-1-1-3 3-3z'] },
  deltaV: { stroke: ['M3 20 9 4l6 16z'], fill: ['M15 9h2l2 6 2-6h2l-3 9h-2z'] },

  // Map filters
  ship: { fill: ['M12 2l4 9v9l-4-3-4 3v-9z'] },
  debris: { fill: ['M5 7l6-2 2 5-5 3zM14 13l5 1-1 6-5-2z'] },
  relay: { fill: ['M10 10h4v4h-4z'], stroke: ['M6 6a8 8 0 0 0 0 12', 'M18 6a8 8 0 0 1 0 12'] },
  flag: { fill: ['M5 2h2v20H5z', 'M7 3h12l-3 4 3 4H7z'] },
  soi: { stroke: ['M12 3a9 9 0 1 0 .01 0z'], fill: ['M12 9a3 3 0 1 0 .01 0z'] },

  // Builder tools
  undo: { stroke: ['M8 8H15a5 5 0 0 1 0 10H8', 'M8 8l4-4', 'M8 8l4 4'] },
  redo: { stroke: ['M16 8H9a5 5 0 0 0 0 10h7', 'M16 8l-4-4', 'M16 8l-4 4'] },
  newDesign: { fill: ['M6 2h8l4 4v16H6z'], accent: ['M11 9h2v3h3v2h-3v3h-2v-3H8v-2h3z'] },
  load: { fill: ['M3 6h7l2 2h9v12H3z'] },
  save: { fill: ['M4 3h13l3 3v15H4z'], accent: ['M7 3h9v6H7zM7 14h10v7H7z'] },
  launch: { fill: ['M12 2c3 3 4 7 4 12l2 3v4l-3-2H9l-3 2v-4l2-3c0-5 1-9 4-12z'], accent: ['M10.5 9a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0'] },
  exit: { fill: ['M4 3h10v4h-2V5H6v14h6v-2h2v4H4z', 'M15 8l5 4-5 4v-3H9v-2h6z'] },
  mirror: { fill: ['M11 3h2v18h-2z', 'M9 6 3 18h6zM15 6l6 12h-6z'] },
  snap: { fill: ['M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z'] },
  com: { fill: ['M12 3a9 9 0 1 0 .01 0z'], accent: ['M12 3v9h9a9 9 0 0 0-9-9zM12 12v9a9 9 0 0 1-9-9z'] },
  cot: { fill: ['M12 3l3 7h-6z', 'M11 10h2v11h-2z'] },
  search: { stroke: ['M10 4a6 6 0 1 0 .01 0z', 'M14.5 14.5 20 20'] },
  stage: { fill: ['M8 4h3v16H8zM13 4h3v16h-3z'] },
  signal: { fill: ['M3 18h3v3H3zM8 14h3v7H8zM13 10h3v11h-3zM18 5h3v16h-3z'] },
};

export type IconName = keyof typeof G;

/** Whether an icon of that name exists. */
export const hasIcon = (name: string): boolean => name in G;

/** An inline SVG icon. Colour comes from CSS `color`; accents from `--icon-accent`. */
export function icon(name: string, className = 'icon'): SVGSVGElement {
  const glyph = G[name] ?? G.part!;
  const root = svg('svg', { viewBox: '0 0 24 24', class: className, 'aria-hidden': 'true' });
  for (const d of glyph.fill ?? []) root.append(svg('path', { d, fill: 'currentColor' }));
  for (const d of glyph.accent ?? []) root.append(svg('path', { d, class: 'icon-accent' }));
  for (const d of glyph.stroke ?? [])
    root.append(svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  return root;
}
