import { describe, expect, it } from 'vitest';
import { starterRocket, testCatalog } from '../testing/catalog';
import { capsuleOnly, singleStageRocket } from '../testing/sim';
import { assemble } from './assemble';
import { blueprintFromStack } from './blueprint';
import { dragProfile } from './drag';

const catalog = testCatalog();
const face = (diameterM: number): number => (Math.PI / 4) * diameterM ** 2;
const tank = (id: string, diameterM: number, lengthM: number) => ({ id, partId: 'tank', params: { diameterM, lengthM } });
const profileOf = (parts: Parameters<typeof blueprintFromStack>[1]) =>
  dragProfile(assemble(blueprintFromStack('T', parts), catalog));

describe('dragProfile', () => {
  it('nose-first, a same-width stack shows only the face of its leading part', () => {
    // Capsule, tank and engine are all 1.25 m: only the capsule's cone meets the air.
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.noseFirstM2).toBeCloseTo(0.25 * face(1.25), 12);
  });

  it('tail-first, the same stack shows the flat end of its engine', () => {
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.tailFirstM2).toBeCloseTo(1 * face(1.25), 12);
    expect(profile.tailFirstM2).toBeGreaterThan(3.9 * profile.noseFirstM2);
  });

  it('side-on, it shows diameter × height of every part', () => {
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.sideAreaM2).toBeCloseTo(1.25 * (1.2 + 2 + 1.5), 12);
  });

  it('a wider part behind a narrower one adds a shoulder; a narrower one adds nothing', () => {
    const slim = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 1.25, 2)]);
    const shouldered = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 2, 2)]);
    const tucked = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 0.8, 2)]);
    expect(shouldered.noseFirstM2 - slim.noseFirstM2).toBeCloseTo(0.6 * (face(2) - face(1.25)), 12);
    expect(tucked.noseFirstM2).toBeCloseTo(slim.noseFirstM2, 12);
    // From the other end the narrow tank leads and the capsule's flat base is the shoulder.
    expect(tucked.tailFirstM2).toBeCloseTo(0.8 * face(0.8) + 1 * (face(1.25) - face(0.8)), 12);
  });

  it('lengthening a stack adds side area but no end-on drag', () => {
    const short = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 1.25, 2)]);
    const long = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 1.25, 2), tank('b', 1.25, 6)]);
    expect(long.noseFirstM2).toBeCloseTo(short.noseFirstM2, 12);
    expect(long.tailFirstM2).toBeCloseTo(short.tailFirstM2, 12);
    expect(long.sideAreaM2 - short.sideAreaM2).toBeCloseTo(1.25 * 6, 12);
  });

  it('gives the starter rocket its figures', () => {
    const profile = dragProfile(assemble(starterRocket(), catalog));
    // Parachute pack, then the capsule's cone around it, then the shoulder of the 2 m first stage.
    expect(profile.noseFirstM2).toBeCloseTo(
      0.35 * face(0.6) + 0.25 * (face(1.25) - face(0.6)) + 0.6 * (face(2) - face(1.25)),
      12,
    );
    // The first-stage engine's flat end, then the base of the 2 m tank around it.
    expect(profile.tailFirstM2).toBeCloseTo(1 * face(1.25) + 0.8 * (face(2) - face(1.25)), 12);
    expect(profile.sideAreaM2).toBeCloseTo(
      0.6 * 0.4 + 1.25 * (1.2 + 2 + 1.5 + 0.2 + 4 + 1.5 + 0.2 + 1.5) + 2 * 4,
      12,
    );
  });

  it('a bare capsule is streamlined nose-first and blunt base-first', () => {
    const profile = dragProfile(assemble(capsuleOnly(), catalog));
    expect(profile.noseFirstM2).toBeCloseTo(0.25 * face(1.25), 12);
    expect(profile.tailFirstM2).toBeCloseTo(face(1.25), 12);
  });

  it('is cached per assembly', () => {
    const assembly = assemble(starterRocket(), catalog);
    expect(dragProfile(assembly)).toBe(dragProfile(assembly));
  });
});
