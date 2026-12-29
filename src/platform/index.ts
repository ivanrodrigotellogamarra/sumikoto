import { createElectronPlatformAdapter } from './electronAdapter';
import type { PlatformServices } from './ports';
import { createWebDevPlatformAdapter } from './webDevAdapter';

export * from './ports';
export * from './electronAdapter';
export * from './webDevAdapter';

export function createPlatformServices(): PlatformServices {
  if (typeof window !== 'undefined' && window.sumikotoAPI?.isDesktop) {
    return createElectronPlatformAdapter(window.sumikotoAPI);
  }
  return createWebDevPlatformAdapter();
}

let cachedPlatform: PlatformServices | null = null;

export function getPlatform(): PlatformServices {
  if (!cachedPlatform) {
    cachedPlatform = createPlatformServices();
  }
  return cachedPlatform;
}

export function setPlatform(custom: PlatformServices): void {
  cachedPlatform = custom;
}

export function resetPlatform(): void {
  cachedPlatform = null;
}
