// Writes Science-mode balance spreadsheets (CSV) into science-table/, from the game's own code
// (src/sim/career/scienceExport.ts), for checking balance in a Gemini chat or any spreadsheet.
//
//   npm run science-table
//
// See docs/gemini-gem.md, "Recipe 9: Science-mode balance".

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'science-table');

const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
try {
  const { testCatalog } = await server.ssrLoadModule('/src/sim/testing/catalog.ts');
  const { scienceTables } = await server.ssrLoadModule('/src/sim/career/scienceExport.ts');
  mkdirSync(outDir, { recursive: true });
  const tables = scienceTables(testCatalog());
  console.log('\nWrote to science-table/:');
  for (const [name, text] of Object.entries(tables)) {
    writeFileSync(join(outDir, name), text);
    console.log(`  ${name.padEnd(16)} ${String(text.trim().split('\n').length - 1).padStart(4)} rows`);
  }
  console.log('\nUpload these to Gemini with docs/balance-table.md (Recipe 9 in docs/gemini-gem.md).');
} finally {
  await server.close();
}
