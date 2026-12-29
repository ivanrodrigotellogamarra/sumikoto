import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { sumikotoDevPlugin } from './vite/devMiddlewarePlugin';

const devProxies = {
  '/api/handwriting': {
    target: 'https://inputtools.google.com',
    changeOrigin: true,
    rewrite: () => '/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8',
  },
};

export default defineConfig({
  plugins: [react(), sumikotoDevPlugin()],
  base: './',
  server: {
    port: 5173,
    strictPort: true,
    proxy: devProxies,
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: devProxies,
  },
});
