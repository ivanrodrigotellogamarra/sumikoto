import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../core/audio';
import type { TimeSrsSummary } from '../core/srs';
import { DEFAULT_SEAL, VISUAL_THEME_META } from '../core/storage';
import type { AppOptions, Profile, VisualTheme } from '../types/app';
import { HankoSeal } from './HankoSeal';
import { MENU_ITEMS, type MenuActionId } from './menuItems';
import { SumiSelect } from './SumiSelect';

export type { MenuActionId };

export interface MainMenuProps {
  profiles: Profile[];
  activeProfile: Profile | null;
  activeProfileId: string | null;
  options: AppOptions;
  timeSrsSummary: TimeSrsSummary;
  isKeyboardBlocked: boolean;
  onMenuAction: (actionId: MenuActionId) => void;
  onSelectProfile: (profileId: string) => void;
  onOpenProgress: () => void;
  onOpenProfiles: () => void;
  onVisualThemeChange: (theme: VisualTheme) => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  profiles,
  activeProfile,
  activeProfileId,
  options,
  timeSrsSummary,
  isKeyboardBlocked,
  onMenuAction,
  onSelectProfile,
  onOpenProgress,
  onOpenProfiles,
  onVisualThemeChange,
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [pressedMenuId, setPressedMenuId] = useState<MenuActionId | null>(null);
  const [menuProfileMenuOpen, setMenuProfileMenuOpen] = useState(false);

