import { afterEach, describe, expect, it } from 'vitest';
import {
  createProfile as facadeCreateProfile,
  loadOptions as facadeLoadOptions,
  saveOptions as facadeSaveOptions,
} from '../core/storage';
import { createWebDevPlatformAdapter, resetPlatform, setPlatform } from '../platform';
import type { StoragePort } from '../platform/ports';
import type { CustomDeck } from '../types/deck';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_OPTIONS,
  createAiDataRepository,
  createBackupService,
  createDeckRepository,
  createOptionsRepository,
  createProfileRepository,
  createStudyModesRepository,
  extractStudyPrefs,
  normalizeVisualTheme,
} from './index';

function makeInMemoryStoragePort(): { port: StoragePort; data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const port: StoragePort = {
    read: async <T>(key: string) => (data.has(key) ? (data.get(key) as T) : null),
    write: async (key: string, value: unknown) => {
      data.set(key, structuredClone(value));
      return true;
    },
    readSync: <T>(key: string) => (data.has(key) ? (data.get(key) as T) : null),
    writeSync: (key: string, value: unknown) => {
      data.set(key, structuredClone(value));
      return true;
    },
  };
  return { port, data };
}

function makeBrowserMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k);
    },
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

afterEach(() => {
  resetPlatform();
});

describe('OptionsRepository', () => {
  it('returns defaults, clamps numeric fields, merges partial tabletBindings, and normalizes enums', async () => {
    const { port, data } = makeInMemoryStoragePort();
    const repo = createOptionsRepository(() => port);

    expect(await repo.load()).toEqual(DEFAULT_OPTIONS);
    expect(normalizeVisualTheme('indigo_night')).toBe('indigo_night');
    expect(normalizeVisualTheme('unknown')).toBe('sumie');

    data.set('options', {
      visualTheme: 'invalid',
      practiceMode: 'bad',
      orderMode: 'bad',
      maxAttempts: 99,
      displayMode: 'bad',
      smallInterfaceBehavior: 'bad',
      tabletPressureSensitivity: 50,
      tabletStrokeWidth: -3,
      tabletSmoothing: 99,
      tabletBindings: {
        confirmOk: ['Key:X', null],
      },
    });

    const loaded = await repo.load();
    expect(loaded.visualTheme).toBe('sumie');
    expect(loaded.practiceMode).toBe('word');
    expect(loaded.orderMode).toBe(DEFAULT_OPTIONS.orderMode);
    expect(loaded.maxAttempts).toBe(DEFAULT_OPTIONS.maxAttempts);
    expect(loaded.displayMode).toBe(DEFAULT_OPTIONS.displayMode);
    expect(loaded.tabletPressureSensitivity).toBe(10);
    expect(loaded.tabletStrokeWidth).toBe(1);
    expect(loaded.tabletSmoothing).toBe(10);
    expect(loaded.tabletBindings.confirmOk).toEqual(['Key:X', 'Key:Space']);
    expect(loaded.tabletBindings.undoStroke).toEqual(DEFAULT_OPTIONS.tabletBindings.undoStroke);

    const prefs = extractStudyPrefs(loaded);
    expect(prefs.practiceMode).toBe('word');
    expect(prefs.dailyReviewWords).toBe(DEFAULT_OPTIONS.dailyReviewWords);
  });
});

