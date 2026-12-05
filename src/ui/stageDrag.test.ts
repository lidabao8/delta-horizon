import { describe, expect, it } from 'vitest';
import { dropAt } from './stageDrag';

describe('where a part dragged in the staging list lands', () => {
  // Stage 2 drawn on top, then 1 (the next to fire), then 0 (fired, closed); rows 40 px tall, 6 px apart.
  const rows = [
    { stage: 2, top: 100, bottom: 140, open: true },
    { stage: 1, top: 146, bottom: 186, open: true },
    { stage: 0, top: 192, bottom: 232, open: false },
  ];

  it('goes into the stage it is let go on', () => {
    expect(dropAt(rows, 120)).toEqual({ kind: 'into', stage: 2 });
    expect(dropAt(rows, 166)).toEqual({ kind: 'into', stage: 1 });
  });

  it('makes a new stage between two, or above the top', () => {
    expect(dropAt(rows, 143)).toEqual({ kind: 'insert', at: 2 });
    expect(dropAt(rows, 80)).toEqual({ kind: 'insert', at: 3 });
    expect(dropAt(rows, 102)).toEqual({ kind: 'insert', at: 3 });
  });

  it('never goes into or under a fired stage', () => {
    expect(dropAt(rows, 210)).toBeNull();
    expect(dropAt(rows, 240)).toBeNull();
    // Just above the fired stage: a new stage under the next one, still unfired.
    expect(dropAt(rows, 190)).toEqual({ kind: 'insert', at: 1 });
  });
});