  const pressTimerRef = useRef<number | null>(null);
  const menuProfileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuProfileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuProfileRef.current && !menuProfileRef.current.contains(e.target as Node)) {
        setMenuProfileMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [menuProfileMenuOpen]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
    };
  }, []);

  const triggerMenuAction = useCallback(
    (actionId: MenuActionId) => {
      if (actionId !== 'exit') {
        if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
        setPressedMenuId(actionId);
        pressTimerRef.current = window.setTimeout(() => {
          pressTimerRef.current = null;
          setPressedMenuId(null);
        }, 260);
        soundEngine.playConfirm();
        setMenuProfileMenuOpen(false);
        setSelectedIndex(null);
      }
      onMenuAction(actionId);
    },
    [onMenuAction],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isKeyboardBlocked) return;
      const kb = options.keyBindings;
      if (e.key === kb.down || e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        soundEngine.playHover();
        setSelectedIndex((prev) => (prev === null ? 0 : (prev + 1) % MENU_ITEMS.length));
      } else if (e.key === kb.up || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        soundEngine.playHover();
        setSelectedIndex((prev) =>
          prev === null
            ? MENU_ITEMS.length - 1
            : (prev - 1 + MENU_ITEMS.length) % MENU_ITEMS.length,
        );
      } else if (e.key === kb.confirm || e.key === 'Enter' || e.key === ' ') {
        if (selectedIndex === null) return;
        e.preventDefault();
        triggerMenuAction(MENU_ITEMS[selectedIndex].id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isKeyboardBlocked, selectedIndex, triggerMenuAction, options.keyBindings]);

  return (
    <>
      <div className="stage-left-column">
        <header className="sumikoto-title-block">
          <div className="sumikoto-title-seal-row">
            <span className="sumikoto-logo-seal" lang="ja" aria-hidden="true">
              墨言
            </span>
            <div className="sumikoto-title-text">
              <h1 className="sumikoto-logo-word">SUMIKOTO</h1>
              <p className="sumikoto-logo-sub">Práctica de japonés · Escritura y lectura</p>
            </div>
          </div>
          <div className="sumikoto-brush-rule" aria-hidden="true" />
        </header>

        <nav
          className="menu-stack"
          aria-label="Menú principal"
          onMouseLeave={() => setSelectedIndex(null)}
        >
          {MENU_ITEMS.map((item, index) => {
            const isSelected = index === selectedIndex;
            return (
              <button
                key={item.id}
                type="button"
                style={{ ['--item-idx' as string]: index }}
                className={`sumie-menu-btn ${isSelected ? 'is-selected' : ''} ${
                  item.id === 'practice' ? 'is-primary' : ''
                } ${item.id === 'srs_review' ? 'has-srs-badge' : ''} ${
                  pressedMenuId === item.id ? 'is-pressed' : ''
                }`}
                onMouseEnter={() => {
                  if (selectedIndex !== index) {
                    soundEngine.playHover();
                    setSelectedIndex(index);
                  }
                }}
                onMouseLeave={() => {
                  setSelectedIndex((prev) => (prev === index ? null : prev));
                }}
                onClick={() => {
                  setSelectedIndex(index);
                  triggerMenuAction(item.id);
                }}
              >
                <span className="sumie-btn-kanji" lang="ja" aria-hidden="true">
                  {item.kanji}
                </span>
                <span className="sumie-btn-label">{item.label}</span>
                {item.id === 'srs_review' ? (
                  <span
                    className={`sumie-srs-badge ${
                      timeSrsSummary.dueCount > 0
                        ? 'is-due'
                        : timeSrsSummary.totalInTimeSrs > 0
                          ? 'is-waiting'
                          : 'is-empty'
                    }`}
                  >
                    {timeSrsSummary.countdownLabel}
                  </span>
                ) : null}
                <span className="sumie-btn-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Sello del perfil activo con desplegable rápido de cambio de perfil */}
      <div className="menu-profile-switcher" ref={menuProfileRef}>
        <button
          type="button"
          className={`profile-corner-btn ${menuProfileMenuOpen ? 'is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuProfileMenuOpen}
          onMouseEnter={() => soundEngine.playHover()}
          onClick={() => {
            soundEngine.playHover();
            setMenuProfileMenuOpen((v) => !v);
          }}
          title="Cambiar de perfil o ver progreso"
        >
          <HankoSeal seal={activeProfile?.seal ?? DEFAULT_SEAL} size={34} />
          <strong className="profile-corner-name">
            {activeProfile ? activeProfile.name : 'Perfil'}
          </strong>
          <svg
            className="profile-corner-chevron"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {menuProfileMenuOpen ? (
          <div className="menu-profile-dropdown" role="menu" aria-label="Cambiar perfil">
            {profiles.map((profile) => {
              const isCurrent = profile.id === activeProfileId;
              return (
                <button
                  key={profile.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isCurrent}
                  className={`menu-profile-option ${isCurrent ? 'is-active' : ''}`}
                  onMouseEnter={() => soundEngine.playHover()}
                  onClick={() => {
                    setMenuProfileMenuOpen(false);
                    if (!isCurrent) {
                      soundEngine.playConfirm();
                      onSelectProfile(profile.id);
                    } else {
                      soundEngine.playHover();
                    }
                  }}
                >
                  <HankoSeal seal={profile.seal} size={24} />
                  <span className="menu-profile-option-name">{profile.name}</span>
                  {isCurrent ? (
                    <span className="menu-profile-option-check" aria-hidden="true">
                      ✓
                    </span>
                  ) : null}
                </button>
              );
            })}
            <div className="menu-profile-actions-sep" />
            <button
              type="button"
              role="menuitem"
              className="menu-profile-footer-btn"
              onMouseEnter={() => soundEngine.playHover()}
              onClick={() => {
                setMenuProfileMenuOpen(false);
                soundEngine.playConfirm();
                setSelectedIndex(null);
                onOpenProgress();
              }}
            >
              Ver progreso
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-profile-footer-btn"
              onMouseEnter={() => soundEngine.playHover()}
              onClick={() => {
                setMenuProfileMenuOpen(false);
                soundEngine.playConfirm();
                setSelectedIndex(null);
                onOpenProfiles();
              }}
            >
              Gestionar perfiles
            </button>
          </div>
        ) : null}
      </div>

      <footer className="stage-footer is-right-only">
        <div className="footer-right">
          <SumiSelect
            className="footer-theme-select"
            menuClassName="footer-theme-menu"
            value={options.visualTheme}
            ariaLabel="Estilo visual"
            title="Cambiar estilo visual"
            options={VISUAL_THEME_META.map((t) => ({
              value: t.id,
              label: t.label,
            }))}
            onChange={(val) => {
              soundEngine.playHover();
              onVisualThemeChange(val as VisualTheme);
            }}
          />
        </div>
      </footer>
    </>
  );
};
