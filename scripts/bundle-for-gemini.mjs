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
// `--job W-N` (docs/gemini-waves.md): one small file with the job's own section and only the code that job touches, tests
// included, in gemini-bundle/wave-W/. A Gem cannot take the whole-project bundles (too large), so each job gets its own file.
// `--waves` writes every job's file.
const jobIndex = args.indexOf('--job');
const job = jobIndex >= 0 ? args[jobIndex + 1] : null;
// A Gemini message reads only about 80 KB of attachments in all (one file or several: the rest comes through cut off or
// empty), so a job file is kept under this, and the script warns when one is not.
const JOB_LIMIT_CHARS = 60_000;
// Waves 1 and 2 under their first names (the sections of their job lists).
const OLD_JOBS = {
  1: ['src/render/parts/engines.ts', 'src/render/parts/parts.test.ts', 'src/render/flightView/plume.ts', 'data/parts.json'],
  '1b': ['src/render/parts/structure.ts', 'src/render/flightView/vesselGraphic.ts', 'data/parts.json'],
  2: ['src/render/planetShape.ts', 'src/render/flightView/ground.ts', 'src/render/flightView/sky.ts', 'data/bodies.json'],
  '2b': ['src/render/mapView/mapView.ts', 'data/bodies.json'],
  3: ['src/app/hudExtras.ts', 'src/ui/hud/flightHud.ts', 'src/ui/hud/flightHud.test.ts', 'src/sim/world/fuelUpkeep.ts'],
  '3b': ['src/ui/hud/warpIndicator.ts', 'src/ui/hud/warpIndicator.test.ts', 'src/sim/world/burnWarp.ts'],
  4: ['src/sim/world/burnWarp.ts', 'src/sim/world/burnWarp.test.ts', 'src/sim/world/warp.ts', 'src/sim/world/context.ts', 'src/sim/world/state.ts', 'src/render/mapView/conicPath.ts', 'data/tuning.json'],
  5: ['src/sim/vessel/engine.ts', 'src/sim/vessel/assemble.ts', 'src/sim/data/partSchema.ts', 'data/parts.json'],
  6: ['src/sim/world/commands.ts', 'src/sim/world/events.ts', 'src/sim/bodies/atmosphere.ts'],
  '6b': ['src/ui/builderPanel.ts', 'src/sim/vessel/overlap.ts', 'src/sim/vessel/sizing.ts', 'src/sim/vessel/placement.ts', 'src/sim/vessel/builderWarnings.ts', 'data/parts.json'],
  7: ['src/sim/world/spawn.ts', 'src/sim/world/records.ts', 'src/ui/settingsScreen.ts', 'src/ui/recordsScreen.ts'],
  8: ['src/app/hints.ts', 'src/app/hints.test.ts', 'src/sim/world/events.ts', 'data/bodies.json'],
  '8b': ['src/audio/eventSounds.ts', 'src/audio/audioEngine.ts', 'src/audio/synth.ts', 'src/audio/mix.ts', 'src/audio/audio.test.ts', 'src/sim/world/events.ts'],
  9: ['data/parts.json', 'data/bodies.json', 'data/tuning.json', 'data/tech.json'],
  // The polish jobs (docs/polish-gemini-jobs.md).
  p1: ['src/render/flightView/flowFx.ts', 'src/render/flightView/reentry.ts', 'src/render/flightView/aero.ts'],
  p2: ['src/ui/pauseMenu.ts', 'src/ui/components.css', 'src/ui/overlay.css', 'src/ui/base.css'],
  p3: ['src/render/camera.ts', 'src/render/camera.test.ts'],
  p4: ['src/render/parts/fusion.ts', 'src/render/flightView/vesselGraphic.ts'],
  p5: ['src/render/builderView/builderView.ts', 'src/sim/vessel/launchChecklist.ts', 'src/sim/vessel/launchChecklist.test.ts'],
  p6: ['src/ui/mainMenu.ts', 'src/ui/shell.css', 'src/ui/components.css', 'src/ui/base.css'],
  p6b: ['src/ui/pauseMenu.ts', 'src/ui/overlay.css', 'src/ui/components.css', 'src/ui/base.css'],
};
const WAVE_DOCS = { 1: 'docs/fusion-gemini-jobs.md', 2: 'docs/polish-gemini-jobs.md', 3: 'docs/gemini-wave-3.md' };
/** Every job by its wave name: its job list, the section in it, and the files. */
const JOBS = {
  ...Object.fromEntries(
    [['1a', '1'], ['1b', '1b'], ['2a', '2'], ['2b', '2b'], ['3a', '3'], ['3b', '3b'], ['4', '4'], ['5', '5'], ['6a', '6'], ['6b', '6b'], ['7', '7'], ['8a', '8'], ['8b', '8b'], ['9', '9']].map(([n, old]) => [`1-${n}`, { section: old, paths: OLD_JOBS[old] }]),
  ),
  ...Object.fromEntries([['1', 'p1'], ['2', 'p2'], ['3', 'p3'], ['4', 'p4'], ['5', 'p5'], ['6a', 'p6'], ['6b', 'p6b']].map(([n, old]) => [`2-${n}`, { section: old, paths: OLD_JOBS[old] }])),
  '3-1': { section: '3-1', paths: ['src/render/flightView/flowFx.ts', 'src/render/flightView/flowFx.test.ts', 'src/render/flightView/reentry.ts', 'src/render/flightView/aero.ts', 'src/render/flightView/inflation.ts'] },
  '3-2': { section: '3-2', paths: ['src/render/parts/engines.ts', 'src/render/parts/fusion.ts', 'src/render/parts/fusion.test.ts'] },
};
const wave = job === null ? null : job.split('-')[0];
const JOB_DOC = job === null ? null : WAVE_DOCS[wave];
const JOB_DOCS = JOB_DOC ? [JOB_DOC] : [];
const jobDir = wave === null ? null : `wave-${wave}`;
// In a job file the data files are cut to the fusion milestone's entries (with one ordinary part or body kept as an example).
const FUSION_BODIES = ['tempest', 'titanus', 'aster', 'cradle'];
function jobText(f, text) {
  if (job === null) return text;
  // The job list is cut to what already works and this job's own section.
  if (f === JOB_DOC) {
    const section = (id) => text.match(new RegExp(`\\*\\*Job ${id}:[\\s\\S]*?(?=\\n\\*\\*Job |\\n## |$)`));
    // A "b" job has its own section in the polish list, and shares its number's section in the fusion list.
    const id = JOBS[job].section;
    const own = section(id) ?? section(id.replace(/b$/, ''));
    const works = text.match(/## What already works[\s\S]*?(?=\n## )/);
    return `# Gemini job ${job}\n\n${works ? works[0] : ''}\n## Your job (job ${job})\n${own ? own[0] : ''}\nDon't ask for more files: where something is not attached, work from what you can see and list any guesses under "Wiring for Claude".\n`;
  }
  if (f === 'data/parts.json') {
    const tech = JSON.parse(readFileSync(join(root, 'data/tech.json'), 'utf8'));
    const fusionNode = tech.nodes.find((n) => n.id === 'fusion');
    const ids = new Set([...(fusionNode?.unlocks.parts ?? []), 'engine-ion', 'tank']);
    const data = JSON.parse(text);
    return `// Cut to the fusion parts, the ion engine and one ordinary tank (the full file has ${data.parts.length} parts).\n` + JSON.stringify({ ...data, parts: data.parts.filter((p) => ids.has(p.id)) }, null, 2);
  }
  if (f === 'data/bodies.json') {
    const data = JSON.parse(text);
    const key = Object.keys(data).find((k) => Array.isArray(data[k]));
    return `// Cut to the three giants and Cradle (the full file has every body).\n` + JSON.stringify({ ...data, [key]: data[key].filter((b) => FUSION_BODIES.includes(b.id)) }, null, 2);
  }
  if (f === 'data/tuning.json') return `// Cut to the fusion block.\n` + JSON.stringify({ fusion: JSON.parse(text).fusion }, null, 2);
  if (f === 'data/tech.json') {
    const data = JSON.parse(text);
    const key = Object.keys(data).find((k) => Array.isArray(data[k]));
    return `// Cut to the fusion node and the nodes it requires.\n` + JSON.stringify({ [key]: data[key].filter((n) => ['fusion', 'nuclear', 'fission'].includes(n.id)) }, null, 2);
  }
  return text;
}
if (args.includes('--waves')) {
  for (const id of Object.keys(JOBS)) execFileSync(process.execPath, [process.argv[1], '--job', id], { stdio: 'inherit' });
  process.exit(0);
}
if (job !== null && !JOBS[job]) {
  console.error(`No job "${job}". Jobs: ${Object.keys(JOBS).join(', ')} (docs/gemini-waves.md).`);
  process.exit(1);
}
const withTests = args.includes('--tests') || job !== null;
// `--job N --fix`: the same job file, plus every file changed since the last checkpoint (`git add -A`; new files too), so Gemini sees the code its
// diff made and can fix the tests that fail. Written as job-N-fix.md.
const fix = job !== null && args.includes('--fix');
const gitLines = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
const changed = fix ? [...gitLines('diff', '--name-only'), ...gitLines('ls-files', '--others', '--exclude-standard')] : [];
const customPaths = job !== null ? [...new Set([...JOB_DOCS, ...JOBS[job].paths, ...changed])] : args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--job');

const tracked = [...gitLines('ls-files'), ...(fix ? gitLines('ls-files', '--others', '--exclude-standard') : [])];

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
  const text = jobText(f, readFileSync(join(root, f), 'utf8'));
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
    mkdirSync(join(outDir, jobDir), { recursive: true });
    const out = join(jobDir, fix ? `job-${job}-fix.md` : `job-${job}.md`);
    const intro = fix ? `Job ${job} (${JOB_DOC}) with your diff applied: the job's files and every file changed since the last checkpoint, as they are now.` : `The job and the files for job ${job} (${JOB_DOC}).`;
    results.push(writeBundle(out, `job ${job}${fix ? ', fix' : ''}`, intro, files));
    const chars = readFileSync(join(outDir, out), 'utf8').length;
    if (chars > JOB_LIMIT_CHARS) console.warn(`${out} is ${Math.round(chars / 1000)} KB, over the ${JOB_LIMIT_CHARS / 1000} KB Gemini reads whole.`);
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
