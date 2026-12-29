import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  DEFAULT_KANA_SETTINGS,
  loadKanaSelection,
  loadKanaSettings,
  saveKanaSelection,
  saveKanaSettings,
  recordKanaSession,
} from '../../core/storage';
import {
  ALL_KANA_CELLS,
  KANA_CATEGORIES,
  buildQuizItems,
  getCategoryIds,
  getRowIds,
  isValidKanaPrefix,
  matchesKanaInput,
  shuffleArray,
  type KanaQuizItem,
} from '../../data/kanaData';
import type {
  AppOptions,
  KanaAutoSubmitMode,
  KanaFontStyle,
  KanaPracticeSettings,
  KanaScriptMode,
  PracticeInputMode,
  Profile,
} from '../../types/app';
import { TabletPad } from '../TabletPad';
import { AudioSpeakButton } from '../AudioIcon';

interface KanaModalProps {
  activeProfile: Profile | null;
  options: AppOptions;
  onClose: () => void;
}

type KanaView = 'setup' | 'session' | 'summary';
type SummaryMode = 'completed' | 'unfinished';
type TriState = 'checked' | 'mixed' | 'unchecked';

interface TrailEntry {
  uid: number;
  item: KanaQuizItem;
  status: 'correct' | 'wrong';
  isSerif: boolean;
}

interface SessionSnapshot {
  initialItems: KanaQuizItem[];
  queue: KanaQuizItem[];
  cursor: number;
  trail: TrailEntry[];
  answeredKeys: string[];
  masteredKeys: string[];
  wrongKeys: string[];
  responseTimesMs: Record<string, number>;
  elapsedMs: number;
  script: KanaScriptMode;
  isRetrySubset: boolean;
}

interface TriCheckboxProps {
  state: TriState;
  label: string;
  onToggle: () => void;
}

const TriCheckbox: React.FC<TriCheckboxProps> = ({ state, label, onToggle }) => {
  const ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = state === 'mixed';
    }
  }, [state]);

return (
    <input
      ref={ref}
      type="checkbox"
      className="kana-tri-check"
      aria-label={label}
      checked={state === 'checked'}
      onChange={onToggle}
    />
  );
};

