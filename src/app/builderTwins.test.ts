import { describe, expect, it } from 'vitest';
import type { TablePart } from './builderRegroup';
import { twinOnTable } from './builderTwins';

const part = (id: string, x: number, y: number, extra: Partial<TablePart> = {}): TablePart =>
  ({ id, partId: 'tank', attachedTo: null, place: { x, y, rot: 0 }, ...extra }) as unknown as TablePart;

describe('a part’s twin on the table', () => {
  it('is the linked twin when there is one', () => {
    const a = part('a', 2, 1, { mirror: 'b' });
    const b = part('b', -2, 1, { mirror: 'a' });
    expect(twinOnTable([a, b], a)).toBe(b);
  });

  it('is an unlinked part of the same kind at the mirror place, so no second twin is made', () => {
    const a = part('a', 2, 1);
    const b = part('b', -2, 1);
    expect(twinOnTable([a, b, part('c', -2, 3)], a)).toBe(b);
  });

  it('is nothing for a part on the axis, a different part, or another size', () => {
    expect(twinOnTable([part('a', 0, 1), part('b', 0, 1)], part('a', 0, 1))).toBeUndefined();
    expect(twinOnTable([part('a', 2, 1), part('b', -2, 1, { partId: 'engine-a' } as Partial<TablePart>)], part('a', 2, 1))).toBeUndefined();
    expect(twinOnTable([part('a', 2, 1), part('b', -2, 1, { params: { diameterM: 2 } } as Partial<TablePart>)], part('a', 2, 1))).toBeUndefined();
  });
});
