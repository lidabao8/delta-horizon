/** Sphere-of-influence radius of a body orbiting a heavier parent: a · (μ_child / μ_parent)^(2/5). */
export const soiRadius = (semiMajorAxisM: number, muChild: number, muParent: number): number =>
  semiMajorAxisM * (muChild / muParent) ** (2 / 5);
