// Packs the project into Markdown files for a Gemini chat or Gem.
//
//   npm run bundle                      -> every area file in gemini-bundle/
//   npm run bundle -- src/ui data       -> gemini-bundle/custom.md with just those paths
//   npm run bundle -- --tests src/ui    -> the same, with the *.test.ts files included
//
// Only files tracked by git are included. JSON under src/ (golden records and save
// fixtures) and test files are left out unless asked for: they are large and Gemini
// rarely needs them. See docs/gemini-gem.md for how the files are used.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const outDir = join(root, 'gemini-bundle');

const args = process.argv.slice(2);
// `--job N` (the fusion jobs in docs/fusion-gemini-jobs.md): one small file with the rules, the fusion docs and only the code
// that job touches, tests included. A Gem cannot take the whole-project bundles (too large), so each job gets its own file.
const jobIndex = args.indexOf('--job');
const job = jobIndex >= 0 ? args[jobIndex + 1] : null;
const JOB_DOCS = ['CLAUDE.md', 'docs/milestone-fusion.md', 'docs/fusion-gemini-jobs.md'];
// A Gemini chat cuts an attached file off somewhere past 60 KB, so a job's bundle is split into parts no bigger than this.
const PART_CHARS = 40_000;
const JOBS = {
  1: ['src/render/parts', 'src/render/flightView/plume.ts', 'src/render/flightView/vesselGraphic.ts', 'src/render/flightView/partDrawing.test.ts', 'data/parts.json', 'src/sim/data/partSchema.ts'],
  2: ['src/render/planetShape.ts', 'src/render/sceneBackdrop.ts', 'src/render/cloudField.ts', 'src/render/flightView/ground.ts', 'src/render/flightView/sky.ts', 'src/render/flightView/clouds.ts', 'src/render/mapView/mapView.ts', 'data/bodies.json', 'src/sim/data/bodySchema.ts', 'src/sim/bodies/system.ts'],
  3: ['src/ui/hud', 'src/ui/hud.css', 'src/app/hudExtras.ts', 'src/app/warpMeter.ts', 'src/sim/world/fuelUpkeep.ts', 'src/sim/world/burnWarp.ts', 'src/sim/vessel/assemble.ts', 'src/ui/format.ts'],
  4: ['src/sim/world/burnWarp.ts', 'src/sim/world/warp.ts', 'src/sim/world/state.ts', 'src/sim/world/burnWarp.test.ts', 'src/render/mapView', 'src/sim/testing/sim.ts'],
  5: ['src/sim/world/advanceVessel.ts', 'src/sim/power/summary.ts', 'src/sim/vessel/assemble.ts', 'src/sim/vessel/engine.ts', 'src/sim/data/partSchema.ts', 'data/parts.json'],
  6: ['src/sim/world/commands.ts', 'src/sim/vessel/sizing.ts', 'src/sim/vessel/overlap.ts', 'src/sim/vessel/builderWarnings.ts', 'src/ui/builderPanel.ts', 'src/sim/data/partSchema.ts', 'src/sim/data/blueprintSchema.ts', 'src/sim/bodies/atmosphere.ts'],
  7: ['src/sim/world/spawn.ts', 'src/sim/world/records.ts', 'src/sim/career/rules.ts', 'src/ui/mainMenu.ts', 'src/ui/recordsScreen.ts', 'src/ui/settingsScreen.ts'],
  8: ['src/audio', 'src/app/hints.ts', 'src/ui/eventMessages.ts', 'src/ui/messages.ts', 'src/sim/world/events.ts', 'src/ui/partMenu.ts'],
  9: ['data', 'docs/balance-table.md', 'src/sim/career/scienceExport.ts'],
};
if (job !== null && !JOBS[job]) {
  console.error(`No job "${job}". Jobs are 1 to 9 (docs/fusion-gemini-jobs.md).`);
  process.exit(1);
}
const withTests = args.includes('--tests') || job !== null;
const customPaths = job !== null ? [...JOB_DOCS, ...JOBS[job]] : args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--job');

const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

const isTest = (f) => /\.test\.ts$/.test(f);
const isBigData = (f) => f.startsWith('src/') && f.endsWith('.json');
const isText = (f) => /\.(ts|mjs|js|json|css|html|md)$/.test(f);

function keep(f) {
  if (!isText(f)) return false;
  if (f === 'package-lock.json') return false;
  if (isBigData(f)) return false;
  if (f.startsWith('src/sim/testing/')) return withTests;
  if (isTest(f)) return withTests;
  return true;
}

const under = (prefixes) => (f) => prefixes.some((p) => f === p || f.startsWith(p.replace(/\/?$/, '/')));

const fence = (f) => {
  const ext = f.split('.').pop();
  return { ts: 'ts', mjs: 'js', js: 'js', json: 'json', css: 'css', html: 'html', md: 'markdown' }[ext] ?? '';
};

