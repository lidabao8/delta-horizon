// Runs the flight checks (golden records, scripted missions, the balance table) and compares them with the known state in scripts/flight-baseline.json, so a
// change that alters how rockets fly is reported instead of lost among old failures.
//
//   npm run flight-check                    -> run and compare with the baseline
//   npm run flight-check -- --save-baseline -> make the current results the baseline
//
// Only --save-baseline writes the baseline. Do that only after the user agrees that the
// change in flight is meant (see CLAUDE.md, "Flight impact").

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const baselinePath = join(root, 'scripts', 'flight-baseline.json');
const saveBaseline = process.argv.includes('--save-baseline');

// The records were made in a cloud session, and a Mac rounds the last digits of these flights differently (docs/handoff.md,
// "Flight checks"). Only on a Mac, and only for these, a difference of rounding size is not reported as a change.
const MAC_ROUNDING = [
  'Milestone 3 lumen-tilted-touchdown', 'Milestone 3 node-burn', 'Milestone 3 starter-ascent', 'Milestone 3 starter-early-drops',
  'fly exactly as before Milestone 3 three-tanks', 'side-engine: a short ascent from the pad',
  'boosters-ascent', 'boosters-crossfeed-ascent', 'legs-stowed-landing', 'into Lumen’s sphere, and stopped before the ground',
];
// Rounding grows past 1e-9 over these two long flights, so their first difference is held to LONG_LIMIT instead.
const MAC_LONG = { 'goldenMission.test.ts': 'mission-cradle-lumen.json', 'goldenReturn.test.ts': 'mission-lumen-return.json' };
const LONG_LIMIT = 1e-7;
const onMac = process.platform === 'darwin';

/** Runs the flight checks (all, or some files) and returns how many ran, which failed, and what they printed. */
function runChecks(files = [], env = {}) {
  const out = join(mkdtempSync(join(tmpdir(), 'dh-flight-')), 'results.json');
  const run = spawnSync('npx', ['vitest', 'run', ...files, '--reporter=json', '--reporter=default', `--outputFile.json=${out}`], {
    cwd: root,
    env: { ...process.env, COMPARE_GOLDEN: '', DH_FLIGHT_CHECKS: '1', ...env },
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (!existsSync(out)) {
    console.error('The flight checks did not run:\n' + String(run.error ?? run.stderr ?? run.stdout).slice(-3000));
    process.exit(2);
  }
  const failed = [];
  let count = 0;
  for (const file of JSON.parse(readFileSync(out, 'utf8')).testResults) {
    const name = relative(root, file.name);
    if (file.assertionResults.length === 0 && file.status === 'failed') failed.push(`${name} (the file did not load)`);
    for (const t of file.assertionResults) {
      count++;
      if (t.status === 'failed') failed.push(`${name} > ${t.fullName}`);
    }
  }
  return { count, failed: failed.sort(), printed: `${run.stdout}\n${run.stderr}` };
}

const strict = runChecks();
const total = strict.count;
const rounding = []; // known on a Mac, and no bigger than rounding
const unsure = []; // the long flights, first difference near rounding size
const tiny = new Set(); // rounding size, but not known: a real change, however small
let failing = strict.failed;
if (failing.length) {
  // Compare mode allows 1e-9 (src/sim/testing/golden.ts).
  const files = [...new Set(failing.map((f) => f.split(' ')[0]))];
  const loose = runChecks(files, { COMPARE_GOLDEN: '1' });
  const beyond = new Set(loose.failed);
  failing = failing.filter((f) => {
    if (!beyond.has(f)) {
      if (onMac && MAC_ROUNDING.some((name) => f.endsWith(name))) {
        rounding.push(f);
        return false;
      }
      tiny.add(f);
      return true;
    }
    const record = Object.entries(MAC_LONG).find(([file]) => f.includes(file))?.[1];
    const line = record && loose.printed.split('\n').find((l) => l.includes(record));
    const pair = line?.match(/: (-?[\d.e+-]+) vs (-?[\d.e+-]+)\s*$/);
    if (!onMac || !pair) return true;
    const [a, b] = [Number(pair[1]), Number(pair[2])];
    if (!(Math.abs(a - b) / Math.max(1, Math.abs(a), Math.abs(b)) <= LONG_LIMIT)) return true;
    unsure.push(f);
    return false;
  });
}

if (saveBaseline) {
  writeFileSync(baselinePath, JSON.stringify({ savedAt: new Date().toISOString().slice(0, 10), total, failing }, null, 2) + '\n');
  console.log(`Baseline saved: ${total} flight checks, ${failing.length} failing as known.`);
  process.exit(0);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : { failing: [] };
const known = new Set(baseline.failing);
const now = new Set(failing);
const newlyFailing = failing.filter((f) => !known.has(f));
const nowPassing = baseline.failing.filter((f) => !now.has(f));

console.log(`\nFlight checks: ${total} run, ${failing.length} changed or failing (baseline from ${baseline.savedAt ?? 'never'}: ${known.size} failing).`);
if (newlyFailing.length) {
  console.log(`\nCHANGED BY THIS WORK (${newlyFailing.length}): these passed before and fail now, so flight or balance moved:`);
  newlyFailing.forEach((f) => console.log('  - ' + f + (tiny.has(f) ? ' (tiny: under 1e-9, but not a known rounding difference)' : '')));
}
if (nowPassing.length) {
  console.log(`\nNow passing (${nowPassing.length}): these failed before. Something they cover changed:`);
  nowPassing.forEach((f) => console.log('  - ' + f));
}
if (!newlyFailing.length && !nowPassing.length) {
  console.log('\nNo change from the baseline.');
}
if (rounding.length) {
  console.log(`\nRounding only (${rounding.length}): known to differ in the last digits on a Mac. Not a change.`);
}
if (unsure.length) {
  console.log(`\nCan't tell a small change on this Mac (${unsure.length}): rounding grows over these long flights. A cloud session can check them:`);
  unsure.forEach((f) => console.log('  - ' + f));
}
if (known.size) {
  console.log(`\nNote: ${known.size} checks already fail in the baseline and cannot show further changes.`);
}
process.exit(newlyFailing.length ? 1 : 0);
