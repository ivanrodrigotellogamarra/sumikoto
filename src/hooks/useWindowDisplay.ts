import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../platform';
import type { AppOptions, DisplayMode } from '../types/app';

export function parseResolution(res: string): { width: number; height: number } {
  const m = res.match(/^(\d+)x(\d+)$/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 1280, height: 720 };
}

export function reconcileDisplayOptions(rawNext: AppOptions, prev: AppOptions): AppOptions {
  const next: AppOptions = { ...rawNext };

  const displayModeChanged = rawNext.displayMode !== prev.displayMode;
  const behaviorChanged = rawNext.smallInterfaceBehavior !== prev.smallInterfaceBehavior;
  const smallChanged = rawNext.smallInterface !== prev.smallInterface;

  if (displayModeChanged && next.smallInterface !== 'none') {
    if (
      (next.displayMode === 'fullscreen' && next.smallInterfaceBehavior !== 'keep_display') ||
      (next.displayMode === 'borderless' && next.smallInterfaceBehavior === 'switch_windowed') ||
      (next.displayMode === 'windowed' && next.smallInterfaceBehavior === 'borderless_fit')
    ) {
      next.smallInterfaceBehavior = 'keep_display';
    }
  } else if (behaviorChanged || (smallChanged && next.smallInterface !== 'none')) {
    if (next.smallInterfaceBehavior === 'switch_windowed') {
      next.displayMode = 'windowed';
    } else if (next.smallInterfaceBehavior === 'borderless_fit') {
      next.displayMode = 'borderless';
    }
  }

  return next;
}

export function useWindowDisplay(params: { onDisplayModeToggle: (mode: DisplayMode) => void }) {
  const { onDisplayModeToggle } = params;
  const onDisplayModeToggleRef = useRef(onDisplayModeToggle);
  useEffect(() => {
    onDisplayModeToggleRef.current = onDisplayModeToggle;
  }, [onDisplayModeToggle]);

  const [isBorderlessFloating, setIsBorderlessFloating] = useState(false);
  const [showCustomWindowBar, setShowCustomWindowBar] = useState(false);

  const isDesktop = getPlatform().window.isDesktop;

  const hydrateDisplayState = useCallback(async () => {
    const win = getPlatform().window;
    if (!win.isDesktop) return;
    const winState = await win.getDisplay();
    setIsBorderlessFloating(Boolean(winState?.isBorderlessFloating));
    setShowCustomWindowBar(Boolean(winState?.showCustomWindowBar));
  }, []);

  const applyDisplay = useCallback(async (next: AppOptions, reopenAnchor?: string) => {
    const win = getPlatform().window;
    if (win.isDesktop) {
      const { width, height } = parseResolution(next.resolution);
      const winState = await win.applyDisplay({
        displayMode: next.displayMode,
        width,
        height,
        smallInterface: next.smallInterface,
        smallInterfaceBehavior: next.smallInterfaceBehavior,
        reopenAnchor,
      });
      setIsBorderlessFloating(Boolean(winState?.isBorderlessFloating));
      setShowCustomWindowBar(Boolean(winState?.showCustomWindowBar));
    } else if (document.fullscreenEnabled) {
      if (next.displayMode === 'fullscreen' && !document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else if (next.displayMode !== 'fullscreen' && document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const win = getPlatform().window;
    if (!win.isDesktop) return;
    const st = await win.toggleFullscreen();
    setIsBorderlessFloating(Boolean(st.isBorderlessFloating));
    setShowCustomWindowBar(Boolean(st.showCustomWindowBar));
    onDisplayModeToggleRef.current(st.displayMode);
  }, []);

  const minimizeWindow = useCallback(() => {
    void getPlatform().window.minimize();
  }, []);

  const quitApp = useCallback(() => {
    const win = getPlatform().window;
    if (win.isDesktop) {
      void win.quit();
    } else {
      window.close();
    }
  }, []);

  const setPreventSleep = useCallback(async (enabled: boolean) => {
    const win = getPlatform().window;
    if (win.isDesktop) {
      await win.setPreventSleep(enabled);
    }
  }, []);

  // F11 (y Ctrl+Cmd+F en macOS) toggles fullscreen cleanly inside Electron desktop
  useEffect(() => {
    const onFullscreenKey = (e: KeyboardEvent) => {
      const isMacFsShortcut = e.metaKey && e.ctrlKey && e.key.toLowerCase() === 'f';
      if ((e.key !== 'F11' && !isMacFsShortcut) || !getPlatform().window.isDesktop) return;
      e.preventDefault();
      toggleFullscreen().catch(() => {});
    };
    window.addEventListener('keydown', onFullscreenKey);
    return () => window.removeEventListener('keydown', onFullscreenKey);
  }, [toggleFullscreen]);

  return {
    isDesktop,
    isBorderlessFloating,
    showCustomWindowBar,
    hydrateDisplayState,
    applyDisplay,
    toggleFullscreen,
    minimizeWindow,
    quitApp,
    setPreventSleep,
  };
}
