import type { StorybookConfig } from '@storybook/react-vite';
import type { PluginOption } from 'vite';

function stripDevSttPlugin(plugins: PluginOption[] | undefined): PluginOption[] {
  if (!plugins) return [];
  const out: PluginOption[] = [];
  for (const item of plugins) {
    if (Array.isArray(item)) {
      out.push(...stripDevSttPlugin(item));
    } else if (
      item &&
      typeof item === 'object' &&
      'name' in item &&
      item.name === 'sumikoto-dev-stt'
    ) {
      continue;
    } else {
      out.push(item);
    }
  }
  return out;
}

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-essentials'],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  staticDirs: ['../public'],
  viteFinal: async (viteConfig) => {
    viteConfig.plugins = stripDevSttPlugin(viteConfig.plugins);
    if (viteConfig.server) {
      delete viteConfig.server.strictPort;
    }
    return viteConfig;
  },
};

export default config;
