import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const STYLES_DIR = path.resolve(process.cwd(), 'src/styles');
const MODULES_DIR = path.join(STYLES_DIR, 'modules');
const MANIFEST_PATH = path.join(STYLES_DIR, 'theme.css');

function countBracesOutsideComments(css: string): { open: number; close: number } {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let open = 0;
  let close = 0;
  for (let i = 0; i < withoutComments.length; i += 1) {
    const ch = withoutComments[i];
    if (ch === '{') open += 1;
    else if (ch === '}') close += 1;
  }
  return { open, close };
}

describe('theme.css modular manifest', () => {
  it('contains only ordered @import statements matching existing non-empty modules with no orphans', () => {
    const rawManifest = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const lines = rawManifest
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const importedNames: string[] = [];
    const importRe = /^@import\s+'\.\/modules\/(\d{2}-[a-z0-9-]+\.css)';$/;
    for (const line of lines) {
      const m = line.match(importRe);
      expect(m, `Unexpected line in theme.css: ${line}`).not.toBeNull();
      importedNames.push(m![1]);
    }

    expect(importedNames).toHaveLength(14);
    const numbers = importedNames.map((n) => Number(n.slice(0, 2)));
    for (let i = 0; i < numbers.length; i += 1) {
      expect(numbers[i]).toBe(i + 1);
    }

    const diskFiles = fs
      .readdirSync(MODULES_DIR)
      .filter((f) => f.endsWith('.css'))
      .sort();
    expect(diskFiles).toEqual([...importedNames].sort());

    for (const name of importedNames) {
      const full = path.join(MODULES_DIR, name);
      const stat = fs.statSync(full);
      expect(stat.size, `${name} should be non-empty`).toBeGreaterThan(0);
    }
  });

  it('has balanced braces in every CSS partial module', () => {
    const diskFiles = fs.readdirSync(MODULES_DIR).filter((f) => f.endsWith('.css'));
    for (const name of diskFiles) {
      const content = fs.readFileSync(path.join(MODULES_DIR, name), 'utf8');
      const { open, close } = countBracesOutsideComments(content);
      expect(open, `Unbalanced braces in ${name}: {=${open} }=${close}`).toBe(close);
    }
  });
});
