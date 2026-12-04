import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { scienceList, subjectPayout } from './experiments';
import { scienceTables } from './scienceExport';

describe('the science spreadsheets', () => {
  const catalog = testCatalog();
  const tables = scienceTables(catalog);
  const lines = (name: string): string[] => tables[name]!.trim().split('\n');

  it('have one subject row per subject the game lists, paying what the game pays', () => {
    const subjects = scienceList({ scienceCollected: {} }, catalog);
    const rows = lines('subjects.csv').slice(1);
    expect(rows).toHaveLength(subjects.length);
    const first = subjects[0]!;
    const row = rows.find((line) => line.startsWith(`${first.key},`))!;
    const header = lines('subjects.csv')[0]!.split(',');
    const value = Number(row.split(',')[header.indexOf('first_result_brought_home')]);
    expect(value).toBeCloseTo(subjectPayout(first.key, 0, catalog), 2);
  });

  it('list every tech node and every body with science', () => {
    expect(lines('tech.csv').slice(1)).toHaveLength(catalog.tech.length);
    expect(lines('bodies.csv').slice(1)).toHaveLength(Object.keys(catalog.career.science.bodies).length);
  });
});
