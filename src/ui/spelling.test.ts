import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * All text the player reads is in American spelling (user decision,
 * 2026-11-14). This looks at every string literal in the interface, app,
 * drawing, audio and sim code (not test support), and every string value in the data files.
 * Identifiers (`spaceCentre`), comments and object keys are not text the
 * player reads and are left alone.
 */
const BRITISH = [
  'programme', 'programmes', 'centre', 'centres', 'centred', 'colour', 'colours', 'coloured', 'metre', 'metres',
  'kilometre', 'kilometres', 'travelled', 'travelling', 'cancelled', 'cancelling', 'favour', 'favourite', 'behaviour',
  'analyse', 'analysed', 'licence', 'manoeuvre', 'manoeuvres', 'grey', 'tonne', 'tonnes', 'fuelled', 'labelled',
  'modelled', 'refuelling', 'refuelled', 'catalogue', 'realise', 'realised', 'optimise', 'minimise', 'maximise',
  'stabilise', 'stabilised', 'neighbour', 'honour', 'defence', 'recognise', 'organise', 'organised', 'practise',
];
const PATTERN = new RegExp(`\\b(${BRITISH.join('|')})\\b`, 'i');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** String literals in a source file, with comments removed first. */
function stringLiterals(source: string): string[] {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  return withoutComments.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? [];
}

function stringValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringValues);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringValues);
  return [];
}

describe('American spelling in what the player reads', () => {
  it('finds no British spelling in the strings of the interface, app, drawing, audio and sim code', () => {
    const found: string[] = [];
    // The sim holds text the player reads too (refusals, design issues, scenario descriptions); its test support does not.
    const sources = ['src/ui', 'src/app', 'src/render', 'src/audio', 'src/sim']
      .flatMap(files)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.includes('/testing/'));
    for (const file of sources) {
      for (const literal of stringLiterals(readFileSync(file, 'utf8'))) {
        if (PATTERN.test(literal)) found.push(`${file}: ${literal}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('finds none in the data files shown to the player', () => {
    const found: string[] = [];
    for (const file of files('data').filter((name) => name.endsWith('.json'))) {
      for (const text of stringValues(JSON.parse(readFileSync(file, 'utf8')))) {
        if (PATTERN.test(text)) found.push(`${file}: ${text}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('would catch one', () => {
    expect(stringLiterals("const a = 'Space centre'; // the centre").filter((text) => PATTERN.test(text))).toEqual(["'Space centre'"]);
    expect(PATTERN.test('spaceCentre')).toBe(false);
  });
});
