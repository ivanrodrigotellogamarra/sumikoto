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

    expect(importedNames).toHaveLength(16);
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

  it('keeps modal safe-area heights strictly inside painted artwork frames (R-08)', () => {
    const extractHeightLimits = (
      fileName: string,
      selectorSubstring: string,
    ): { ku: number; cqh: number } => {
      const css = fs.readFileSync(path.join(MODULES_DIR, fileName), 'utf8');
      const idx = css.indexOf(selectorSubstring);
      expect(idx, `Selector not found in ${fileName}: ${selectorSubstring}`).toBeGreaterThanOrEqual(
        0,
      );
      const braceStart = css.indexOf('{', idx);
      const braceEnd = css.indexOf('}', braceStart);
      expect(braceStart).toBeGreaterThan(idx);
      expect(braceEnd).toBeGreaterThan(braceStart);
      const body = css.slice(braceStart, braceEnd);
      const match = body.match(/height:\s*min\(calc\(([\d.]+)\s*\*\s*var\(--ku\)\),\s*([\d.]+)cqh\)/);
      expect(match, `Missing height min(calc(*var(--ku)), *cqh) in ${selectorSubstring}`).not.toBeNull();
      return { ku: Number(match![1]), cqh: Number(match![2]) };
    };

    // bg_kotobako.png parchment height = 65.08% (36.61 * var(--ku))
    const pixelScroll = extractHeightLimits('03-kotobako-practice.css', '.kotobako-scroll-safe {');
    expect(pixelScroll.ku).toBeLessThanOrEqual(36);
    expect(pixelScroll.cqh).toBeLessThanOrEqual(64);

    // bg_pizarron_sumie.png inner chalk border height = 69.18% (38.91 * var(--ku))
    const chalkboard = extractHeightLimits(
      '07-chalkboard-and-motion.css',
      '.kotobako-screen.is-pizarron .kotobako-scroll-safe {',
    );
    expect(chalkboard.ku).toBeLessThanOrEqual(38.2);
    expect(chalkboard.cqh).toBeLessThanOrEqual(68.5);

    // bg_progress_sumie.png (73.94%) and Pixel Art framed boards (73.67%)
    const pixelFramed = extractHeightLimits(
      '06-pixel-and-progress.css',
      '.viewport-shell.theme-pixel .kotobako-screen.is-framed-sheet .kotobako-scroll-safe {',
    );
    expect(pixelFramed.ku).toBeLessThanOrEqual(39.5);
    expect(pixelFramed.cqh).toBeLessThanOrEqual(70.5);

    const sumieFramed = extractHeightLimits(
      '06-pixel-and-progress.css',
      '.viewport-shell.theme-sumie .kotobako-screen:not(.is-pizarron) .kotobako-scroll-safe {',
    );
    expect(sumieFramed.ku).toBeLessThanOrEqual(39.5);
    expect(sumieFramed.cqh).toBeLessThanOrEqual(70.5);
  });

  it('provides dark-theme overrides for summary views, button hovers, and secondary modals (R-09)', () => {
    const css = fs.readFileSync(
      path.join(MODULES_DIR, '11-visual-themes-and-controls.css'),
      'utf8',
    );
    const requiredDarkSelectors = [
      '.viewport-shell.theme-dark .kotobako-screen:not(.is-pizarron) .kotobako-summary-head h3',
      '.viewport-shell.theme-dark .kotobako-screen:not(.is-pizarron) .summary-stat-card',
      '.viewport-shell.theme-dark .kotobako-screen:not(.is-pizarron) .kotobako-perfect-msg',
      '.viewport-shell.theme-dark .kana-screen .kotobako-ink-btn:hover:not(:disabled)',
      '.viewport-shell.theme-dark .manual-grammar-intro',
      '.viewport-shell.theme-dark .grammar-nav-empty',
      '.viewport-shell.theme-dark .srs-empty-list',
      '.viewport-shell.theme-dark .profiles-field',
      '.viewport-shell.theme-dark .kotobako-screen:not(.is-pizarron) .kotobako-ink-btn.is-danger-outline',
    ];
    for (const sel of requiredDarkSelectors) {
      expect(css, `Missing dark-theme override: ${sel}`).toContain(sel);
    }

    const pixelCss = fs.readFileSync(
      path.join(MODULES_DIR, '16-pixel-and-responsive-polish.css'),
      'utf8',
    );
    expect(pixelCss).toContain('.viewport-shell.theme-pixel .srs-pie-card');
  });

  it('keeps column modal scroll bodies stretched so content centers cleanly', () => {
    const css = fs.readFileSync(
      path.join(MODULES_DIR, '05-profiles-and-import.css'),
      'utf8',
    );
    const getRuleBody = (selector: string): string => {
      const idx = css.indexOf(selector);
      expect(idx, `Selector not found: ${selector}`).toBeGreaterThanOrEqual(0);
      const braceStart = css.indexOf('{', idx);
      const braceEnd = css.indexOf('}', braceStart);
      expect(braceStart).toBeGreaterThan(idx);
      expect(braceEnd).toBeGreaterThan(braceStart);
      return css.slice(braceStart + 1, braceEnd);
    };

    expect(getRuleBody('.kotobako-scroll-body.is-import {')).toMatch(/align-items:\s*stretch;/);
    expect(getRuleBody('.kotobako-scroll-body.is-profiles {')).toMatch(/align-items:\s*stretch;/);
    expect(getRuleBody('.import-dropzone-panel {')).toMatch(/width:\s*100%;/);
  });
});