function getGroupTriState(ids: string[], selectedSet: Set<string>): TriState {
  if (ids.length === 0) return 'unchecked';
  let hits = 0;
  for (const id of ids) {
    if (selectedSet.has(id)) hits += 1;
  }
  if (hits === 0) return 'unchecked';
  if (hits === ids.length) return 'checked';
  return 'mixed';
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

function formatSec(ms: number): string {
  const sec = Math.max(0.1, ms / 1000);
  return `${sec.toFixed(1)}s`;
}

function formatScriptLabel(script: KanaScriptMode): string {
  if (script === 'hiragana') return 'Hiragana';
  if (script === 'katakana') return 'Katakana';
  return 'Ambos';
}

function resolveFontSerif(style: KanaFontStyle): boolean {
  if (style === 'serif') return true;
  if (style === 'random') return Math.random() >= 0.5;
  return false;
}

export const KanaModal: React.FC<KanaModalProps> = ({
  activeProfile,
  options,
  onClose,
}) => {
  const [view, setView] = useState<KanaView>('setup');
  const [script, setScript] = useState<KanaScriptMode>('hiragana');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [kanaSettings, setKanaSettings] = useState<KanaPracticeSettings>(DEFAULT_KANA_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  // Sesión activa
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [summaryMode, setSummaryMode] = useState<SummaryMode>('completed');
  const [rawInput, setRawInput] = useState('');
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [clickPulse, setClickPulse] = useState(false);
  const [wrongShake, setWrongShake] = useState(false);
  const [petalBurstKey, setPetalBurstKey] = useState(0);
  const [activeIsSerif, setActiveIsSerif] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAllTimes, setShowAllTimes] = useState(false);
  const [lastDetectedKana, setLastDetectedKana] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemShownAtRef = useRef<number>(performance.now());
  const sessionSegmentStartRef = useRef<number>(performance.now());
  const trailUidRef = useRef(0);
  const shakeTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      const [sel, sets] = await Promise.all([
        loadKanaSelection(activeProfile?.id),
        loadKanaSettings(activeProfile?.id),
      ]);
      setScript(sel.script);
      setSelectedIds(sel.selectedIds);
      setKanaSettings(sets);
      setActiveIsSerif(resolveFontSerif(sets.fontStyle));
      setLoaded(true);
    })();

  return () => {
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, [activeProfile?.id]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const totalCardCount =
    script === 'both' ? selectedIds.length * 2 : selectedIds.length;

  const updateSelection = useCallback(
    (nextScript: KanaScriptMode, nextIds: string[]) => {
      setScript(nextScript);
      setSelectedIds(nextIds);
      saveKanaSelection(
        { script: nextScript, selectedIds: nextIds },
        activeProfile?.id,
      ).catch(() => {});
    },
    [activeProfile?.id],
  );

  const updateKanaSettings = useCallback((patch: Partial<KanaPracticeSettings>) => {
    setKanaSettings((prev) => {
      const next = { ...prev, ...patch };
      saveKanaSettings(next, activeProfile?.id).catch(() => {});
      if (patch.fontStyle) {
        setActiveIsSerif(resolveFontSerif(next.fontStyle));
      }
      return next;
    });
  }, []);

  const toggleSingleId = (id: string) => {
    soundEngine.playHover();
    const next = selectedSet.has(id)
      ? selectedIds.filter((item) => item !== id)
      : [...selectedIds, id];
    updateSelection(script, next);
  };

  const toggleGroupIds = (groupIds: string[]) => {
    soundEngine.playHover();
    const state = getGroupTriState(groupIds, selectedSet);
    const nextSet = new Set(selectedIds);
    if (state === 'checked') {
      for (const id of groupIds) nextSet.delete(id);
    } else {
      for (const id of groupIds) nextSet.add(id);
    }
    updateSelection(script, Array.from(nextSet));
  };

  const startSessionWithItems = useCallback(
    (items: KanaQuizItem[], sessionScript: KanaScriptMode, isRetrySubset: boolean) => {
      if (items.length === 0) return;
      const shuffled = shuffleArray(items);
      const now = performance.now();
      sessionSegmentStartRef.current = now;
      itemShownAtRef.current = now;
      setSession({
        initialItems: items,
        queue: shuffled,
        cursor: 0,
        trail: [],
        answeredKeys: [],
        masteredKeys: [],
        wrongKeys: [],
        responseTimesMs: {},
        elapsedMs: 0,
        script: sessionScript,
        isRetrySubset,
      });
      setRawInput('');
      setWrongShake(false);
      setPetalBurstKey(0);
      setShowAllTimes(false);
      setShowSettings(false);
      setLastDetectedKana('');
      setActiveIsSerif(resolveFontSerif(kanaSettings.fontStyle));
      setView('session');
    },
    [kanaSettings.fontStyle],
  );

  const handleStartQuiz = () => {
    if (selectedIds.length === 0) return;
    soundEngine.playConfirm();
    const items = buildQuizItems(selectedIds, script);
    startSessionWithItems(items, script, false);
  };

  const handleRestartQuiz = () => {
    soundEngine.playConfirm();
    const items = buildQuizItems(selectedIds, script);
    startSessionWithItems(items, script, false);
  };

  const handleFinishEarly = () => {
    if (!session) return;
    const now = performance.now();
    const elapsedTotal = session.elapsedMs + Math.max(0, now - sessionSegmentStartRef.current);
    setSession((prev) => (prev ? { ...prev, elapsedMs: elapsedTotal } : prev));
    setSummaryMode('unfinished');
    setShowSettings(false);
    setShowAllTimes(false);
    soundEngine.playConfirm();
    setView('summary');
  };

  const handleKeepGoing = () => {
    if (!session) return;
    const now = performance.now();
    sessionSegmentStartRef.current = now;
    itemShownAtRef.current = now;
    soundEngine.playConfirm();
    setView('session');
  };

  useEffect(() => {
    if (view === 'session' && !showSettings) {
      inputRef.current?.focus();
    }
  }, [view, showSettings, session?.cursor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        soundEngine.playCancel();
        if (showSettings) {
          setShowSettings(false);
          return;
        }
        if (view === 'session' || view === 'summary') {
          setView('setup');
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
  }, [onClose, showSettings, view]);

  const currentItem = session && session.cursor < session.queue.length
    ? session.queue[session.cursor]
    : null;

  const triggerShake = () => {
    if (options.disableScreenShake) return;
    if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    setWrongShake(false);
    window.requestAnimationFrame(() => {
      setWrongShake(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setWrongShake(false);
        shakeTimerRef.current = null;
      }, 420);
    });
  };

  const triggerBurst = () => {
    if (!kanaSettings.confettiOnCorrect || options.disableFlashingEffects) return;
    if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
    setPetalBurstKey((k) => k + 1);
    burstTimerRef.current = window.setTimeout(() => {
      burstTimerRef.current = null;
    }, 620);
  };

  const triggerClickPulse = () => {
    if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    setClickPulse(false);
    window.requestAnimationFrame(() => {
      setClickPulse(true);
      pulseTimerRef.current = window.setTimeout(() => {
        setClickPulse(false);
        pulseTimerRef.current = null;
      }, 450);
    });
  };

  const commitAnswer = (submittedText: string, forceOutcome?: 'correct' | 'wrong') => {
    if (!session || !currentItem || showSettings) return;
    const trimmed = submittedText.trim();
    if (!trimmed && !forceOutcome) return;

    const isCorrect =
      forceOutcome === 'correct'
        ? true
        : forceOutcome === 'wrong'
          ? false
          : matchesKanaInput(trimmed, currentItem.def);

    const now = performance.now();
    const latencyMs = Math.max(100, Math.round(now - itemShownAtRef.current));

    const nextAnswered = session.answeredKeys.includes(currentItem.itemKey)
      ? session.answeredKeys
      : [...session.answeredKeys, currentItem.itemKey];

    const nextResponseTimes =
      session.responseTimesMs[currentItem.itemKey] !== undefined
        ? session.responseTimesMs
        : { ...session.responseTimesMs, [currentItem.itemKey]: latencyMs };

    let nextMastered = session.masteredKeys;
    let nextWrong = session.wrongKeys;
    let nextQueue = session.queue;

    if (isCorrect) {
      soundEngine.playKanaCorrect();
      if (kanaSettings.voicePronunciation) {
        soundEngine.speakKana(currentItem.char);
      }
      triggerBurst();
      if (!nextMastered.includes(currentItem.itemKey)) {
        nextMastered = [...nextMastered, currentItem.itemKey];
      }
    } else {
      soundEngine.playWrong(false);
      triggerShake();
      if (!nextWrong.includes(currentItem.itemKey)) {
        nextWrong = [...nextWrong, currentItem.itemKey];
      }
      if (kanaSettings.requeueWrong) {
        nextQueue = [...session.queue, currentItem];
      }
    }

    trailUidRef.current += 1;
    const nextTrail: TrailEntry[] = [
      ...session.trail,
      {
        uid: trailUidRef.current,
        item: currentItem,
        status: isCorrect ? 'correct' : 'wrong',
        isSerif: activeIsSerif,
      },
    ];

    const nextCursor = session.cursor + 1;
    const totalElapsed = session.elapsedMs + Math.max(0, now - sessionSegmentStartRef.current);

    if (nextCursor >= nextQueue.length) {
      const finalizedSession: SessionSnapshot = {
        ...session,
        queue: nextQueue,
        cursor: nextCursor,
        trail: nextTrail,
        answeredKeys: nextAnswered,
        masteredKeys: nextMastered,
        wrongKeys: nextWrong,
        responseTimesMs: nextResponseTimes,
        elapsedMs: totalElapsed,
      };
      setSession(finalizedSession);
      setRawInput('');
      setSummaryMode('completed');
      setShowAllTimes(false);
      soundEngine.playKanjiTransform();
      recordKanaSession({
        script: session.script,
        accuracy: Math.round((nextMastered.filter((k) => !nextWrong.includes(k)).length / Math.max(1, session.initialItems.length)) * 100),
        answered: nextAnswered.length,
        total: session.initialItems.length,
        durationMs: totalElapsed,
        incorrectChars: session.initialItems.filter((it) => nextWrong.includes(it.itemKey)).map((it) => it.char),
      }, activeProfile?.id).catch(() => {});
      setView('summary');
      return;
    }

    itemShownAtRef.current = now;
    sessionSegmentStartRef.current = now;
    setSession({
      ...session,
      queue: nextQueue,
      cursor: nextCursor,
      trail: nextTrail,
      answeredKeys: nextAnswered,
      masteredKeys: nextMastered,
      wrongKeys: nextWrong,
      responseTimesMs: nextResponseTimes,
      elapsedMs: totalElapsed,
    });
    setRawInput('');
    setActiveIsSerif(resolveFontSerif(kanaSettings.fontStyle));
  };

  const handleInputChange = (nextVal: string) => {
    if (!currentItem || view !== 'session' || showSettings) return;
    setRawInput(nextVal);

    if (kanaSettings.autoSubmit === 'correct') {
      if (matchesKanaInput(nextVal, currentItem.def)) {
        commitAnswer(nextVal, 'correct');
      }
    } else if (kanaSettings.autoSubmit === 'always') {
      if (matchesKanaInput(nextVal, currentItem.def)) {
        commitAnswer(nextVal, 'correct');
      } else if (nextVal.trim() !== '' && !isValidKanaPrefix(nextVal, currentItem.def)) {
        commitAnswer(nextVal, 'wrong');
      }
    }
  };

  const showMismatchIndicator =
    kanaSettings.showMismatchX &&
    currentItem !== null &&
    rawInput.trim() !== '' &&
    !isValidKanaPrefix(rawInput, currentItem.def);

  const progressPct = useMemo(() => {
    if (!session || session.initialItems.length === 0) return 0;
    const completedCount = kanaSettings.requeueWrong
      ? session.masteredKeys.length
      : session.answeredKeys.length;
    return Math.min(100, Math.round((completedCount / session.initialItems.length) * 100));
  }, [kanaSettings.requeueWrong, session]);

  // Datos derivados para Resumen
  const summaryStats = useMemo(() => {
    if (!session) {
      return {
        correctItems: [] as KanaQuizItem[],
        wrongItems: [] as KanaQuizItem[],
        unansweredItems: [] as KanaQuizItem[],
        timedItems: [] as { item: KanaQuizItem; ms: number }[],
        accuracy: 100,
      };
    }
    const answeredSet = new Set(session.answeredKeys);
    const wrongSet = new Set(session.wrongKeys);

    const correctItems = session.initialItems.filter(
      (it) => answeredSet.has(it.itemKey) && !wrongSet.has(it.itemKey),
    );
    const wrongItems = session.initialItems.filter((it) => wrongSet.has(it.itemKey));
    const unansweredItems = session.initialItems.filter((it) => !answeredSet.has(it.itemKey));
    const timedItems = session.initialItems
      .filter((it) => session.responseTimesMs[it.itemKey] !== undefined)
      .map((it) => ({ item: it, ms: session.responseTimesMs[it.itemKey] }))
      .sort((a, b) => b.ms - a.ms);

    const uniqueAnswered = answeredSet.size;
    const denom = summaryMode === 'completed' ? session.initialItems.length : Math.max(1, uniqueAnswered);
    const accuracy = denom > 0 ? Math.round((correctItems.length / denom) * 100) : 100;

    return { correctItems, wrongItems, unansweredItems, timedItems, accuracy };
  }, [session, summaryMode]);

  const headerBackAction = () => {
    soundEngine.playCancel();
    if (showSettings) {
      setShowSettings(false);
      return;
    }
    if (view === 'session' || view === 'summary') {
      setView('setup');
      return;
    }
    onClose();
  };

  const isTabletMode = kanaSettings.inputMode === 'tablet';

  const handleToggleInputMode = () => {
    soundEngine.playHover();
    setLastDetectedKana('');
    updateKanaSettings({
      inputMode: isTabletMode ? 'keyboard' : 'tablet',
    });
  };

  return (
    <div className="kana-screen" role="dialog" aria-modal="true" aria-label="Modo Kana">
      <img
        src={options.visualTheme === 'pixel' ? './assets/pixel/bg_kana_pixel.png' : './assets/sumie/bg_kana_sumie.png'}
        alt=""
        className="scroll-desk-backdrop"
        draggable={false}
      />
      <img
        src={options.visualTheme === 'pixel' ? './assets/pixel/bg_kana_pixel.png' : './assets/sumie/bg_kana_sumie.png'}
        alt="Tapete tradicional japonés para práctica de Kana"
        className="kotobako-bg"
        draggable={false}
      />

      <div className="kana-scroll-safe">
        {view === 'session' && kanaSettings.showProgressBar ? (
          <div
            className="kana-progress-track"
            role="progressbar"
            aria-label="Progreso de la sesión en porcentaje"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
          >
            <div className="kana-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        ) : null}

        {/* Cabecera en tinta directamente sobre el pergamino */}
        <header className="kotobako-ink-header kana-ink-header">
          <button
            type="button"
            className="kotobako-ink-btn is-back"
            onClick={headerBackAction}
          >
            {view === 'session' || view === 'summary' ? '← Selección' : '← Atrás'}
          </button>

          <div className="kotobako-ink-title-wrap">
            <h2 className="kotobako-ink-title">KANA</h2>
            <div className="kotobako-ink-meta">
              {view === 'setup' ? (
                <span>
                  {formatScriptLabel(script)} · {selectedIds.length} / {ALL_KANA_CELLS.length} sílabas
                  {script === 'both' ? ` (${totalCardCount} en Ambos)` : ''}
                </span>
              ) : view === 'session' && session ? (
                <span>
                  {formatScriptLabel(session.script)} ·{' '}
                  {kanaSettings.requeueWrong ? session.masteredKeys.length : session.answeredKeys.length}{' '}
                  / {session.initialItems.length} ({progressPct}%)
                </span>
              ) : view === 'summary' && session ? (
                <span>
                  {summaryMode === 'completed' ? 'Sesión completada' : 'Sesión en curso'} ·{' '}
                  {formatScriptLabel(session.script)}
                </span>
              ) : null}
            </div>
          </div>

          <div className="kotobako-ink-tags">
            <button
              type="button"
              className={`kotobako-ink-btn is-mini ${isTabletMode ? 'is-primary-ink' : ''}`}
              title={
                isTabletMode
                  ? 'Cambiar a teclado (Romaji)'
                  : 'Cambiar a tableta gráfica (dibujar Kana)'
              }
              onClick={handleToggleInputMode}
            >
              {isTabletMode ? '✎ Tableta' : '⌨ Teclado'}
            </button>
            <span
              className={`kotobako-ink-tag ${
                (session?.script ?? script) === 'katakana' ? 'is-katakana-tag' : 'is-category'
              }`}
            >
              {formatScriptLabel(session?.script ?? script)}
            </span>
            {activeProfile ? (
              <span className="kotobako-ink-tag is-user">{activeProfile.name}</span>
            ) : null}
          </div>
        </header>

        {/* Cuerpo principal según vista */}
        <div className="kana-scroll-body">
          {!loaded ? null : view === 'setup' ? (
            <div className="kana-setup-wrap">
              {/* Selector de silabario + atajos */}
              <div className="kana-setup-toolbar">
                <div className="kana-script-group" role="radiogroup" aria-label="Quiero practicar">
                  <span className="kana-toolbar-label">Quiero practicar:</span>
                  {(['hiragana', 'katakana', 'both'] as KanaScriptMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={script === mode}
                      className={`kana-script-pill is-${mode} ${script === mode ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playConfirm();
                        updateSelection(mode, selectedIds);
                      }}
                    >
                      {formatScriptLabel(mode)}
                    </button>
                  ))}
                </div>

                <div className="kana-quick-actions">
                  <button
                    type="button"
                    className="kana-mini-ink-btn"
                    onClick={() => {
                      soundEngine.playHover();
                      updateSelection(script, ALL_KANA_CELLS.map((c) => c.id));
                    }}
                  >
                    Todo
                  </button>
                  <button
                    type="button"
                    className="kana-mini-ink-btn"
                    onClick={() => {
                      soundEngine.playHover();
                      updateSelection(script, []);
                    }}
                  >
                    Ninguno
                  </button>
                </div>
              </div>

              {/* 4 categorías en cuadrícula de 3 columnas fiel a Type Kana */}
              <div className="kana-matrix-grid">
                {/* Columna 1: Gojūon */}
                <div className="kana-matrix-col">
                  {KANA_CATEGORIES.filter((c) => c.id === 'gojuon').map((cat) => {
                    const catIds = getCategoryIds(cat);
                    const catState = getGroupTriState(catIds, selectedSet);
                  return (
                      <section key={cat.id} className="kana-cat-block">
                        <label className="kana-cat-head">
                          <TriCheckbox
                            state={catState}
                            label={`Seleccionar todo ${cat.title}`}
                            onToggle={() => toggleGroupIds(catIds)}
                          />
                          <span className="kana-cat-title">{cat.title}</span>
                          <span className="kana-cat-sub">{cat.subtitle}</span>
                        </label>
                        <div className="kana-rows-list">
                          {cat.rows.map((row) => {
                            const rowIds = getRowIds(row);
                            const rowState = getGroupTriState(rowIds, selectedSet);
                          return (
                              <div key={row.rowId} className="kana-row-line">
                                <TriCheckbox
                                  state={rowState}
                                  label={`Seleccionar fila ${row.label}`}
                                  onToggle={() => toggleGroupIds(rowIds)}
                                />
                                <div
                                  className={`kana-row-cells is-cols-${cat.columns} ${
                                    row.isWide ? 'is-wide-row' : ''
                                  }`}
                                >
                                  {row.cells.map((cell, ci) => {
                                    if (!cell) {
                                    return (
                                        <span
                                          key={`blank-${row.rowId}-${ci}`}
                                          className="kana-tile-blank"
                                          aria-hidden="true"
                                        />
                                      );
                                    }
                                    const active = selectedSet.has(cell.id);
                                    const displayChar =
                                      script === 'katakana' ? cell.katakana : cell.hiragana;
                                  return (
                                      <button
                                        key={cell.id}
                                        type="button"
                                        aria-pressed={active}
                                        title={options.hideRomaji ? displayChar : `${displayChar} (${cell.accepted.join(' / ')})`}
                                        className={`kana-tile is-mode-${script} ${
                                          active ? 'is-selected' : 'is-unselected'
                                        } ${row.isWide ? 'is-wide' : ''}`}
                                        onClick={() => toggleSingleId(cell.id)}
                                      >
                                        <span className="kana-tile-char">{displayChar}</span>
                                        {script === 'both' ? (
                                          <span className="kana-tile-sub">{cell.katakana}</span>
                                        ) : null}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>

                {/* Columna 2: Dakuon */}
                <div className="kana-matrix-col">
                  {KANA_CATEGORIES.filter((c) => c.id === 'dakuon').map((cat) => {
                    const catIds = getCategoryIds(cat);
                    const catState = getGroupTriState(catIds, selectedSet);
                  return (
                      <section key={cat.id} className="kana-cat-block">
                        <label className="kana-cat-head">
                          <TriCheckbox
                            state={catState}
                            label={`Seleccionar todo ${cat.title}`}
                            onToggle={() => toggleGroupIds(catIds)}
                          />
                          <span className="kana-cat-title">{cat.title}</span>
                          <span className="kana-cat-sub">{cat.subtitle}</span>
                        </label>
                        <div className="kana-rows-list">
                          {cat.rows.map((row) => {
                            const rowIds = getRowIds(row);
                            const rowState = getGroupTriState(rowIds, selectedSet);
                          return (
                              <div key={row.rowId} className="kana-row-line">
                                <TriCheckbox
                                  state={rowState}
                                  label={`Seleccionar fila ${row.label}`}
                                  onToggle={() => toggleGroupIds(rowIds)}
                                />
                                <div className={`kana-row-cells is-cols-${cat.columns}`}>
                                  {row.cells.map((cell, ci) => {
                                    if (!cell) {
                                    return (
                                        <span
                                          key={`blank-${row.rowId}-${ci}`}
                                          className="kana-tile-blank"
                                          aria-hidden="true"
                                        />
                                      );
                                    }
                                    const active = selectedSet.has(cell.id);
                                    const displayChar =
                                      script === 'katakana' ? cell.katakana : cell.hiragana;
                                  return (
                                      <button
                                        key={cell.id}
                                        type="button"
                                        aria-pressed={active}
                                        title={options.hideRomaji ? displayChar : `${displayChar} (${cell.accepted.join(' / ')})`}
                                        className={`kana-tile is-mode-${script} ${
                                          active ? 'is-selected' : 'is-unselected'
                                        }`}
                                        onClick={() => toggleSingleId(cell.id)}
                                      >
                                        <span className="kana-tile-char">{displayChar}</span>
                                        {script === 'both' ? (
                                          <span className="kana-tile-sub">{cell.katakana}</span>
                                        ) : null}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>

                {/* Columna 3: Yōon y Dakuon Yōon */}
                <div className="kana-matrix-col is-digraphs-col">
                  {KANA_CATEGORIES.filter((c) => c.id === 'yoon' || c.id === 'dakuon_yoon').map(
                    (cat) => {
                      const catIds = getCategoryIds(cat);
                      const catState = getGroupTriState(catIds, selectedSet);
                    return (
                        <section key={cat.id} className="kana-cat-block">
                          <label className="kana-cat-head">
                            <TriCheckbox
                              state={catState}
                              label={`Seleccionar todo ${cat.title}`}
                              onToggle={() => toggleGroupIds(catIds)}
                            />
                            <span className="kana-cat-title">{cat.title}</span>
                            <span className="kana-cat-sub">{cat.subtitle}</span>
                          </label>
                          <div className="kana-rows-list">
                            {cat.rows.map((row) => {
                              const rowIds = getRowIds(row);
                              const rowState = getGroupTriState(rowIds, selectedSet);
                            return (
                                <div key={row.rowId} className="kana-row-line">
                                  <TriCheckbox
                                    state={rowState}
                                    label={`Seleccionar fila ${row.label}`}
                                    onToggle={() => toggleGroupIds(rowIds)}
                                  />
                                  <div className={`kana-row-cells is-cols-${cat.columns} is-digraphs`}>
                                    {row.cells.map((cell, ci) => {
                                      if (!cell) {
                                      return (
                                          <span
                                            key={`blank-${row.rowId}-${ci}`}
                                            className="kana-tile-blank"
                                            aria-hidden="true"
                                          />
                                        );
                                      }
                                      const active = selectedSet.has(cell.id);
                                      const displayChar =
                                        script === 'katakana' ? cell.katakana : cell.hiragana;
                                    return (
                                        <button
                                          key={cell.id}
                                          type="button"
                                          aria-pressed={active}
                                          title={options.hideRomaji ? displayChar : `${displayChar} (${cell.accepted.join(' / ')})`}
                                          className={`kana-tile is-digraph is-mode-${script} ${
                                            active ? 'is-selected' : 'is-unselected'
                                          }`}
                                          onClick={() => toggleSingleId(cell.id)}
                                        >
                                          <span className="kana-tile-char">{displayChar}</span>
                                          {script === 'both' ? (
                                            <span className="kana-tile-sub">{cell.katakana}</span>
                                          ) : null}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    },
                  )}
                </div>
              </div>

              <footer className="kana-setup-footer">
                <button
                  type="button"
                  className="kotobako-ink-btn is-primary-ink"
                  disabled={selectedIds.length === 0}
                  onClick={handleStartQuiz}
                >
                  Comenzar práctica →
                </button>
              </footer>
            </div>
          ) : view === 'session' && session && currentItem ? (
            <section className={`kana-session-board ${isTabletMode ? 'is-tablet-mode' : ''}`}>
              {isTabletMode ? (
                <>
                  <div className="kana-tablet-prompt">
                    <span
                      className={`kotobako-ink-tag ${
                        currentItem.script === 'katakana' ? 'is-katakana-tag' : 'is-category'
                      }`}
                    >
                      {currentItem.script === 'katakana' ? 'Katakana' : 'Hiragana'}
                    </span>
                    <strong className="kana-tablet-romaji">{options.hideRomaji ? '••' : currentItem.def.romaji}</strong>
                    <AudioSpeakButton
                      className="world-audio-btn"
                      title="Escuchar pronunciación"
                      onClick={() => soundEngine.speakKana(currentItem.char)}
                    />
                    
                  </div>

                  {lastDetectedKana ? (
                    <div className="kana-detected-banner" role="status">
                      {lastDetectedKana}
                    </div>
                  ) : null}

                  <div className="kana-tablet-pad-host">
                    <TabletPad
                      targetScript={currentItem.script}
                      expectedAnswers={[currentItem.char]}
                      hasAnswerText={false}
                      disabled={showSettings}
                      tabletUsePressure={options.tabletUsePressure}
                      tabletPressureSensitivity={options.tabletPressureSensitivity}
                      tabletStrokeWidth={options.tabletStrokeWidth}
                      tabletSmoothing={options.tabletSmoothing}
                      tabletBindings={options.tabletBindings}
                      onConfirmText={(recognized) => {
                        const clean = recognized.trim();
                        if (clean === currentItem.char) {
                          setLastDetectedKana('');
                          commitAnswer(clean, 'correct');
                        } else {
                          setLastDetectedKana(
                            `Detectado: ${clean || '—'} · Esperado: ${currentItem.char}${options.hideRomaji ? '' : ` (${currentItem.def.romaji})`}`,
                          );
                          commitAnswer(clean, 'wrong');
                        }
                      }}
                      onSubmitAnswer={() => {}}
                      onBackspaceChar={() => {}}
                      onClearAnswer={() => {}}
                      onSkip={() => {
                        setLastDetectedKana(
                          `Saltado · Era: ${currentItem.char}${options.hideRomaji ? '' : ` (${currentItem.def.romaji})`}`,
                        );
                        commitAnswer('', 'wrong');
                      }}
                      resetKey={`${currentItem.itemKey}-${session.cursor}`}
                      placeholder="Traza el carácter kana aquí"
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* Cinta horizontal estilo Type Kana */}
                  <div className="kana-tape-stage" aria-live="polite">
                    {petalBurstKey > 0 && kanaSettings.confettiOnCorrect && !options.disableFlashingEffects ? (
                      <div key={petalBurstKey} className="kana-petal-burst" aria-hidden="true">
                        {Array.from({ length: 10 }).map((_, idx) => (
                          <span key={idx} className={`kana-burst-petal is-p-${idx}`} />
                        ))}
                      </div>
                    ) : null}

                    <div className="kana-tape-track is-left" aria-hidden="true">
                      {session.trail.slice(-6).map((entry) => (
                        <div
                          key={entry.uid}
                          className={`kana-tape-item is-${entry.status} ${
                            entry.isSerif ? 'is-serif' : ''
                          }`}
                        >
                          {entry.status === 'wrong' ? (
                            <span className="kana-trail-romaji">{entry.item.def.romaji}</span>
                          ) : null}
                          <span className="kana-tape-char">{entry.item.char}</span>
                        </div>
                      ))}
                    </div>

                    <div
                      className={`kana-tape-active ${wrongShake ? 'is-wrong-shake' : ''} ${
                        activeIsSerif ? 'is-serif' : ''
                      }`}
                    >
                      <span className="kana-active-char">{currentItem.char}</span>
                      <div className="kana-active-status">
                        {showMismatchIndicator ? (
                          <span className="kana-mismatch-x" aria-label="Respuesta no coincide">
                            ×
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="kana-tape-track is-right" aria-hidden="true">
                      {session.queue.slice(session.cursor + 1, session.cursor + 8).map((upcoming, idx) => (
                        <div key={`${upcoming.itemKey}-${session.cursor + 1 + idx}`} className="kana-tape-item is-upcoming">
                          <span className="kana-tape-char">{upcoming.char}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Caja ornamental en tinta para romaji + botón auto-envío / enviar */}
                  <div
                    className={`kotobako-magic-box kana-input-box ${isInputFocused ? 'is-focused' : ''} ${
                      clickPulse ? 'is-click-pulse' : ''
                    } ${wrongShake ? 'is-wrong-shake' : ''}`}
                    onClick={() => {
                      triggerClickPulse();
                      inputRef.current?.focus();
                    }}
                  >
                    <svg
                      className="kotobako-input-frame-svg"
                      viewBox="0 0 340 46"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <rect
                        x="1.5"
                        y="1.5"
                        width="337"
                        height="43"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d="M 1.5 8.5 H 8.5 V 1.5 M 338.5 8.5 H 331.5 V 1.5 M 1.5 37.5 H 8.5 V 44.5 M 338.5 37.5 H 331.5 V 44.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.35"
                        vectorEffect="non-scaling-stroke"
                      />
                      <path
                        d="M 11 4.5 H 329 M 11 41.5 H 329 M 4.5 11 V 35 M 335.5 11 V 35"
                        fill="none"
                        stroke="currentColor"
                        strokeOpacity="0.45"
                        strokeWidth="1"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>

                    <div className="kotobako-live-kana kana-live-romaji">
                      {rawInput ? (
                        <>
                          <span>{rawInput}</span>
                          <span className="kotobako-caret" aria-hidden="true" />
                        </>
                      ) : (
                        <span className="kotobako-placeholder-wrap">
                          <span
                            className={`kotobako-caret is-idle-caret ${isInputFocused ? '' : 'is-dimmed'}`}
                            aria-hidden="true"
                          />
                          <span className="kotobako-placeholder">Escribe aquí...</span>
                        </span>
                      )}
                    </div>

                    <input
                      ref={inputRef}
                      type="text"
                      name="kana-romaji-answer"
                      value={rawInput}
                      onChange={(e) => handleInputChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          commitAnswer(rawInput);
                        }
                      }}
                      onFocus={() => setIsInputFocused(true)}
                      onBlur={() => setIsInputFocused(false)}
                      className="kotobako-hidden-input"
                      aria-label="Escribe la lectura en romaji"
                      autoComplete="new-password"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      autoFocus
                    />

                    {kanaSettings.autoSubmit === 'never' ? (
                      <button
                        type="button"
                        className="kana-inline-submit-btn"
                        title="Enviar respuesta (Enter)"
                        aria-label="Enviar respuesta"
                        onClick={(e) => {
                          e.stopPropagation();
                          commitAnswer(rawInput);
                          inputRef.current?.focus();
                        }}
                      >
                        &gt;
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="kana-inline-submit-btn is-auto-active"
                        title="Auto-envío activo. Haz clic para desactivar"
                        aria-label="Auto-envío activo. Desactivar"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEngine.playHover();
                          updateKanaSettings({ autoSubmit: 'never' });
                          inputRef.current?.focus();
                        }}
                      >
                        ⟳
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* Barra inferior de 4 acciones rápidas estilo Type Kana */}
              <div className="kana-session-actions" role="toolbar" aria-label="Controles de sesión">
                <button
                  type="button"
                  className="kana-icon-action"
                  title="Volver a selección"
                  aria-label="Volver a selección"
                  onClick={() => {
                    soundEngine.playCancel();
                    setView('setup');
                  }}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="kana-icon-action"
                  title="Ajustes del modo Kana"
                  aria-label="Ajustes del modo Kana"
                  onClick={() => {
                    soundEngine.playHover();
                    setShowSettings(true);
                  }}
                >
                  ⚙
                </button>
                <button
                  type="button"
                  className="kana-icon-action"
                  title="Reiniciar sesión"
                  aria-label="Reiniciar sesión"
                  onClick={handleRestartQuiz}
                >
                  ↻
                </button>
                <button
                  type="button"
                  className="kana-icon-action"
                  title="Finalizar y ver resumen"
                  aria-label="Finalizar y ver resumen"
                  onClick={handleFinishEarly}
                >
                  ✓
                </button>
              </div>
            </section>
          ) : view === 'summary' && session ? (
            <section className="kana-summary-wrap">
              <div className="kana-summary-head">
                <h3>
                  {summaryMode === 'completed' ? '¡Sesión completada!' : 'Práctica en pausa'}
                </h3>
                <p>
                  {summaryMode === 'completed'
                    ? `${summaryStats.accuracy}% de precisión · ${session.initialItems.length} respondidos · ${formatDuration(session.elapsedMs)}`
                    : `${session.answeredKeys.length} / ${session.initialItems.length} respondidos · ${formatDuration(session.elapsedMs)}`}
                </p>
              </div>

              {summaryMode === 'completed' ? (
                <div className="kana-summary-sections">
                  <div className="kana-summary-block">
                    <h4>
                      Respuestas correctas{' '}
                      <span className="kana-count-badge">{summaryStats.correctItems.length}</span>
                    </h4>
                    {summaryStats.correctItems.length > 0 ? (
                      <div className="kana-pill-grid">
                        {summaryStats.correctItems.map((it) => (
                          <button
                            key={it.itemKey}
                            type="button"
                            className={`kana-result-pill is-solid is-${it.script}`}
                            title={`${it.char} (${it.def.accepted.join(' / ')}) · Clic para escuchar`}
                            onClick={() => {
                              soundEngine.playHover();
                              soundEngine.speakKana(it.char);
                            }}
                          >
                            {it.char}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="kana-empty-note">Ningún acierto directo en esta ronda.</p>
                    )}
                  </div>

                  <div className="kana-summary-block">
                    <h4>
                      Respuestas incorrectas{' '}
                      <span className="kana-count-badge is-wrong">
                        {summaryStats.wrongItems.length}
                      </span>
                    </h4>
                    {summaryStats.wrongItems.length > 0 ? (
                      <div className="kana-pill-grid">
                        {summaryStats.wrongItems.map((it) => (
                          <button
                            key={it.itemKey}
                            type="button"
                            className="kana-result-pill is-outlined"
                            title={`${it.char} (${it.def.accepted.join(' / ')}) · Clic para escuchar`}
                            onClick={() => {
                              soundEngine.playHover();
                              soundEngine.speakKana(it.char);
                            }}
                          >
                            <span>{it.char}</span>
                            <small>{it.def.romaji}</small>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="kana-empty-note">¡Sin errores en esta sesión!</p>
                    )}
                  </div>

                  <div className="kana-summary-block">
                    <div className="kana-block-head-row">
                      <h4>Tiempo de respuesta</h4>
                      {summaryStats.timedItems.length > 10 ? (
                        <button
                          type="button"
                          className="kana-mini-ink-btn"
                          onClick={() => {
                            soundEngine.playHover();
                            setShowAllTimes((v) => !v);
                          }}
                        >
                          {showAllTimes
                            ? 'Mostrar menos'
                            : `Mostrar ${summaryStats.timedItems.length - 10} más`}
                        </button>
                      ) : null}
                    </div>
                    <div className="kana-time-grid">
                      {(showAllTimes
                        ? summaryStats.timedItems
                        : summaryStats.timedItems.slice(0, 10)
                      ).map(({ item, ms }) => (
                        <button
                          key={item.itemKey}
                          type="button"
                          className="kana-time-chip"
                          title={`${item.char} (${item.def.romaji})`}
                          onClick={() => {
                            soundEngine.playHover();
                            soundEngine.speakKana(item.char);
                          }}
                        >
                          <span className={`kana-result-pill is-solid is-${item.script}`}>
                            {item.char}
                          </span>
                          <span className="kana-time-val">{formatSec(ms)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="kana-summary-sections">
                  <div className="kana-summary-block">
                    <h4>
                      Sin responder{' '}
                      <span className="kana-count-badge">
                        {summaryStats.unansweredItems.length}
                      </span>
                    </h4>
                    <div className="kana-pill-grid">
                      {summaryStats.unansweredItems.map((it) => (
                        <button
                          key={it.itemKey}
                          type="button"
                          className="kana-result-pill is-outlined"
                          title={`${it.char} (${it.def.romaji})`}
                          onClick={() => {
                            soundEngine.playHover();
                            soundEngine.speakKana(it.char);
                          }}
                        >
                          <span>{it.char}</span>
                        </button>
                      ))}
                    </div>
                    <p className="kana-unfinished-ask">
                      Quedan {summaryStats.unansweredItems.length} kana por practicar. ¿Continuar?
                    </p>
                  </div>
                </div>
              )}

              <footer className="kana-summary-actions">
                {summaryMode === 'completed' ? (
                  <>
                    <button
                      type="button"
                      className="kotobako-ink-btn is-primary-ink"
                      onClick={handleStartQuiz}
                    >
                      ↻ Practicar de nuevo
                    </button>
                    {summaryStats.wrongItems.length > 0 ? (
                      <button
                        type="button"
                        className="kotobako-ink-btn"
                        onClick={() => {
                          soundEngine.playConfirm();
                          startSessionWithItems(summaryStats.wrongItems, session.script, true);
                        }}
                      >
                        Repasar errores ({summaryStats.wrongItems.length})
                      </button>
                    ) : null}
                  </>
                ) : (
                  <button
                    type="button"
                    className="kotobako-ink-btn is-primary-ink"
                    onClick={handleKeepGoing}
                  >
                    Seguir practicando →
                  </button>
                )}

                <button
                  type="button"
                  className="kotobako-ink-btn"
                  onClick={() => {
                    soundEngine.playHover();
                    setView('setup');
                  }}
                >
                  ← Cambiar kana
                </button>
              </footer>
            </section>
          ) : null}
        </div>
      </div>

      {/* Superposición de ajustes dentro de la práctica de KANA */}
      {showSettings ? (
        <div
          className="kana-settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Ajustes de práctica KANA"
          onClick={() => setShowSettings(false)}
        >
          <div className="kana-settings-card" onClick={(e) => e.stopPropagation()}>
            <header className="kana-settings-head">
              <h3>Ajustes de práctica</h3>
              <button
                type="button"
                className="kana-mini-ink-btn"
                onClick={() => {
                  soundEngine.playConfirm();
                  setShowSettings(false);
                }}
              >
                Listo
              </button>
            </header>

            <div className="kana-settings-body">
              <div className="kana-setting-group">
                <span className="kana-setting-title">Método de entrada</span>
                <div className="kana-seg-row">
                  {(
                    [
                      ['keyboard', 'Teclado (Romaji)'],
                      ['tablet', 'Tableta gráfica'],
                    ] as [PracticeInputMode, string][]
                  ).map(([val, text]) => (
                    <button
                      key={val}
                      type="button"
                      className={`kana-mini-ink-btn ${
                        kanaSettings.inputMode === val ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playHover();
                        setLastDetectedKana('');
                        updateKanaSettings({ inputMode: val });
                      }}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kana-setting-group">
                <span className="kana-setting-title">Auto-envío</span>
                <div className="kana-seg-row">
                  {(
                    [
                      ['never', 'Nunca'],
                      ['correct', 'Si es correcta'],
                      ['always', 'Siempre'],
                    ] as [KanaAutoSubmitMode, string][]
                  ).map(([val, text]) => (
                    <button
                      key={val}
                      type="button"
                      className={`kana-mini-ink-btn ${
                        kanaSettings.autoSubmit === val ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playHover();
                        updateKanaSettings({ autoSubmit: val });
                      }}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kana-setting-group">
                <span className="kana-setting-title">Opciones del cuestionario</span>
                {(
                  [
                    ['requeueWrong', 'Reencolar respuestas incorrectas'],
                    ['showMismatchX', 'Mostrar "×" si no coincide con la respuesta'],
                    ['showProgressBar', 'Mostrar barra de progreso superior'],
                    ['confettiOnCorrect', 'Destello de pétalos al acertar'],
                    ['voicePronunciation', 'Pronunciación japonesa al acertar'],
                  ] as [keyof KanaPracticeSettings, string][]
                ).map(([key, label]) => {
                  const checked = Boolean(kanaSettings[key]);
                return (
                    <label key={String(key)} className="kana-check-row">
                      <input
                        type="checkbox"
                        className="kana-tri-check"
                        checked={checked}
                        onChange={() => {
                          soundEngine.playConfirm();
                          updateKanaSettings({ [key]: !checked });
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>

              <div className="kana-setting-group">
                <span className="kana-setting-title">Estilo tipográfico</span>
                <div className="kana-seg-row">
                  {(
                    [
                      ['sans', 'Sans'],
                      ['serif', 'Mincho'],
                      ['random', 'Aleatorio'],
                    ] as [KanaFontStyle, string][]
                  ).map(([val, text]) => (
                    <button
                      key={val}
                      type="button"
                      className={`kana-mini-ink-btn ${
                        kanaSettings.fontStyle === val ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playHover();
                        updateKanaSettings({ fontStyle: val });
                      }}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kana-setting-footer-row">
                <button
                  type="button"
                  className="kotobako-ink-btn is-primary-ink"
                  onClick={() => {
                    soundEngine.playConfirm();
                    setShowSettings(false);
                  }}
                >
                  Listo
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
