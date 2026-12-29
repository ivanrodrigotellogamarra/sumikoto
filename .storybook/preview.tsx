import React from 'react';
import type { Preview } from '@storybook/react';
import { soundEngine } from '../src/core/audio';
import { DEFAULT_OPTIONS } from '../src/core/storage';
import type { FontSizeOption, SumikotoDesktopAPI, VisualTheme } from '../src/types/app';
import '../src/styles/theme.css';

soundEngine.setOptions({
  ...DEFAULT_OPTIONS,
  muted: true,
  bgmVolume: 0,
  sfxVolume: 0,
  ttsVolume: 0,
});

if (typeof window !== 'undefined' && !window.sumikotoAPI) {
  const noopAsync = async () => undefined;
  const stub: Partial<SumikotoDesktopAPI> = {
    isDesktop: false,
    readSave: async () => null,
    writeSave: async () => true,
    getWindowDisplay: async () => ({
      isBorderlessFloating: false,
      showCustomWindowBar: false,
    }),
    openExternal: noopAsync,
    setPreventSleep: noopAsync,
  };
  window.sumikotoAPI = stub as SumikotoDesktopAPI;
}

const THEME_CLASS_MAP: Record<VisualTheme, string> = {
  sumie: 'theme-sumie',
  sumie_dark: 'theme-sumie theme-dark theme-sumie-dark',
  indigo_night: 'theme-sumie theme-dark theme-indigo-night',
  sakura_warm: 'theme-sumie theme-sakura-warm',
  pixel: 'theme-pixel',
};

const THEME_BG_MAP: Record<VisualTheme, { background: string; color: string }> = {
  sumie: { background: '#f4efe6', color: '#1f1b17' },
  sumie_dark: { background: '#17171a', color: '#f0ebe2' },
  indigo_night: { background: '#111829', color: '#e8edf7' },
  sakura_warm: { background: '#fbf0ee', color: '#2b1e21' },
  pixel: { background: '#262133', color: '#f7f1e3' },
};

const preview: Preview = {
  globalTypes: {
    visualTheme: {
      description: 'Tema visual de SUMIKOTO',
      toolbar: {
        title: 'Tema',
        icon: 'paintbrush',
        items: [
          { value: 'sumie', title: 'Sumi-e' },
          { value: 'sumie_dark', title: 'Sumi-e Oscuro' },
          { value: 'indigo_night', title: 'Noche Índigo' },
          { value: 'sakura_warm', title: 'Sakura Cálido' },
          { value: 'pixel', title: 'Pixel Retro' },
        ],
        dynamicTitle: true,
      },
    },
    fontSize: {
      description: 'Escala de tipografía',
      toolbar: {
        title: 'Fuente',
        icon: 'paragraph',
        items: [
          { value: 'small', title: 'Pequeña' },
          { value: 'medium', title: 'Media' },
          { value: 'large', title: 'Grande' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    visualTheme: 'sumie',
    fontSize: 'medium',
  },
  decorators: [
    (Story, context) => {
      const visualTheme = (context.globals.visualTheme ?? 'sumie') as VisualTheme;
      const fontSize = (context.globals.fontSize ?? 'medium') as FontSizeOption;
      const themeClass = THEME_CLASS_MAP[visualTheme] ?? THEME_CLASS_MAP.sumie;
      const colors = THEME_BG_MAP[visualTheme] ?? THEME_BG_MAP.sumie;

      return (
        <div
          className={`${themeClass} font-scale-${fontSize}`}
          style={{
            minHeight: '100%',
            padding: '24px',
            borderRadius: '8px',
            backgroundColor: colors.background,
            color: colors.color,
          }}
        >
          <Story />
        </div>
      );
    },
  ],
  parameters: {
    layout: 'padded',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
