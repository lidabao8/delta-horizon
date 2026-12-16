import { describe, expect, it } from 'vitest';
import { gameModeOf, uniqueName } from '../app/storage/gameStore';
import { numberedNames } from './gameList';

describe('load screen names', () => {
  it('numbers games that share a name, oldest first', () => {
    const names = numberedNames([
      { id: 'b', name: 'Apollo', createdAt: 2 },
      { id: 'a', name: 'Apollo', createdAt: 1 },
      { id: 'c', name: 'Other', createdAt: 3 },
    ]);
    expect(names.get('a')).toBe('Apollo');
    expect(names.get('b')).toBe('Apollo (2)');
    expect(names.get('c')).toBe('Other');
  });

  it('gives a new game a name not taken', () => {
    expect(uniqueName('Apollo', ['Other'])).toBe('Apollo');
    expect(uniqueName('Apollo', ['apollo', 'Apollo (2)'])).toBe('Apollo (3)');
  });

  it('tells the kind of game from its world', () => {
    expect(gameModeOf({ career: null })).toBe('sandbox');
    expect(gameModeOf({ career: {}, rules: { scienceMode: true } })).toBe('science');
    expect(gameModeOf({ career: {}, rules: { scienceMode: false } })).toBe('career');
  });
});
