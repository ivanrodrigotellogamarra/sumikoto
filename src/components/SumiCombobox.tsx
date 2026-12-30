import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { soundEngine } from '../core/audio';

export interface SumiComboboxProps {
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  title?: string;
  className?: string;
  inputClassName?: string;
  menuClassName?: string;
  disabled?: boolean;
  emptyText?: string;
}

interface ComboboxCoords {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  maxHeight: number;
  isUp: boolean;
}

export const SumiCombobox: React.FC<SumiComboboxProps> = ({
  value,
  options,
  onChange,
  placeholder = '',
  ariaLabel,
  title,
  className = '',
  inputClassName = '',
  menuClassName = '',
  disabled = false,
  emptyText = 'Sin sugerencias',
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [coords, setCoords] = useState<ComboboxCoords | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  const uniqueOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of options) {
      const clean = raw.trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }, [options]);

  const filteredOptions = useMemo(() => {
    const query = value.trim().toLowerCase();
    if (showAll || !query || uniqueOptions.some((o) => o.toLowerCase() === query)) {
      return uniqueOptions;
    }
    return uniqueOptions.filter((o) => o.toLowerCase().includes(query));
  }, [showAll, uniqueOptions, value]);

  const computePosition = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const host = (wrap.closest('.viewport-shell') as HTMLElement | null) ?? document.body;
    setPortalHost(host);
    const trigRect = wrap.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const margin = 8;
    const gap = 5;
    const maxViewportW = hostRect.width - margin * 2;
    const estCount = Math.max(1, filteredOptions.length);
    const estHeight = Math.min(240, estCount * 34 + 12);
    const spaceBelow = hostRect.bottom - trigRect.bottom - margin - gap;
    const spaceAbove = trigRect.top - hostRect.top - margin - gap;
    const isUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(100, Math.min(260, isUp ? spaceAbove : spaceBelow));
    const minWidth = Math.max(140, Math.min(trigRect.width, maxViewportW));
    const maxWidth = Math.max(minWidth, Math.min(Math.max(trigRect.width + 60, 260), maxViewportW));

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
  }, [filteredOptions.length]);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;
    const activeIdx = filteredOptions.findIndex(
      (o) => o.toLowerCase() === value.trim().toLowerCase(),
    );
    setHighlightedIdx(activeIdx >= 0 ? activeIdx : 0);

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const onResize = () => setOpen(false);

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [filteredOptions, open, value]);

  useEffect(() => {
    if (!open || highlightedIdx < 0) return;
    const menu = menuRef.current;
    if (!menu) return;
    const items = menu.querySelectorAll('.sumi-select-option');
    const el = items[highlightedIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx, open]);

  const handleSelect = (opt: string) => {
    soundEngine.playHover();
    onChange(opt);
    setOpen(false);
    setShowAll(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setShowAll(true);
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setHighlightedIdx((cur) => (cur + 1) % filteredOptions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setShowAll(true);
        setOpen(true);
        return;
      }
      if (filteredOptions.length > 0) {
        setHighlightedIdx((cur) => (cur <= 0 ? filteredOptions.length - 1 : cur - 1));
      }
      return;
    }
    if (e.key === 'Enter' && open && highlightedIdx >= 0 && filteredOptions[highlightedIdx]) {
      e.preventDefault();
      handleSelect(filteredOptions[highlightedIdx]);
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const handleToggleButton = () => {
    if (disabled) return;
    soundEngine.playHover();
    setShowAll(true);
    setOpen((prev) => !prev);
    inputRef.current?.focus();
  };

  return (
    <div ref={wrapRef} className={`sumi-combobox-wrap ${className}`.trim()}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        placeholder={placeholder}
        className={`sumi-combobox-input ${inputClassName}`.trim()}
        value={value}
        onFocus={() => {
          if (!disabled && uniqueOptions.length > 0) {
            setShowAll(true);
            setOpen(true);
          }
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setShowAll(false);
          if (!open && uniqueOptions.length > 0) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || uniqueOptions.length === 0}
        aria-label="Mostrar sugerencias"
        className={`sumi-combobox-toggle ${open ? 'is-open' : ''}`.trim()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleToggleButton}
      >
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
              aria-label={ariaLabel ? `Sugerencias de ${ariaLabel}` : 'Sugerencias'}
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
              {filteredOptions.length === 0 ? (
                <div className="sumi-combobox-empty">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.toLowerCase() === value.trim().toLowerCase();
                  const isHighlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={`${opt}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`sumi-select-option ${isSelected ? 'is-selected' : ''} ${
                        isHighlighted ? 'is-highlighted' : ''
                      }`.trim()}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt)}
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
                      <span className="sumi-select-option-label">{opt}</span>
                    </button>
                  );
                })
              )}
            </div>,
            portalHost,
          )
        : null}
    </div>
  );
};
