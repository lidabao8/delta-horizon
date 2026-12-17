import { describe, expect, it } from 'vitest';
import type { Blueprint, PartInstance } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { boosterRocket, orbiter } from '../testing/designs';
import { autoStage } from './staging';
import { withStoredPlaces } from './placement';

/** 2026-12-17 (the user: "make the auto staging just smarter, so more intelligently categorizes stages"). */
const catalog = testCatalog();
const stages = (blueprint: Blueprint) => new Map(autoStage(blueprint, catalog).parts.map((part) => [part.id, part.stage]));

describe('smarter automatic staging', () => {
  it('lights a side engine hung on the upper stage with the upper engine, not at lift-off', () => {
    const base = boosterRocket({ upperStage: true, sides: [] });
    const sideEngine: PartInstance = { id: 'side-engine', partId: 'engine-a', attachedTo: { instanceId: 'upper-tank', node: 'left', alongM: 0.5 } };
    const s = stages({ ...base, parts: [...base.parts, sideEngine] });
    expect(s.get('engine')).toBe(0);
    expect(s.get('upper-engine')).toBe(s.get('decoupler'));
    expect(s.get('side-engine')).toBe(s.get('upper-engine'));
  });

  it('keeps side engines on the lowest stage, and boosters, at lift-off as before', () => {
    const s = stages(boosterRocket({ upperStage: true }));
    expect(s.get('be-l')).toBe(0);
    expect(s.get('be-r')).toBe(0);
    expect(s.get('engine')).toBe(0);
    expect(s.get('rd-l')).toBe(1);
    expect(s.get('decoupler')).toBe(2);
  });

  it('flown by boosters alone, drops nothing and opens no parachute at lift-off', () => {
    const base = boosterRocket();
    const parts: PartInstance[] = [
      { id: 'chute', partId: 'parachute', attachedTo: null },
      ...base.parts.filter((part) => part.id !== 'engine').map((part) => (part.id === 'capsule' ? { ...part, attachedTo: { instanceId: 'chute', node: 'bottom' as const } } : part)),
    ];
    const s = stages({ ...base, parts });
    expect(s.get('be-l')).toBe(0);
    expect(s.get('rd-l')).toBe(1);
    expect(s.get('chute')).toBe(2);
  });

  it('opens a fairing after the stage under it is lit and before the parachutes, not last', () => {
    const plain = withStoredPlaces(orbiter, catalog);
    const capsule = plain.parts.find((part) => part.id === 'capsule')!;
    const fairing: PartInstance = {
      id: 'fairing',
      partId: 'fairing',
      params: { diameterM: 1.5, lengthM: 1.4 },
      attachedTo: { instanceId: 'capsule', node: 'overlay' },
      place: { x: capsule.place!.x, y: capsule.place!.y, rot: 0, flip: false },
    };
    const s = stages({ ...plain, parts: [...plain.parts, fairing] });
    expect(s.get('stage-engine')).toBe(0);
    expect(s.get('decoupler')).toBe(1);
    expect(s.get('lander-engine')).toBe(1);
    expect(s.get('fairing')).toBe(2);
    expect(s.get('chute')).toBe(3);
  });

  it('gives a plain stack exactly the sequence it had', () => {
    const s = stages(orbiter);
    expect([s.get('stage-engine'), s.get('decoupler'), s.get('lander-engine'), s.get('chute')]).toEqual([0, 1, 1, 2]);
  });
});
