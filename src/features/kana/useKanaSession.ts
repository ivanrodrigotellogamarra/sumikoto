import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../../core/audio';
import {
  DEFAULT_KANA_SETTINGS,
  loadKanaSelection,
  loadKanaSettings,
  recordKanaSession,
  saveKanaSelection,
  saveKanaSettings,
} from '../../core/storage';
import {
  buildQuizItems,
  isValidKanaPrefix,
  matchesKanaInput,
  shuffleArray,
  type KanaQuizItem,
} from '../../data/kanaData';
import type { AppOptions, KanaPracticeSettings, KanaScriptMode, Profile } from '../../types/app';
import {
  computeKanaSummaryStats,
  getGroupTriState,
  resolveFontSerif,
  type KanaView,
  type SessionSnapshot,
  type SummaryMode,
  type TrailEntry,
} from './kanaUtils';

export interface UseKanaSessionParams {
  activeProfile: Profile | null;
  options: AppOptions;
  onClose: () => void;
}

export function useKanaSession({ activeProfile, options, onClose }: UseKanaSessionParams) {
  const [view, setView] = useState<KanaView>('setup');
  const [script, setScript] = useState<KanaScriptMode>('hiragana');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [kanaSettings, setKanaSettings] = useState<KanaPracticeSettings>(DEFAULT_KANA_SETTINGS);
  const [loaded, setLoaded] = useState(false);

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
  const totalCardCount = script === 'both' ? selectedIds.length * 2 : selectedIds.length;

  const updateSelection = useCallback(
    (nextScript: KanaScriptMode, nextIds: string[]) => {
      setScript(nextScript);
      setSelectedIds(nextIds);
      saveKanaSelection({ script: nextScript, selectedIds: nextIds }, activeProfile?.id).catch(
        () => {},
      );
    },
    [activeProfile?.id],
  );

  const updateKanaSettings = useCallback(
    (patch: Partial<KanaPracticeSettings>) => {
      setKanaSettings((prev) => {
        const next = { ...prev, ...patch };
        saveKanaSettings(next, activeProfile?.id).catch(() => {});
        if (patch.fontStyle) {
          setActiveIsSerif(resolveFontSerif(next.fontStyle));
        }
        return next;
      });
    },
    [activeProfile?.id],
  );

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

  const currentItem =
    session && session.cursor < session.queue.length ? session.queue[session.cursor] : null;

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
      recordKanaSession(
        {
          script: session.script,
          accuracy: Math.round(
            (nextMastered.filter((k) => !nextWrong.includes(k)).length /
              Math.max(1, session.initialItems.length)) *
              100,
          ),
          answered: nextAnswered.length,
          total: session.initialItems.length,
          durationMs: totalElapsed,
          incorrectChars: session.initialItems
            .filter((it) => nextWrong.includes(it.itemKey))
            .map((it) => it.char),
        },
        activeProfile?.id,
      ).catch(() => {});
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

  const summaryStats = useMemo(
    () => computeKanaSummaryStats(session, summaryMode),
    [session, summaryMode],
  );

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

  return {
    view,
    setView,
    script,
    selectedIds,
    selectedSet,
    totalCardCount,
    kanaSettings,
    loaded,
    session,
    summaryMode,
    rawInput,
    isInputFocused,
    setIsInputFocused,
    clickPulse,
    wrongShake,
    petalBurstKey,
    activeIsSerif,
    showSettings,
    setShowSettings,
    showAllTimes,
    setShowAllTimes,
    lastDetectedKana,
    setLastDetectedKana,
    inputRef,
    currentItem,
    showMismatchIndicator,
    progressPct,
    summaryStats,
    isTabletMode,
    updateSelection,
    updateKanaSettings,
    toggleSingleId,
    toggleGroupIds,
    startSessionWithItems,
    handleStartQuiz,
    handleRestartQuiz,
    handleFinishEarly,
    handleKeepGoing,
    commitAnswer,
    handleInputChange,
    headerBackAction,
    handleToggleInputMode,
    triggerClickPulse,
  };
}
