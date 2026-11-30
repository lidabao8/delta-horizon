/**
 * Tank colour schemes (Milestone LF, B1.3), SFS-style: a body colour, the colour of the end bands, and an optional pattern.
 * Drawing only. The design stores a scheme by name (`params.skin`); an unknown name draws as the plain white.
 */
export interface TankSkin {
  readonly name: string;
  readonly body: number;
  readonly band: number;
  /** `stripes`: dark rings along the tank. `halves`: one side dark, swapping each panel (a roll pattern). */
  readonly pattern?: 'stripes' | 'halves';
  readonly accent?: number;
}

export const TANK_SKINS: Readonly<Record<string, TankSkin>> = {
  white: { name: 'White', body: 0xf4f4f4, band: 0xb7b7b8 },
  orange: { name: 'Orange', body: 0xd9782f, band: 0x7a4422 },
  silver: { name: 'Silver', body: 0xb9c0c9, band: 0x6c737d },
  black: { name: 'Black', body: 0x2e3238, band: 0x8d96a3 },
  blue: { name: 'Blue', body: 0x2f6fb4, band: 0xd9dee6 },
  rust: { name: 'Rust', body: 0x9a5444, band: 0x4f2a22 },
  stripes: { name: 'White, black rings', body: 0xf4f4f4, band: 0x2e3238, pattern: 'stripes', accent: 0x2e3238 },
  'roll-pattern': { name: 'Roll pattern', body: 0xf4f4f4, band: 0x2e3238, pattern: 'halves', accent: 0x2e3238 },
};

/** The schemes in the order the builder cycles through them; the first is the plain default. */
export const TANK_SKIN_ORDER: readonly string[] = Object.keys(TANK_SKINS);

/** The scheme for a stored name (the plain white for none or an unknown name). */
export const tankSkin = (id: string | undefined): TankSkin => (id ? TANK_SKINS[id] : undefined) ?? TANK_SKINS.white!;

/** The next scheme after `id` in the builder's cycle; null wraps back to the plain white (stored as no skin). */
export function nextSkin(id: string | undefined): string | null {
  const index = TANK_SKIN_ORDER.indexOf(id ?? 'white');
  const next = TANK_SKIN_ORDER[(index + 1) % TANK_SKIN_ORDER.length]!;
  return next === 'white' ? null : next;
}
