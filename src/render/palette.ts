/** Colours used by the renderer, as 0xRRGGBB numbers. */
export const PALETTE = {
  space: 0x05070d,
  star: 0xdfe6f5,

  capsule: 0xefefef,
  capsuleShade: 0xb7b7b8,
  window: 0x1c2a3d,
  tank: 0xf4f4f4,
  tankBand: 0xb7b7b8,
  engineBlock: 0xc9ccd1,
  engineBell: 0x3a3f48,
  engineSolid: 0xe9e4dc,
  shroud: 0xe9eef3,
  ablator: 0x5a3a2c,
  fairingShell: 0xf4f4f4,
  decoupler: 0x2d3139,
  decouplerStripe: 0xe0b23a,
  parachutePack: 0xd9662f,
  legStrut: 0x6f7682,
  legHousing: 0x4a505a,
  legPad: 0x2d3139,
  portFace: 0x7fd4c1,
  probeBody: 0x7b8594,
  batteryBody: 0x2f6f4a,
  solarPanel: 0x2a4f9b,
  solarGrid: 0x7aa2e8,
  dish: 0xdfe3ea,

  // Milestone PA (part art): the shared part colours. Flat albedo; the part lighting shades them.
  hullWhite: 0xf1f2f4,
  hullGrey: 0xc9cdd3,
  hullSeam: 0xa9aeb6,
  metalLight: 0xc4c9d0,
  metalMid: 0x8b919b,
  metalDark: 0x4d535d,
  metalBlack: 0x2a2e35,
  bolt: 0xdfe3e8,
  bellDark: 0x353a43,
  bellRing: 0x575e6a,
  bellTube: 0x444a55,
  lipHot: 0xb8693a,
  lipLight: 0xc2c7cf,
  nozzleSilver: 0xb6bcc5,
  nozzleCeramic: 0xc9bfae,
  accentOrange: 0xdb6a2c,
  accentAmber: 0xe5b43c,
  accentRed: 0xc23b30,
  accentCyan: 0x4fc6d8,
  accentGreen: 0x5fcf7d,
  hazardBlack: 0x24272c,
  foilGold: 0xd8a443,
  foilGoldDark: 0xa97a2d,
  foilGoldLight: 0xf0c868,
  copper: 0xb56a3e,
  glass: 0x1d2c40,
  glassMid: 0x2f4c6e,
  glassGlint: 0xbfd8f0,
  solarCell: 0x24488f,
  solarCellLight: 0x3a64b5,
  solarGridLine: 0x9db8e6,
  radiatorPanel: 0xe6e8ec,
  coolant: 0xc8643c,
  chuteRed: 0xd2452f,
  chuteWhite: 0xf2f0ea,
  packCanvas: 0xd58a3c,
  packStrap: 0x6b4a2a,
  portTeal: 0x6fd0bd,
  accentBlue: 0x3f6fb4,
  batteryCase: 0x35503f,
  batteryGreen: 0x2f6f4a,
  chargeEmpty: 0x23422f,
  chargeFull: 0x4caf6a,
  screen: 0x15191f,
  labelPale: 0xd8e4dc,
  dishFace: 0xd4d8de,
  dishRim: 0xe8eaee,
  lampLens: 0xf2d56b,
  glassPale: 0xd7e3ec,

  plumeOuter: 0xff9a3c,
  plumeCore: 0xfff2c4,

  padSlab: 0x8f949c,
  padEdge: 0x5d626b,
  padTower: 0x6c727c,
  padLight: 0xf2c14e,
} as const;

/** Converts "#rrggbb" from a data file to a 0xRRGGBB number. */
export const hexToNumber = (hex: string): number => Number.parseInt(hex.slice(1), 16);

/** Multiplies each channel of a colour by `factor`, to darken (below 1) or lighten it. */
export function shade(color: number, factor: number): number {
  const channel = (shift: number): number =>
    Math.min(255, Math.max(0, Math.round(((color >> shift) & 0xff) * factor)));
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** Mixes two 0xRRGGBB colours: `t` 0 gives `a`, 1 gives `b`. */
export function mixColor(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const channel = (shift: number): number => Math.round(((a >> shift) & 0xff) * (1 - k) + ((b >> shift) & 0xff) * k) << shift;
  return channel(16) | channel(8) | channel(0);
}
