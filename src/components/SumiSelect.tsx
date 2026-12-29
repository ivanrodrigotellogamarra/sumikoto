import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { soundEngine } from '../core/audio';

export interface SumiSelectOption {
  value: string;
  label: string;
  badge?: string;
  disabled?: boolean;
}

export interface SumiSelectProps {
  value: string;
  options: SumiSelectOption[];
  onChange: (value: string) => void;
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  placeholder?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  isUp: boolean;
}

export const SumiSelect: React.FC<SumiSelectProps> = ({
  value,
  options,
  onChange,
  className = '',
  menuClassName = '',
  ariaLabel,
  title,
  disabled = false,
  placeholder = 'Seleccionar…',
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const findNextEnabled = useCallback(
    (start: number, step: 1 | -1): number => {
      if (options.length === 0) return -1;
      for (let i = 0; i < options.length; i += 1) {
        const idx = (start + i * step + options.length) % options.length;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const computePosition = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig) return;
    const host = (trig.closest('.viewport-shell') as HTMLElement | null) ?? document.body;
    setPortalHost(host);
    const trigRect = trig.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const maxViewportW = hostRect.width - margin * 2;
    const estHeight = Math.min(280, options.length * 35 + 12);
    const spaceBelow = hostRect.bottom - trigRect.bottom - margin - gap;
    const spaceAbove = trigRect.top - hostRect.top - margin - gap;
    const isUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(290, isUp ? spaceAbove : spaceBelow));
    const minWidth = Math.max(150, Math.min(trigRect.width, maxViewportW));
    const maxWidth = Math.max(minWidth, Math.min(Math.max(trigRect.width + 80, 260), maxViewportW));

    let left = trigRect.left - hostRect.left;
    if (left + minWidth > hostRect.width - margin) {
      left = hostRect.width - margin - minWidth;
    }
    left = Math.max(margin, left);

    setCoords({
      top: isUp ? undefined : trigRect.bottom - hostRect.top + gap,
      bottom: isUp ? hostRect.bottom - trigRect.top + gap : undefined,
      left,
      minWidth,
      maxWidth,
      maxHeight,
      isUp,
    });
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;
    const initIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : findNextEnabled(0, 1);
    setHighlightedIdx(initIdx);

    const frame = window.requestAnimationFrame(() => {
      const menu = menuRef.current;
      if (!menu) return;
      const act = menu.querySelector('.sumi-select-option.is-selected') as HTMLElement | null;
      act?.scrollIntoView({ block: 'nearest' });
    });

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIdx((cur) => findNextEnabled(cur < 0 ? 0 : cur + 1, 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIdx((cur) =>
          findNextEnabled(cur < 0 ? options.length - 1 : cur - 1, -1),
        );
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIdx(findNextEnabled(0, 1));
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIdx(findNextEnabled(options.length - 1, -1));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIdx((cur) => {
          const opt = options[cur];
          if (opt && !opt.disabled) {
            soundEngine.playHover();
            onChange(opt.value);
            setOpen(false);
            triggerRef.current?.focus();
          }
          return cur;
        });
      }
    };

    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const onResize = () => setOpen(false);

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [findNextEnabled, onChange, open, options, selectedIndex]);

  useEffect(() => {
    if (!open || highlightedIdx < 0) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = menu.querySelectorAll('.sumi-select-option');
    const el = items[highlightedIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx, open]);

  const handleToggle = () => {
    if (disabled) return;
    soundEngine.playHover();
    setOpen((prev) => !prev);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(true);
    }
  };

  const handleSelectOption = (opt: SumiSelectOption) => {
    if (opt.disabled) return;
    soundEngine.playHover();
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        className={`sumi-select-trigger ${className} ${open ? 'is-open' : ''}`.trim()}
        onClick={handleToggle}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="sumi-select-value-wrap">
          <span className="sumi-select-value">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge ? (
            <span className="sumi-select-value-badge">{selectedOption.badge}</span>
          ) : null}
        </span>
        <svg
          className="sumi-select-chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && coords && portalHost
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel}
              className={`sumi-select-menu ${coords.isUp ? 'is-up' : 'is-down'} ${menuClassName}`.trim()}
              style={{
                top: coords.top,
                bottom: coords.bottom,
                left: coords.left,
                minWidth: coords.minWidth,
                maxWidth: coords.maxWidth,
                maxHeight: coords.maxHeight,
              }}
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    className={`sumi-select-option ${isSelected ? 'is-selected' : ''} ${
                      isHighlighted ? 'is-highlighted' : ''
                    }`.trim()}
                    onMouseEnter={() => {
                      if (!opt.disabled) setHighlightedIdx(idx);
                    }}
                    onClick={() => handleSelectOption(opt)}
                  >
                    <span className="sumi-select-check" aria-hidden="true">
                      {isSelected ? (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      ) : null}
                    </span>
                    <span className="sumi-select-option-label">{opt.label}</span>
                    {opt.badge ? (
                      <span className="sumi-select-badge">{opt.badge}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>,
            portalHost,
          )
        : null}
    </>
  );
};
