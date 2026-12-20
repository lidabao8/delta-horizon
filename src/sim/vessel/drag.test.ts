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
  // Drag coefficients since the 2026-11-30 0.8 scale (÷0.64): capsule 0.3906 nose-first and 1.5625 base-first; tank 0.9375 and
  // 1.25; Engine A 0.9375 and 1.5625; parachute pack 0.5469 nose-first. Capsule and Engine A are 1 m wide.
  it('nose-first, a stack shows the face of its leading part and the shoulder of a wider part behind it', () => {
    // The 1 m capsule leads; the 1.25 m tank behind it adds its shoulder; the 1 m engine behind that adds nothing.
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.noseFirstM2).toBeCloseTo(0.3906 * face(1) + 0.9375 * (face(1.25) - face(1)), 12);
  });

  it('tail-first, the same stack shows the flat end of its engine and the base of the tank around it', () => {
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.tailFirstM2).toBeCloseTo(1.5625 * face(1) + 1.25 * (face(1.25) - face(1)), 12);
    expect(profile.tailFirstM2).toBeGreaterThan(2 * profile.noseFirstM2);
  });

  it('side-on, it shows diameter × height of every part', () => {
    const profile = dragProfile(assemble(singleStageRocket(), catalog));
    expect(profile.sideAreaM2).toBeCloseTo(1 * 1 + 1.25 * 2 + 1 * 1.25, 12);
  });

  it('a wider part behind a narrower one adds a shoulder; a narrower one adds nothing', () => {
    const slim = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 1, 2)]);
    const shouldered = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 2, 2)]);
    const tucked = profileOf([{ id: 'c', partId: 'capsule' }, tank('a', 0.8, 2)]);
    expect(shouldered.noseFirstM2 - slim.noseFirstM2).toBeCloseTo(0.9375 * (face(2) - face(1)), 12);
    expect(tucked.noseFirstM2).toBeCloseTo(slim.noseFirstM2, 12);
    // From the other end the narrow tank leads and the capsule's flat base is the shoulder.
    expect(tucked.tailFirstM2).toBeCloseTo(1.25 * face(0.8) + 1.5625 * (face(1) - face(0.8)), 12);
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
    // Parachute pack, then the capsule's cone around it, then the shoulders of the 1.25 m second stage and the 1.75 m first.
    expect(profile.noseFirstM2).toBeCloseTo(
      0.5469 * face(0.5) + 0.3906 * (face(1) - face(0.5)) + 0.9375 * (face(1.25) - face(1)) + 0.9375 * (face(1.75) - face(1.25)),
      12,
    );
    // The first-stage engine's flat end, then the base of the 1.75 m tank around it.
    expect(profile.tailFirstM2).toBeCloseTo(1.5625 * face(1) + 1.25 * (face(1.75) - face(1)), 12);
    // Parachute, capsule, lander tank and engine, decoupler, second-stage tank and engine, decoupler, first-stage tank and engine.
    expect(profile.sideAreaM2).toBeCloseTo(
      0.5 * 0.25 + 1 * 1 + 1 * 3 + 0.75 * 0.75 + 1 * 0.25 + 1.25 * 2.75 + 1.25 * 1.5 + 1 * 0.25 + 1.75 * 5 + 1 * 1.25,
      12,
    );
  });

  it('a bare capsule is streamlined nose-first and blunt base-first', () => {
    const profile = dragProfile(assemble(capsuleOnly(), catalog));
    expect(profile.noseFirstM2).toBeCloseTo(0.3906 * face(1), 12);
    expect(profile.tailFirstM2).toBeCloseTo(1.5625 * face(1), 12);
  });

  it('is cached per assembly', () => {
    const assembly = assemble(starterRocket(), catalog);
    expect(dragProfile(assembly)).toBe(dragProfile(assembly));
  });
});
