/** Colours used by the renderer, as 0xRRGGBB numbers. */
export const PALETTE = {
  space: 0x05070d,
  star: 0xdfe6f5,

  capsule: 0xd9dee6,
  capsuleShade: 0xaab2bf,
  window: 0x1c2a3d,
  tank: 0xe9ebee,
  tankBand: 0x8d96a3,
  engineBlock: 0x5b626e,
  engineBell: 0x3a3f48,
  engineSolid: 0x9a5444,
  shroud: 0xdde8f3,
  ablator: 0x5a3a2c,
  fairingShell: 0xe6e9ee,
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
