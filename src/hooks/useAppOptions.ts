import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';
import { DEFAULT_OPTIONS, saveOptions } from '../core/storage';
import type { ActiveModal, AppOptions, DisplayMode, Profile } from '../types/app';
import { reconcileDisplayOptions } from './useWindowDisplay';

export function applyProfileStudyPrefs(
  baseOpts: AppOptions,
  profile: Profile | undefined,
): AppOptions {
  if (!profile?.studyPrefs) return baseOpts;
  return {
    ...baseOpts,
    ...profile.studyPrefs,
  };
}

export function computeShellAppearance(params: {
  options: AppOptions;
  isDesktop: boolean;
  showCustomWindowBar: boolean;
  isBorderlessFloating: boolean;
}): {
  shellClasses: string;
  menuBg: string;
  isPixel: boolean;
  hasWindowBar: boolean;
} {
  const { options, isDesktop, showCustomWindowBar, isBorderlessFloating } = params;
  const isPixel = options.visualTheme === 'pixel';
  const menuBg = isPixel
    ? './assets/pixel/bg_menu_pixel.png'
    : options.visualTheme === 'sumie_dark'
      ? './assets/sumie/bg_menu_dark.png'
      : options.visualTheme === 'indigo_night'
        ? './assets/sumie/bg_menu_indigo.png'
        : './assets/sumie/bg_menu_sumie.png';

  const useLetterboxStage =
    options.smallInterface !== 'none' &&
    (!isDesktop || options.smallInterfaceBehavior === 'keep_display');

  const aspectClass = useLetterboxStage
    ? `ui-aspect-${options.smallInterface.replace(':', '-')}`
    : '';

  const themeClass =
    options.visualTheme === 'pixel'
      ? 'theme-pixel'
      : options.visualTheme === 'sumie_dark'
        ? 'theme-sumie theme-dark theme-sumie-dark'
        : options.visualTheme === 'indigo_night'
          ? 'theme-sumie theme-dark theme-indigo-night'
          : options.visualTheme === 'sakura_warm'
            ? 'theme-sumie theme-sakura-warm'
            : 'theme-sumie';

  const hasWindowBar = Boolean(showCustomWindowBar && isDesktop);

  const shellClasses = [
    'viewport-shell',
    themeClass,
    hasWindowBar ? 'has-custom-window-bar' : '',
    `font-scale-${options.fontSize}`,
    `cursor-size-${options.cursorSize}`,
    options.lightEffects ? '' : 'no-light-effects',
    options.disableFlashingEffects ? 'no-flashing-effects' : '',
    options.disableTextAnimation ? 'no-text-animation' : '',
    aspectClass,
    isBorderlessFloating ? 'is-borderless-floating' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { shellClasses, menuBg, isPixel, hasWindowBar };
}

export interface UpdateOptionsDeps {
  activeProfileId: string | null;
  activeModal: ActiveModal;
  onPersistProfileStudyPrefs: (profileId: string, next: AppOptions) => Promise<void>;
  applyDisplay: (next: AppOptions, reopenAnchor?: string) => Promise<void>;
  setPreventSleep: (enabled: boolean) => Promise<void>;
}

export function useAppOptions() {
  const [options, setOptions] = useState<AppOptions>(DEFAULT_OPTIONS);
  const optionsRef = useRef<AppOptions>(options);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  // Reanuda BGM en el primer gesto del usuario y detiene al desmontar
  useEffect(() => {
    const resumeBgmOnGesture = () => {
      soundEngine.startBgm();
    };
    window.addEventListener('pointerdown', resumeBgmOnGesture, { once: true });
    window.addEventListener('keydown', resumeBgmOnGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', resumeBgmOnGesture);
      window.removeEventListener('keydown', resumeBgmOnGesture);
      soundEngine.stopBgm();
    };
  }, []);

  // Sensibilidad personalizada de rueda del ratón en contenedores desplazables
  useEffect(() => {
    if (options.scrollSensitivity === 5) return;
    const scale = options.scrollSensitivity / 5;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) < 0.01) return;
      let el = e.target instanceof Element ? e.target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        const style = window.getComputedStyle(el);
        const canScroll =
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 1;
        if (canScroll) {
          el.scrollTop += e.deltaY * scale;
          e.preventDefault();
          return;
        }
        el = el.parentElement;
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [options.scrollSensitivity]);

  const hydrateOptions = useCallback(
    (loaded: AppOptions, initialProfile: Profile | undefined): AppOptions => {
      const hydrated = applyProfileStudyPrefs(loaded, initialProfile);
      optionsRef.current = hydrated;
      setOptions(hydrated);
      soundEngine.setOptions(hydrated);
      soundEngine.startBgm();
      return hydrated;
    },
    [],
  );

  const syncProfileStudyPrefs = useCallback((profile: Profile | undefined) => {
    const merged = applyProfileStudyPrefs(optionsRef.current, profile);
    optionsRef.current = merged;
    setOptions(merged);
    soundEngine.setOptions(merged);
  }, []);

  const setDisplayModeAndSave = useCallback((displayMode: DisplayMode) => {
    setOptions((prev) => {
      const next = { ...prev, displayMode };
      optionsRef.current = next;
      saveOptions(next).catch(() => {});
      return next;
    });
  }, []);

  const updateOptions = useCallback(async (rawNext: AppOptions, deps: UpdateOptionsDeps) => {
    const prev = optionsRef.current;
    const next = reconcileDisplayOptions(rawNext, prev);

    const displayModeChanged = rawNext.displayMode !== prev.displayMode;
    const behaviorChanged = rawNext.smallInterfaceBehavior !== prev.smallInterfaceBehavior;
    const smallChanged = rawNext.smallInterface !== prev.smallInterface;
    const resolutionChanged = rawNext.resolution !== prev.resolution;
    const sleepChanged = rawNext.preventSleep !== prev.preventSleep;

    optionsRef.current = next;
    setOptions(next);
    soundEngine.setOptions(next);
    await saveOptions(next);

    // Guardar preferencias de estudio también en el perfil activo
    if (deps.activeProfileId) {
      await deps.onPersistProfileStudyPrefs(deps.activeProfileId, next);
    }

    if (displayModeChanged || behaviorChanged || smallChanged || resolutionChanged) {
      await deps.applyDisplay(next, deps.activeModal === 'options' ? 'options:screen' : undefined);
    }

    if (sleepChanged) {
      await deps.setPreventSleep(next.preventSleep);
    }
  }, []);

  return {
    options,
    hydrateOptions,
    syncProfileStudyPrefs,
    setDisplayModeAndSave,
    updateOptions,
  };
}
