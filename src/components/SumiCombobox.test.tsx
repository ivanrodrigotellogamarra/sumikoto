import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../core/audio';
import { SumiCombobox } from './SumiCombobox';

function ControlledCombobox({ options }: { options: string[] }) {
  const [val, setVal] = useState('google/gemma-4-e2b');
  return (
    <div className="viewport-shell theme-dark">
      <SumiCombobox
        value={val}
        options={options}
        ariaLabel="ID de modelo manual"
        onChange={setVal}
      />
    </div>
  );
}

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.tsx') &&
      !entry.name.endsWith('.test.tsx') &&
      !entry.name.endsWith('.stories.tsx')
    ) {
      out.push(full);
    }
  }
  return out;
}

describe('SumiCombobox', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  });

  it('opens themed portal listbox, filters options, and supports mouse and keyboard selection', async () => {
    const user = userEvent.setup();
    render(
      <ControlledCombobox
        options={['google/gemma-4-e2b', 'qwen2.5:7b', 'openai/gpt-4o-mini']}
      />,
    );

    const input = screen.getByRole('combobox', { name: 'ID de modelo manual' });
    await user.click(screen.getByRole('button', { name: 'Mostrar sugerencias' }));

    const listbox = screen.getByRole('listbox', { name: 'Sugerencias de ID de modelo manual' });
    expect(listbox.className).toContain('sumi-select-menu');
    expect(within(listbox).getAllByRole('option')).toHaveLength(3);

    // Filtering
    fireEvent.change(input, { target: { value: 'qwen' } });
    expect(within(listbox).getAllByRole('option')).toHaveLength(1);
    expect(within(listbox).getByRole('option', { name: 'qwen2.5:7b' })).toBeInTheDocument();

    // Keyboard select
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('qwen2.5:7b');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Escape closes
    await user.click(screen.getByRole('button', { name: 'Mostrar sugerencias' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('guard: forbids native <datalist> and <select> elements across src/**/*.tsx', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files = collectTsxFiles(srcRoot);
    const offenders: string[] = [];

    for (const filePath of files) {
      const text = fs.readFileSync(filePath, 'utf8');
      if (/<datalist\b|<select\b/i.test(text)) {
        offenders.push(path.relative(process.cwd(), filePath));
      }
    }

    expect(offenders).toEqual([]);
  });
});
