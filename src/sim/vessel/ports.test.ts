import { describe, expect, it } from 'vitest';
import { parseBlueprint } from '../data/blueprintSchema';
import { testCatalog } from '../testing/catalog';
import { assemble, fullPropellant } from './assemble';
import { designIssues } from './blueprint';
import { dragProfile } from './drag';
import { feedPlan, fireableEngines } from './feed';
import { massProps } from './massProps';
import { openPorts, portFacing } from './ports';
import { pumpBlocker } from './pump';

/** Milestone 7 step A9: the docking port parts. */

const catalog = testCatalog();

/** A tug: a port on top of the capsule, a tank and an engine, and a side port on the tank. */
const tug = () =>
  parseBlueprint(
    {
      formatVersion: 2,
      name: 'Tug',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'nose-port', partId: 'docking-port', attachedTo: { instanceId: 'capsule', node: 'top' } },
        { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        { id: 'side-port', partId: 'side-docking-port', attachedTo: { instanceId: 'tank', node: 'left', alongM: 1 } },
      ],
    },
    'tug',
  );

/** A tanker stage: capsule, tank, a port in the middle, a second tank, and a port at the bottom. */
const tanker = () =>
  parseBlueprint(
    {
      formatVersion: 2,
      name: 'Tanker',
      parts: [
        { id: 'capsule', partId: 'capsule', attachedTo: null },
        { id: 'upper', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
        { id: 'middle-port', partId: 'docking-port', attachedTo: { instanceId: 'upper', node: 'bottom' } },
        { id: 'lower', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'middle-port', node: 'bottom' } },
        { id: 'engine', partId: 'engine-l', attachedTo: { instanceId: 'lower', node: 'bottom' } },
      ],
    },
    'tanker',
  );

describe('docking ports', () => {
  it('fit on top of a capsule and on the side of a tank, in a valid design', () => {
    expect(designIssues(tug(), catalog)).toEqual([]);
    expect(designIssues(tanker(), catalog)).toEqual([]);
  });

  it('face away from the part they are on: up on top, outward on the side, none in the middle of a stack', () => {
    const assembly = assemble(tug(), catalog);
    const part = (id: string) => assembly.allParts.find((candidate) => candidate.instanceId === id)!;
    expect(portFacing(assembly, part('nose-port'))).toBe('up');
    expect(portFacing(assembly, part('side-port'))).toBe('left');
    expect(portFacing(assembly, part('tank'))).toBeNull();
    const stack = assemble(tanker(), catalog);
    expect(openPorts(stack)).toEqual([]);
    // A port at the bottom of a column faces down.
    const bottom = parseBlueprint(
      {
        formatVersion: 2,
        name: 'Bottom port',
        parts: [
          { id: 'capsule', partId: 'capsule', attachedTo: null },
          { id: 'tank', partId: 'tank', params: { diameterM: 1.25, lengthM: 2 }, attachedTo: { instanceId: 'capsule', node: 'bottom' } },
          { id: 'port', partId: 'docking-port', attachedTo: { instanceId: 'tank', node: 'bottom' } },
        ],
      },
      'bottom port',
    );
    const down = assemble(bottom, catalog);
    expect(openPorts(down).map(({ part, facing }) => [part.instanceId, facing])).toEqual([['port', 'down']]);
  });

  it('stop propellant like a stack decoupler: the engine cannot draw across one, nor can the pump', () => {
    const assembly = assemble(tanker(), catalog);
    const reach = fireableEngines(assembly)[0]!.reach.map((tank) => tank.instanceId);
    expect(reach).toEqual(['lower']);
    expect(feedPlan(assembly, fullPropellant(assembly)).pools.map((pool) => pool.tanks.map((tank) => tank.instanceId))).toEqual([['lower']]);
    expect(pumpBlocker(assembly, 'upper', 'lower')).toBe('walled');
  });

  it('add their mass, and a stack port on top sets the nose-first drag', () => {
    const withPort = assemble(tug(), catalog);
    const without = assemble({ ...tug(), parts: tug().parts.filter((part) => part.id !== 'nose-port' && part.id !== 'side-port') }, catalog);
    const props = (assembly: typeof withPort) => massProps(assembly, fullPropellant(assembly));
    expect(props(withPort).massKg - props(without).massKg).toBeCloseTo(100, 9);
    const port = catalog.parts['docking-port']!;
    // The port's top face leads, then the capsule's shoulder that sticks out beside it.
    const area = (diameterM: number) => (Math.PI * diameterM * diameterM) / 4;
    expect(dragProfile(withPort).noseFirstM2).toBeGreaterThan(port.drag.topCd * area(port.diameterM) - 1e-9);
    expect(dragProfile(withPort).noseFirstM2).not.toBe(dragProfile(without).noseFirstM2);
  });
});