function fileBlock(f) {
  const text = readFileSync(join(root, f), 'utf8');
  // Four backticks, so Markdown files with their own code blocks stay intact.
  return `\n## File: ${f}\n\n\`\`\`\`${fence(f)}\n${text.replace(/\s+$/, '')}\n\`\`\`\`\n`;
}

function tree(files) {
  return files
    .map((f) => {
      const lines = readFileSync(join(root, f), 'utf8').split('\n').length;
      return `${f}  (${lines} lines)`;
    })
    .join('\n');
}

const tokens = (s) => Math.round(s.length / 4);

function writeBundle(name, title, intro, files) {
  const body =
    `# Delta Horizon: ${title}\n\n${intro}\n\nGenerated ${new Date().toISOString().slice(0, 10)} ` +
    `from commit ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()}. ` +
    `${files.length} files.\n` +
    files.map(fileBlock).join('');
  writeFileSync(join(outDir, name), body);
  return { name, files: files.length, tokens: tokens(body) };
}

const allKept = tracked.filter(keep);
const docs = ['CLAUDE.md', 'docs/design-status.md', 'docs/handoff.md', 'docs/decisions.md', 'docs/milestone-fusion.md', 'docs/fusion-gemini-jobs.md'];

mkdirSync(outDir, { recursive: true });
const results = [];

if (customPaths.length > 0) {
  const files = allKept.filter(under(customPaths));
  const missing = customPaths.filter((p) => !tracked.some(under([p])));
  if (missing.length) console.warn(`Not found in git: ${missing.join(', ')}`);
  if (files.length === 0) {
    console.error('No files matched. Give paths relative to the project folder, such as src/ui or data.');
    process.exit(1);
  }
  if (job !== null) {
    // Old parts of this job go first, then the files are packed in order into parts of at most PART_CHARS (a file larger than
    // that gets a part of its own).
    for (const name of readdirSync(outDir)) if (name.startsWith(`job-${job}-`) || name === `job-${job}.md`) rmSync(join(outDir, name));
    const parts = [];
    let current = [];
    let size = 0;
    for (const f of files) {
      const length = fileBlock(f).length;
      if (current.length > 0 && size + length > PART_CHARS) {
        parts.push(current);
        current = [];
        size = 0;
      }
      current.push(f);
      size += length;
    }
    if (current.length > 0) parts.push(current);
    parts.forEach((partFiles, index) => {
      results.push(
        writeBundle(
          `job-${job}-part${index + 1}.md`,
          `fusion job ${job}, part ${index + 1} of ${parts.length}`,
          `Part ${index + 1} of ${parts.length} of the files for fusion job ${job} (docs/fusion-gemini-jobs.md). Read every part before answering.`,
          partFiles,
        ),
      );
    });
  } else results.push(
    writeBundle(
      'custom.md',
      'selected files',
      'The files picked for this task. The project rules are in CLAUDE.md (in project.md or the Gem).',
      files,
    ),
  );
} else {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const projectFiles = [
    ...docs,
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    ...allKept.filter(under(['data'])),
  ].filter((f) => tracked.includes(f));
  const project = writeBundle(
    'project.md',
    'project overview',
    'The rules, the current state, every decision so far, the data files, and a list of every source file ' +
      '(the code itself is in the area files). Read CLAUDE.md first.\n\n## Every source file\n\n```\n' +
      tree(allKept.filter(under(['src']))) +
      '\n```',
    projectFiles,
  );
  results.push(project);

  const areas = [
    ['sim.md', 'simulation (src/sim)', 'Pure TypeScript physics, orbits, vessels, career and saves. Never imports PixiJS or touches the DOM.', ['src/sim']],
    ['render.md', 'rendering (src/render)', 'PixiJS drawing: flight, map and builder views, part art, effects.', ['src/render']],
    ['ui-audio.md', 'interface and sound (src/ui, src/audio)', 'Plain DOM/CSS HUD, menus and panels; Web Audio sound synthesized in code.', ['src/ui', 'src/audio']],
    ['app.md', 'app shell (src/app)', 'Main loop, scenes, input bindings, storage, dev tools.', ['src/app', 'src/main.ts', 'index.html', 'gallery.html', 'scripts']],
  ];
  const claimed = new Set(projectFiles);
  for (const [name, title, intro, prefixes] of areas) {
    const files = allKept.filter(under(prefixes)).filter((f) => !claimed.has(f));
    files.forEach((f) => claimed.add(f));
    results.push(writeBundle(name, title, intro, files));
  }
}

console.log('\nWrote to gemini-bundle/:');
for (const r of results) {
  console.log(`  ${r.name.padEnd(14)} ${String(r.files).padStart(4)} files   ~${(r.tokens / 1000).toFixed(0)}k tokens`);
}
console.log('\nGemini reads about 1,000k tokens at once. Upload only the files a task needs.');
