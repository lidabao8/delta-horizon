import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { testCatalog } from '../testing/catalog';
import { balanceTableMarkdown } from './balanceTable';

/** Milestone 18: `docs/balance-table.md` is regenerated from the data and must be current. */
const path = fileURLToPath(new URL('../../../docs/balance-table.md', import.meta.url));

describe('the balance table', () => {
  it('is current with the data files (UPDATE_BALANCE_TABLE=1 rewrites it)', () => {
    const fresh = balanceTableMarkdown(testCatalog());
    if (process.env.UPDATE_BALANCE_TABLE) writeFileSync(path, fresh);
    expect(existsSync(path), 'docs/balance-table.md is missing: run with UPDATE_BALANCE_TABLE=1').toBe(true);
    expect(readFileSync(path, 'utf8'), 'docs/balance-table.md is stale: run with UPDATE_BALANCE_TABLE=1').toBe(fresh);
  });

  it('lists every part, node and milestone', () => {
    const catalog = testCatalog();
    const text = balanceTableMarkdown(catalog);
    for (const part of catalog.partList) expect(text).toContain(`| ${part.name} |`);
    for (const node of catalog.tech) expect(text).toContain(`| ${node.name} |`);
    for (const id of Object.keys(catalog.career.milestones)) expect(text).toContain(`| ${id} |`);
  });
});