describe('ProfileRepository', () => {
  it('handles full lifecycle, SRS outcomes, discovery, reset, and active reassignment on delete', async () => {
    const { port } = makeInMemoryStoragePort();
    const repo = createProfileRepository(() => port);

    const first = await repo.create({ name: '  Akira  ', seal: { glyph: '風', color: '#111' } });
    expect(first.created.name).toBe('Akira');
    expect(first.activeProfileId).toBe(first.created.id);

    const second = await repo.create({ name: 'Sora' });
    expect(second.activeProfileId).toBe(second.created.id);

    await repo.update(first.created.id, { name: 'Akira 2', activeDeckId: 'custom_1' });
    let state = await repo.select(first.created.id);
    expect(state.activeProfileId).toBe(first.created.id);
    expect(state.profiles.find((p) => p.id === first.created.id)?.name).toBe('Akira 2');

    state = await repo.recordCardOutcome(first.created.id, 'w1', true, {
      practiceMode: 'word',
      poolSize: 20,
    });
    const updated = state.profiles.find((p) => p.id === first.created.id)!;
    expect(updated.studyStep).toBe(1);
    expect(updated.learnedWords).toContain('w1');
    expect(updated.srsMap.w1).toBeDefined();

    state = await repo.discoverCards(first.created.id, ['w2']);
    expect(state.profiles.find((p) => p.id === first.created.id)?.srsMap.w2.discoveredInGame).toBe(
      true,
    );

    state = await repo.resetProgress(first.created.id);
    expect(state.profiles.find((p) => p.id === first.created.id)?.studyStep).toBe(0);
    expect(state.profiles.find((p) => p.id === first.created.id)?.learnedWords).toEqual([]);

    state = await repo.remove(first.created.id);
    expect(state.activeProfileId).toBe(second.created.id);
    expect(state.profiles).toHaveLength(1);
  });
});

describe('DeckRepository', () => {
  it('sanitizes selection keys and manages custom decks CRUD', async () => {
    const { port, data } = makeInMemoryStoragePort();
    const repo = createDeckRepository(() => port);

    await repo.saveSelection(['w1', 'w2'], 'p1', 'deck:weird/id');
    expect(data.has('selection_p1_deck_weird_id')).toBe(true);
    expect(await repo.loadSelection('p1', 'deck:weird/id')).toEqual(['w1', 'w2']);

    const deck: CustomDeck = {
      id: 'd1',
      name: 'Uno',
      sourceFormat: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      cards: [],
    };
    await repo.saveCustomDeck('p1', deck);
    await repo.saveCustomDeck('p1', { ...deck, name: 'Uno editado' });
    const loaded = await repo.loadCustomDecks('p1');
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Uno editado');

    const afterDelete = await repo.deleteCustomDeck('p1', 'd1');
    expect(afterDelete).toEqual([]);
  });
});

describe('StudyModesRepository', () => {
  it('tracks kana history cap, kanji progress counts, and grammar studied toggles', async () => {
    const { port } = makeInMemoryStoragePort();
    const repo = createStudyModesRepository(() => port);

    for (let i = 0; i < 55; i += 1) {
      await repo.recordKanaSession(
        {
          script: 'hiragana',
          accuracy: 80,
          answered: 10,
          total: 10,
          durationMs: 1000,
          incorrectChars: i === 0 ? ['あ', 'い'] : ['あ'],
        },
        'p1',
      );
    }
    const kh = await repo.loadKanaHistory('p1');
    expect(kh.sessions).toHaveLength(50);
    expect(kh.errorCounts['あ']).toBe(55);
    expect(kh.errorCounts['い']).toBe(1);
    expect((await repo.clearKanaHistory('p1')).sessions).toEqual([]);

    await repo.recordKanjiWordSuccess('w1', ['水', '川'], 'p1', 'single');
    await repo.recordKanjiWordSuccess('w1', ['水'], 'p1', 'word');
    const kp = await repo.recordKanjiSessionCompleted('p1', 'word', 4);
    expect(kp.masteredWordIds).toEqual(['w1']);
    expect(kp.drawnKanjiCounts).toEqual({ 水: 2, 川: 1 });
    expect(kp.sessionsCompleted).toBe(1);
    expect(kp.byMode?.single).toEqual({
      wordsCompleted: 1,
      kanjisDrawn: 2,
      sessionsCompleted: 0,
      bestStreak: 0,
    });
    expect(kp.byMode?.word).toEqual({
      wordsCompleted: 1,
      kanjisDrawn: 1,
      sessionsCompleted: 1,
      bestStreak: 4,
    });

    expect((await repo.toggleGrammarStudied('g1', 'p1')).studiedIds).toEqual(['g1']);
    expect((await repo.toggleGrammarStudied('g1', 'p1')).studiedIds).toEqual([]);
  });
});

