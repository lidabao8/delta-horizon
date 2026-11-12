import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The sim must stay pure: no PixiJS, no DOM, no Node built-ins, and no imports
 * that reach out of `src/sim/`. This test reads every source file under
 * `src/sim/` and fails with the file and reason if one breaks the rule.
 *
 * Test files (`*.test.ts`) and the helpers in `src/sim/testing/` may read
 * fixtures and the real data files from disk. Sim code may not, and may not
 * import those helpers.
 */

const SIM_DIR = dirname(fileURLToPath(import.meta.url));

type Keep = 'code-and-strings' | 'code-only';

/**
 * Blanks out comments (and, for 'code-only', string and template text) so the
 * checks below do not trip on prose such as "the encounter search window".
 * Code inside `${...}` in a template literal is kept.
 */
function strip(source: string, keep: Keep): string {
  let out = '';
  let i = 0;
  // Each entry is the brace depth at which a `${` was opened inside a template.
  const templateDepths: number[] = [];
  let braceDepth = 0;

  const readQuoted = (quote: string): void => {
    let text = quote;
    i += 1;
    while (i < source.length && source[i] !== quote && source[i] !== '\n') {
      if (source[i] === '\\') {
        text += source[i]! + (source[i + 1] ?? '');
        i += 2;
      } else {
        text += source[i]!;
        i += 1;
      }
    }
    text += quote;
    i += 1;
    out += keep === 'code-and-strings' ? text : quote + quote;
  };

  const readTemplateText = (): void => {
    // Called just after a backtick or after the `}` closing a `${...}`.
    while (i < source.length) {
      const ch = source[i]!;
      if (ch === '\\') {
        if (keep === 'code-and-strings') out += ch + (source[i + 1] ?? '');
        i += 2;
      } else if (ch === '`') {
        out += ch;
        i += 1;
        return;
      } else if (ch === '$' && source[i + 1] === '{') {
        out += '${';
        i += 2;
        templateDepths.push(braceDepth);
        braceDepth += 1;
        return;
      } else {
        if (keep === 'code-and-strings' || ch === '\n') out += ch;
        i += 1;
      }
    }
  };

  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const comment = source.slice(i, end === -1 ? source.length : end + 2);
      out += comment.replace(/[^\n]/g, '');
      i += comment.length;
    } else if (ch === "'" || ch === '"') {
      readQuoted(ch);
    } else if (ch === '`') {
      out += ch;
      i += 1;
      readTemplateText();
    } else if (ch === '{') {
      braceDepth += 1;
      out += ch;
      i += 1;
    } else if (ch === '}') {
      braceDepth -= 1;
      out += ch;
      i += 1;
      if (templateDepths.at(-1) === braceDepth) {
        templateDepths.pop();
        readTemplateText();
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function importSpecifiers(source: string): string[] {
  const code = strip(source, 'code-and-strings');
  const patterns = [
    /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  return patterns.flatMap((pattern) => [...code.matchAll(pattern)].map((match) => match[1]!));
}

/** Returns the reasons a sim source file breaks the boundary; empty when it is clean. */
function violations(source: string, filePath: string, simDir: string): string[] {
  const found: string[] = [];
  const testingDir = join(simDir, 'testing');
  const isTestSupport = filePath.endsWith('.test.ts') || filePath.startsWith(testingDir + sep);

  for (const specifier of importSpecifiers(source)) {
    if (specifier === 'pixi.js' || specifier.startsWith('pixi.js/') || specifier.startsWith('@pixi/')) {
      found.push(`imports PixiJS ("${specifier}")`);
    } else if (isTestSupport) {
      // Tests may use Node and read files outside src/sim.
    } else if (specifier.startsWith('node:')) {
      found.push(`imports a Node built-in ("${specifier}")`);
    } else if (specifier.startsWith('.')) {
      const target = resolve(dirname(filePath), specifier);
      if (target !== simDir && !target.startsWith(simDir + sep)) {
        found.push(`imports from outside src/sim ("${specifier}")`);
      } else if (target === testingDir || target.startsWith(testingDir + sep)) {
        found.push(`imports test support ("${specifier}")`);
      }
    }
  }

  const code = strip(source, 'code-only');
  // A bare `document` or `window`, or one reached through globalThis or self.
  // Property access on our own objects (`options.window`) is not a DOM use.
  const domUse = /(?:(?<![.\w$])|\b(?:globalThis|self)\s*\.\s*)(document|window)\b(?!\s*:)/g;
  const names = new Set([...code.matchAll(domUse)].map((match) => match[1]!));
  for (const name of names) found.push(`references \`${name}\``);

  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

describe('sim boundary', () => {
  it('nothing under src/sim imports PixiJS, leaves src/sim, uses Node or touches the DOM', () => {
    const files = sourceFiles(SIM_DIR);
    expect(files.length).toBeGreaterThan(0);

    const self = fileURLToPath(import.meta.url);
    const problems = files
      // This file names the forbidden things in order to look for them.
      .filter((file) => file !== self)
      .flatMap((file) =>
        violations(readFileSync(file, 'utf8'), file, SIM_DIR).map(
          (reason) => `src/sim/${relative(SIM_DIR, file)} ${reason}`,
        ),
      );

    expect(problems).toEqual([]);
  });
});

describe('sim boundary detector', () => {
  const simDir = resolve('/repo/src/sim');
  const check = (source: string, file = 'orbit/kepler.ts'): string[] =>
    violations(source, join(simDir, file), simDir);

  it('flags PixiJS imports', () => {
    expect(check(`import { Graphics } from 'pixi.js';`)).toEqual(['imports PixiJS ("pixi.js")']);
    expect(check(`import type { Container } from "@pixi/display";`)).toHaveLength(1);
    expect(check(`const pixi = await import('pixi.js');`)).toHaveLength(1);
  });

  it('flags DOM references', () => {
    expect(check(`const w = window.innerWidth;`)).toEqual(['references `window`']);
    expect(check(`document.title = 'x';`)).toEqual(['references `document`']);
    expect(check('const s = `${window.devicePixelRatio}`;')).toEqual(['references `window`']);
    expect(check(`globalThis.document.body.append(x);`)).toEqual(['references `document`']);
    expect(check(`if (typeof window !== 'undefined') {}`)).toEqual(['references `window`']);
  });

  it('flags imports that leave src/sim, except from tests', () => {
    expect(check(`import { hud } from '../../ui/hud';`)).toEqual([
      'imports from outside src/sim ("../../ui/hud")',
    ]);
    expect(check(`import bodies from '../../../data/bodies.json';`)).toHaveLength(1);
    expect(check(`import bodies from '../../../data/bodies.json';`, 'data/catalog.test.ts')).toEqual([]);
  });

  it('flags Node built-ins and test support, except from tests and test support', () => {
    expect(check(`import { readFileSync } from 'node:fs';`)).toEqual(['imports a Node built-in ("node:fs")']);
    expect(check(`import { testCatalog } from '../testing/catalog';`)).toEqual([
      'imports test support ("../testing/catalog")',
    ]);
    expect(check(`import { readFileSync } from 'node:fs';`, 'testing/catalog.ts')).toEqual([]);
    expect(check(`import { testCatalog } from '../testing/catalog';`, 'orbit/kepler.test.ts')).toEqual([]);
    expect(check(`document.title = 'x';`, 'testing/catalog.ts')).toEqual(['references \`document\`']);
  });

  it('allows ordinary sim code', () => {
    const source = [
      `import { add } from '../math/vec2';`,
      `import { z } from 'zod';`,
      `// The encounter search window is three orbits; see the design document.`,
      `/* window and document in a block comment */`,
      `const message = 'outside the launch window';`,
      'const label = `search window ${add(1, 2)} document`;',
      `const searchWindowS = options.window * periodS;`,
      `const tuning = { window: 3 };`,
    ].join('\n');
    expect(check(source)).toEqual([]);
  });
});
