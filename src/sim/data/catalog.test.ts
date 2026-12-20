import { describe, expect, it } from 'vitest';
import { readRawCatalog, testCatalog } from '../testing/catalog';
import { loadCatalog } from './catalog';
import { DataError } from './errors';

/** Runs `load` and returns the DataError it throws, failing the test if it does not throw one. */
function dataErrorFrom(load: () => unknown): DataError {
  try {
    load();
  } catch (error) {
    if (error instanceof DataError) return error;
    throw error;
  }
  throw new Error('expected a DataError, but the data loaded');
}

/** Lumen's place in data/bodies.json. */
/** Lumen's index in data/bodies.json (the Neighborhood comes first since Milestone N). */
const LUMEN = 5;

describe('loadCatalog with the real data files', () => {
  const catalog = testCatalog();

  it('loads the five Milestone 1 parts, the two Milestone 2 engines, the three Milestone 3 parts, the Milestone 7 parts and the gimbal engine', () => {
    // Pinned, in file order (the builder lists parts in this order); the newer parts sit beside their kind.
    expect(catalog.partList.map((part) => part.id)).toEqual([
      'capsule', 'tank', 'engine-a', 'engine-g', 'decoupler', 'parachute', 'engine-v', 'engine-l', 'radial-decoupler',
      'radial-mount', 'landing-leg', 'drogue-chute', 'solid-motor', 'engine-h', 'engine-n', 'engine-ion', 'engine-rj',
      'fairing', 'strut', 'truss', 'girder', 'box-frame', 'pipe', 'hull-panel', 'foil-panel', 'heat-shield',
      'inflatable-shield', 'nose-cone', 'adapter', 'reaction-wheel', 'launch-clamp', 'light', 'rcs-block',
      'docking-port', 'side-docking-port', 'thermometer', 'barometer', 'magnetometer', 'medium-sampler',
      'deep-field-camera', 'seismometer', 'probe-core', 'battery-pack', 'battery-cell', 'solar-cells', 'fuel-cell',
      'whip-antenna', 'solar-array', 'solar-array-large', 'rtg', 'reactor', 'radiator', 'long-antenna', 'dish-antenna',
      'relay-dish', 'small-relay', 'cryo-tank', 'sphere-tank', 'inflatable-tank', 'fusion-drive', 'fusion-torch',
      'atmo-scoop', 'mag-scoop', 'cryo-cooler', 'penning-trap-1', 'penning-trap-2', 'penning-trap-3',
      'accelerator-ring-1', 'accelerator-ring-2', 'accelerator-ring-3', 'accelerator-ring-4', 'accelerator-ring-5',
      'accelerator-ring-6', 'fusion-power-plant', 'antimatter-reactor', 'catalyzed-fusion-drive', 'beam-core-drive',
      'bussard-ramjet', 'ramjet-field-coil', 'magnetic-sail-coil', 'light-sail', 'light-sail-large', 'laser-array-1',
      'laser-array-2', 'whipple-shield', 'whipple-shield-large', 'active-dust-shield', 'interstellar-probe-core',
      'droplet-radiator', 'deep-space-dish',
    ]);
    expect(catalog.parts['engine-a']?.engine).toEqual({ thrustVacN: 400000, ispVacS: 320, ispSlS: 280, gimbalDeg: 3 });
    expect(catalog.parts['capsule']?.command?.torqueNm).toBe(5000);
  });

  it('loads the system, parent first; Cradle is home', () => {
    expect(catalog.bodyList.map((body) => body.id)).toEqual(['neighborhood', 'halcyon', 'ember', 'vesper', 'cradle', 'lumen', 'pip', 'rust', 'flint', 'ash', 'tempest', 'titanus', 'aster', 'squall', 'gale', 'rime', 'veil', 'glint', 'cinder', 'gloam', 'kindle', 'spark', 'tinder', 'soot', 'lantern', 'maw']);
    expect(catalog.rootBodyId).toBe('neighborhood');
    expect(catalog.homeBodyId).toBe('cradle');
    expect(catalog.bodies['cradle']?.parent).toBe('halcyon');
    expect(catalog.bodies['lumen']?.parent).toBe('cradle');
    expect(catalog.bodies['cradle']?.atmosphere?.topAltitudeM).toBe(70000);
    expect(catalog.bodies['cradle']?.launchSite?.longitudeRad).toBeCloseTo(Math.PI / 2, 15);
  });

  it('has the surface gravities the design asks for', () => {
    const gravity = (id: string): number => {
      const body = catalog.bodies[id]!;
      return body.gravParamM3S2 / body.radiusM ** 2;
    };
    expect(gravity('cradle')).toBeCloseTo(9.81, 2);
    expect(gravity('lumen')).toBeCloseTo(1.6, 3);
  });

  it('loads the tuning constants', () => {
    // 1 before the 2026-11-30 0.8 scale, which divided every drag coefficient by 0.64.
    expect(catalog.tuning.sideDragCoefficient).toBe(1.5625);
    expect(catalog.tuning.physicsWarpLevels).toEqual([1, 2, 3, 4, 8, 16]);
    expect(catalog.tuning.fastWarp).toEqual({ enginesUpToFactor: 4, dropToFactor: 4, dropWithinImpactS: 10, dropBelowM: 500 });
    expect(catalog.tuning.railsWarpLevels).toEqual([100, 1000, 10000, 100000, 1000000]);
  });

  it('orders bodies parent first whatever the file order', () => {
    const raw = readRawCatalog();
    raw.bodies.bodies.reverse();
    const ids = loadCatalog(raw).bodyList.map((body) => body.id);
    expect(ids[0]).toBe('neighborhood');
    for (const body of loadCatalog(raw).bodyList) if (body.parent) expect(ids.indexOf(body.parent)).toBeLessThan(ids.indexOf(body.id));
    expect(ids).toHaveLength(26);
  });
});