describe('AiDataRepository', () => {
  it('normalizes AI config, caps AI sessions at 25, and filters/caps subtitle history', async () => {
    const { port, data } = makeInMemoryStoragePort();
    const repo = createAiDataRepository(() => port);

    expect(await repo.loadAiConfig()).toEqual(DEFAULT_AI_CONFIG);
    data.set('ai_config', {
      languageMode: 'bad',
      sttQuality: 'bad',
      thinkingLevel: 'bad',
      speechRate: 9.0,
      targetResponseWords: -5,
    });
    const cfg = await repo.loadAiConfig();
    expect(cfg.languageMode).toBe('mixed');
    expect(cfg.sttQuality).toBe('auto');
    expect(cfg.thinkingLevel).toBe('low');
    expect(cfg.speechRate).toBe(1.5);
    expect(cfg.targetResponseWords).toBe(0);

    for (const q of [
      'auto',
      'cohere_nano',
      'cohere',
      'qwen3_asr',
      'qwen3_asr_large',
      'voxtral',
      'anime_whisper',
      'kotoba',
      'parakeet_es',
      'turbo',
      'medium',
      'fast',
      'deep',
    ] as const) {
      data.set('ai_config', { sttQuality: q });
      expect((await repo.loadAiConfig()).sttQuality).toBe(q);
    }

    const sessions = Array.from({ length: 30 }, (_, i) => ({
      id: `s-${i}`,
      title: `S${i}`,
      deckId: 'builtin',
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [],
    }));
    await repo.saveAiSessions(sessions, 'p1');
    expect(await repo.loadAiSessions('p1')).toHaveLength(25);

    data.set('subtitle_history_p1', [
      {
        id: 'sh-1',
        title: '  ',
        lines: [
          { id: 'l1', textJa: ' こんにちは ', capturedAt: '2026-01-01T00:00:00.000Z' },
          { id: 'l2', textJa: '   ', capturedAt: '2026-01-01T00:00:00.000Z' },
        ],
      },
      null,
    ]);
    const subs = await repo.loadSubtitleHistory('p1');
    expect(subs).toHaveLength(1);
    expect(subs[0].title).toBe('Subtítulos');
    expect(subs[0].lines).toHaveLength(1);
    expect(subs[0].lines[0].textJa).toBe('こんにちは');
  });
});

