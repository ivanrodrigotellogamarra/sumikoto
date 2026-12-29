import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn } from '@storybook/test';
import { SumiSelect, type SumiSelectOption } from './SumiSelect';

const BASE_OPTIONS: SumiSelectOption[] = [
  { value: 'sumie', label: 'Sumi-e' },
  { value: 'sumie_dark', label: 'Sumi-e Oscuro' },
  { value: 'indigo_night', label: 'Noche Índigo' },
  { value: 'sakura_warm', label: 'Sakura Cálido' },
  { value: 'pixel', label: 'Pixel Retro' },
];

const BADGED_OPTIONS: SumiSelectOption[] = [
  { value: 'word', label: '1 Palabra', badge: 'N5' },
  { value: 'cloze', label: 'Frase con hueco', badge: 'Recomendado' },
  { value: 'sentence', label: 'Oración completa', badge: 'Pro' },
  { value: 'listening', label: 'Escucha activa', badge: 'Próximamente', disabled: true },
];

const meta = {
  title: 'Atomics/SumiSelect',
  component: SumiSelect,
  tags: ['autodocs'],
  args: {
    value: 'sumie',
    options: BASE_OPTIONS,
    onChange: fn(),
    ariaLabel: 'Estilo visual',
  },
  render: function RenderSumiSelect(args) {
    const [val, setVal] = useState(args.value);
    return (
      <div style={{ minHeight: 240, display: 'flex', alignItems: 'flex-start' }}>
        <SumiSelect
          {...args}
          value={val}
          onChange={(next) => {
            setVal(next);
            args.onChange(next);
          }}
        />
      </div>
    );
  },
} satisfies Meta<typeof SumiSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithBadgesAndDisabled: Story = {
  args: {
    value: 'cloze',
    options: BADGED_OPTIONS,
    ariaLabel: 'Modo de práctica',
  },
};

export const Placeholder: Story = {
  args: {
    value: '',
    placeholder: 'Elige un tema…',
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
    value: 'sumie',
  },
};