describe('loadCatalog rejects bad data with a readable message', () => {
  it('a missing field', () => {
    const raw = readRawCatalog();
    delete raw.parts.parts[2].engine.ispVacS;
    const error = dataErrorFrom(() => loadCatalog(raw));
    expect(error.source).toBe('data/parts.json');
    expect(error.issues).toEqual(['parts[2] (engine-a).engine.ispVacS: is missing (expected number)']);
    expect(error.message).toBe(
      'data/parts.json is not valid:\n  - parts[2] (engine-a).engine.ispVacS: is missing (expected number)',
    );
  });

  it('a negative mass', () => {
    const raw = readRawCatalog();
    raw.parts.parts[0].dryMassKg = -800;
    const error = dataErrorFrom(() => loadCatalog(raw));
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toMatch(/^parts\[0\] \(capsule\)\.dryMassKg: .*>=\s*0/);
  });

  it('an unknown parent body', () => {
    const raw = readRawCatalog();
    raw.bodies.bodies[LUMEN].parent = 'cradel';
    const error = dataErrorFrom(() => loadCatalog(raw));
    expect(error.source).toBe('data/bodies.json');
    expect(error.issues).toEqual(['bodies[5] (lumen).parent: unknown parent body "cradel"']);
  });

  it('a wrong type and a misspelt key, reporting every problem at once', () => {
    const raw = readRawCatalog();
    raw.tuning.sideDragCoefficient = '1';
    raw.tuning.physicsRangeMetres = 5000;
    const error = dataErrorFrom(() => loadCatalog(raw));
    expect(error.source).toBe('data/tuning.json');
    expect(error.issues).toHaveLength(2);
    expect(error.issues.join('\n')).toMatch(/sideDragCoefficient: .*expected number/);
    expect(error.issues.join('\n')).toMatch(/physicsRangeMetres/);
  });

  it('duplicate ids', () => {
    const raw = readRawCatalog();
    raw.parts.parts[3].id = 'tank';
    expect(dataErrorFrom(() => loadCatalog(raw)).issues).toEqual([
      'parts[3] (tank).id: duplicate part id "tank"',
    ]);
  });

  it('a body with neither a rotation nor a tidal lock', () => {
    const raw = readRawCatalog();
    delete raw.bodies.bodies[LUMEN].tidallyLocked;
    const issues = dataErrorFrom(() => loadCatalog(raw)).issues.join('\n');
    expect(issues).toMatch(/bodies\[5\] \(lumen\)\.rotationPeriodS: is missing/);
  });

  it('a body with both a rotation and a tidal lock', () => {
    const raw = readRawCatalog();
    raw.bodies.bodies[LUMEN].rotationPeriodS = 1000;
    raw.bodies.bodies[LUMEN].rotationDirection = 'cw';
    expect(dataErrorFrom(() => loadCatalog(raw)).issues.join('\n')).toMatch(/not both/);
  });

  it('two root bodies, a root with an orbit, and a child without one', () => {
    const twoRoots = readRawCatalog();
    twoRoots.bodies.bodies[LUMEN].parent = null;
    expect(dataErrorFrom(() => loadCatalog(twoRoots)).issues.join('\n')).toMatch(/cannot have an orbit/);

    const noOrbit = readRawCatalog();
    delete noOrbit.bodies.bodies[LUMEN].orbit;
    expect(dataErrorFrom(() => loadCatalog(noOrbit)).issues.join('\n')).toMatch(/needs an orbit/);
  });

  it('a moon whose sphere of influence is too small, or does not fit inside its parent’s', () => {
    const tooBig = readRawCatalog();
    const flint = tooBig.bodies.bodies.find((body: { id: string }) => body.id === 'flint');
    flint.radiusM = 100_000;
    expect(dataErrorFrom(() => loadCatalog(tooBig)).issues.join('\n')).toMatch(/at least 1.5 times the body's radius/);

    const tooFar = readRawCatalog();
    tooFar.bodies.bodies.find((body: { id: string }) => body.id === 'flint').orbit.semiMajorAxisM = 5.8e7;
    expect(dataErrorFrom(() => loadCatalog(tooFar)).issues.join('\n')).toMatch(/outside the parent's sphere of influence/);
  });

  it('bodies whose parents form a loop', () => {
    const raw = readRawCatalog();
    raw.bodies.bodies.push({ ...raw.bodies.bodies[LUMEN], id: 'a', name: 'A', parent: 'b' });
    raw.bodies.bodies.push({ ...raw.bodies.bodies[LUMEN], id: 'b', name: 'B', parent: 'a' });
    expect(dataErrorFrom(() => loadCatalog(raw)).issues.join('\n')).toMatch(/loops back on itself/);
  });

  it('a rails warp level no faster than the top physics level', () => {
    const raw = readRawCatalog();
    raw.tuning.railsWarpLevels = [10, 100, 1000];
    raw.tuning.warpToFactor = 100;
    expect(dataErrorFrom(() => loadCatalog(raw)).issues).toEqual(['railsWarpLevels: must all be faster than the top physics level (16)']);
  });

  it('warp levels out of order', () => {
    const raw = readRawCatalog();
    raw.tuning.railsWarpLevels = [100, 10000, 1000];
    raw.tuning.warpToFactor = 1000;
    expect(dataErrorFrom(() => loadCatalog(raw)).issues).toEqual([
      'railsWarpLevels: must be in ascending order',
    ]);
  });

  it('a tank whose default size is outside its own range', () => {
    const raw = readRawCatalog();
    raw.parts.parts[1].diameterM = 6;
    expect(dataErrorFrom(() => loadCatalog(raw)).issues.join('\n')).toMatch(
      /parts\[1\] \(tank\)\.diameterM: default diameter must be within/,
    );
  });

  it('a file that is not even an object', () => {
    const raw = readRawCatalog();
    raw.parts = [];
    const error = dataErrorFrom(() => loadCatalog(raw));
    expect(error.message).toMatch(/^data\/parts\.json is not valid:\n {2}- /);
  });
});

describe('the career and tech data', () => {
  const catalog = testCatalog();
  it('loads, with one free starting node and every node reachable', () => {
    expect(catalog.tech[0]!.id).toBe('start');
    expect(catalog.tech.filter((node) => node.costScience === 0)).toHaveLength(1);
    const unlocked = catalog.tech.flatMap((node) => node.unlocks.parts ?? []);
    // The Milestone 3 parts join the tech tree in that milestone's step 9; until then they are Sandbox only.
    const sandboxOnly = ['radial-decoupler', 'landing-leg', 'nose-cone'];
    // A retired part (Milestone 12t: the Gimbal Engine) is unlocked by no live node, only by its retired one.
    for (const part of catalog.partList) if (!sandboxOnly.includes(part.id) && !part.retired) expect(unlocked, part.id).toContain(part.id);
    expect(catalog.retiredTech.flatMap((node) => node.unlocks.parts ?? [])).toContain('engine-g');
  });

  it('refuses a tech node whose requirement comes later or does not exist', () => {
    const raw = readRawCatalog();
    raw.tech.nodes[1].requires = ['navigation'];
    expect(dataErrorFrom(() => loadCatalog(raw)).issues.join('\n')).toMatch(/must be a node listed earlier/);
  });

  it('refuses a tech node that unlocks an unknown part, and a career file naming an unknown body', () => {
    const raw = readRawCatalog();
    raw.tech.nodes[1].unlocks.parts = ['warp-drive'];
    expect(dataErrorFrom(() => loadCatalog(raw)).issues.join('\n')).toMatch(/unknown part "warp-drive"/);
    const unknown = readRawCatalog();
    unknown.career.science.bodies.zephyr = unknown.career.science.bodies.lumen;
    expect(dataErrorFrom(() => loadCatalog(unknown)).issues.join('\n')).toMatch(/unknown body "zephyr"/);
  });
});