describe('BackupService and core/storage facade', () => {
  it('round-trips profile backup without leaking ai_config and renames duplicates', async () => {
    const { port } = makeInMemoryStoragePort();
    const profiles = createProfileRepository(() => port);
    const decks = createDeckRepository(() => port);
    const studyModes = createStudyModesRepository(() => port);
    const aiData = createAiDataRepository(() => port);
    const backup = createBackupService({ getStorage: () => port, profiles, decks, studyModes });

    const { created } = await profiles.create({ name: 'Ren' });
    await aiData.saveAiConfig({ ...DEFAULT_AI_CONFIG, apiKey: 'SECRET-KEY' });
    await decks.saveCustomDeck(created.id, {
      id: 'd1',
      name: 'Deck 1',
      sourceFormat: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      cards: [],
    });
    await studyModes.toggleGrammarStudied('g1', created.id);
    await decks.saveSelection(['w1'], created.id, 'builtin');

    const bundle = await backup.exportProfileBackup(created.id);
    expect(bundle).not.toBeNull();
    const raw = JSON.stringify(bundle);
    expect(raw).not.toContain('SECRET-KEY');

    const imported = await backup.importProfileBackup(raw);
    expect(imported.imported.id).not.toBe(created.id);
    expect(imported.imported.name).toBe('Ren (restaurado)');
    expect(await decks.loadCustomDecks(imported.imported.id)).toHaveLength(1);
    expect((await studyModes.loadGrammarProgress(imported.imported.id)).studiedIds).toEqual(['g1']);
    expect(await decks.loadSelection(imported.imported.id, 'builtin')).toEqual(['w1']);

    await expect(backup.importProfileBackup('{"format":"wrong"}')).rejects.toThrow(
      'respaldo válido',
    );
  });

  it('merges cross-PC backups into an existing profile without duplicating it', async () => {
    const { port } = makeInMemoryStoragePort();
    const profiles = createProfileRepository(() => port);
    const decks = createDeckRepository(() => port);
    const studyModes = createStudyModesRepository(() => port);
    const backup = createBackupService({ getStorage: () => port, profiles, decks, studyModes });

    const { created } = await profiles.create({ name: 'Kai' });
    await profiles.recordCardOutcome(created.id, 'w1', true);
    await decks.saveCustomDeck(created.id, {
      id: 'd_shared',
      name: 'Compartido',
      sourceFormat: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      cards: [
        {
          id: 'c1',
          rank: 1,
          sourceGroup: 'custom',
          kanji: '水',
          kana: 'みず',
          commonKanji: true,
          romajiHints: ['mizu'],
          meaningEs: 'agua',
          category: 'sustantivo',
          script: 'hiragana',
          wordKind: 'concrete',
          usualKana: false,
          contextBeforeJa: '',
          contextAfterJa: '',
          contextEs: '',
        },
      ],
    });
    await studyModes.recordKanjiWordSuccess('w1', ['水'], created.id, 'single');

    const incomingRaw = JSON.stringify({
      format: 'sumikoto-profile-backup',
      version: 1,
      exportedAt: '2026-12-31T00:00:00.000Z',
      profile: {
        ...created,
        learnedWords: ['w1', 'w2'],
        studyStep: 8,
        srsMap: {
          w2: {
            wordId: 'w2',
            status: 'learning',
            box: 3,
            correctCount: 5,
            wrongCount: 0,
            streak: 5,
            discoveredInGame: true,
            lastReviewedAt: '2026-12-31T00:00:00.000Z',
            nextReviewAt: '2026-12-31T01:00:00.000Z',
            dueAtStep: 12,
          },
        },
      },
      customDecks: [
        {
          id: 'd_shared',
          name: 'Compartido',
          sourceFormat: 'manual',
          createdAt: '2026-01-01T00:00:00.000Z',
          cards: [
            {
              id: 'c2',
              rank: 2,
              sourceGroup: 'custom',
              kanji: '火',
              kana: 'ひ',
              commonKanji: true,
              romajiHints: ['hi'],
              meaningEs: 'fuego',
              category: 'sustantivo',
              script: 'hiragana',
              wordKind: 'concrete',
              usualKana: false,
              contextBeforeJa: '',
              contextAfterJa: '',
              contextEs: '',
            },
          ],
        },
        {
          id: 'd_mac',
          name: 'Desde Mac',
          sourceFormat: 'manual',
          createdAt: '2026-12-31T00:00:00.000Z',
          cards: [],
        },
      ],
      kanjiProgress: {
        masteredWordIds: ['w1', 'w9'],
        drawnKanjiCounts: { 水: 3, 火: 1 },
        sessionsCompleted: 2,
        byMode: {
          sentence: {
            wordsCompleted: 3,
            kanjisDrawn: 7,
            sessionsCompleted: 2,
            bestStreak: 3,
          },
        },
      },
      grammarProgress: { studiedIds: ['g2'] },
      builtinSelection: ['w1', 'w5'],
    });

    const result = await backup.mergeProfileBackup(created.id, incomingRaw);
    expect(result.profiles).toHaveLength(1);
    expect(result.summary).toEqual({
      srsMerged: 1,
      decksAdded: 1,
      decksUpdated: 1,
      kanjiMasteredAdded: 1,
    });
    expect(result.merged.studyStep).toBe(8);
    expect(result.merged.learnedWords).toEqual(expect.arrayContaining(['w1', 'w2']));
    const mergedDecks = await decks.loadCustomDecks(created.id);
    expect(mergedDecks).toHaveLength(2);
    expect(mergedDecks.find((d) => d.id === 'd_shared')?.cards).toHaveLength(2);
    const mergedKanji = await studyModes.loadKanjiProgress(created.id);
    expect(mergedKanji.masteredWordIds).toEqual(expect.arrayContaining(['w1', 'w9']));
    expect(mergedKanji.drawnKanjiCounts).toEqual({ 水: 3, 火: 1 });
    expect(mergedKanji.byMode?.sentence?.wordsCompleted).toBe(3);
    expect((await studyModes.loadGrammarProgress(created.id)).studiedIds).toEqual(['g2']);
    expect(await decks.loadSelection(created.id, 'builtin')).toEqual(
      expect.arrayContaining(['w1', 'w5']),
    );

    await expect(backup.mergeProfileBackup(created.id, '{"format":"bad"}')).rejects.toThrow(
      'respaldo válido',
    );
  });

  it('sanitizes kanjiProgress and kanaHistory during importProfileBackup', async () => {
    const { port } = makeInMemoryStoragePort();
    const profiles = createProfileRepository(() => port);
    const decks = createDeckRepository(() => port);
    const studyModes = createStudyModesRepository(() => port);
    const backup = createBackupService({ getStorage: () => port, profiles, decks, studyModes });

    const manySessions = Array.from({ length: 65 }, (_, i) => ({
      id: `s_${i}`,
      timestamp: `2026-01-${String((i % 28) + 1).padStart(2, '0')}T00:00:${String(i % 60).padStart(2, '0')}.000Z`,
      script: 'hiragana',
      inputMode: 'keyboard',
      total: 10,
      correct: 8,
      accuracy: 80,
      bestStreak: 4,
      durationSec: 30,
      selectedRowCount: 5,
    }));

    const raw =
      '{"format":"sumikoto-profile-backup","version":1,"profile":{"name":"Hana","__proto__":{"polluted":true}},' +
      `"kanjiProgress":{"masteredWordIds":["w1","w1",123],"drawnKanjiCounts":{"水":3,"火":-5,"木":null,"__proto__":9},"sessionsCompleted":-2,` +
      `"byMode":{"word":{"wordsCompleted":2,"kanjisDrawn":-4,"sessionsCompleted":1.7,"bestStreak":5},"invalid":{"wordsCompleted":99}}},` +
      `"kanaHistory":{"sessions":${JSON.stringify([null, { id: '' }, ...manySessions])},"errorCounts":{"あ":4,"い":0,"う":-1,"__proto__":2}}}`;

    const { imported } = await backup.importProfileBackup(raw);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const kanji = await studyModes.loadKanjiProgress(imported.id);
    expect(kanji.masteredWordIds).toEqual(['w1']);
    expect(kanji.drawnKanjiCounts).toEqual({ 水: 3 });
    expect(kanji.sessionsCompleted).toBe(0);
    expect(kanji.byMode).toEqual({
      word: { wordsCompleted: 2, kanjisDrawn: 0, sessionsCompleted: 2, bestStreak: 5 },
    });

    const kana = await studyModes.loadKanaHistory(imported.id);
    expect(kana.sessions).toHaveLength(50);
    expect(kana.errorCounts).toEqual({ あ: 4 });
  });

  it('routes core/storage.ts facade calls through the injected PlatformServices', async () => {
    const browserStore = makeBrowserMemoryStorage();
    setPlatform(createWebDevPlatformAdapter({ storage: browserStore }));

    await facadeSaveOptions({ ...DEFAULT_OPTIONS, visualTheme: 'indigo_night' });
    expect((await facadeLoadOptions()).visualTheme).toBe('indigo_night');

    const created = await facadeCreateProfile({ name: 'Yuki' });
    expect(created.profiles).toHaveLength(1);
    expect(browserStore.getItem('sumikoto_profiles')).toContain('Yuki');
  });
});
