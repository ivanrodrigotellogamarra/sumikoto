import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiConfig, AiProviderId } from '../../types/app';
import {
  AI_PROVIDER_PRESETS,
  computeAiTurnCostUsd,
  detectProviderFromApiKey,
  estimateJapaneseMixTokens,
  FAST_SUBTITLE_VERIFY_SYSTEM_PROMPT,
  formatDurationSec,
  formatTokenCount,
  formatUsdCost,
  formatWebSearchContextBlock,
  getAiProviderAdapter,
  getCatalogModelQuota,
  inferAutoRouteTask,
  isAiConfigReady,
  loadCachedDynamicGlosses,
  parseSubtitleContextWords,
  parseSubtitleRefinerOutput,
  registerAiProviderAdapter,
  resetAiProviderRegistry,
  saveCachedDynamicGlosses,
  shouldRunWebSearchForTurn,
  testAiConnection,
  callAiTutorModel,
  callAiTutorModelStream,
  clearAutoRouteHealthCache,
  wrapPcm16ToWavDataUrl,
  type AiProviderAdapter,
} from './index';
import { resetGeminiThinkingCache } from './adapters/geminiAdapter';
import { getGeminiThinkingConfig, getOpenAiReasoningEffort } from './thinking';
import { runRawStream } from './transport';

function makeConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'gemini',
    baseUrl: AI_PROVIDER_PRESETS.gemini.baseUrl,
    apiKey: '',
    model: 'gemini-2.5-flash',
    scriptDisplay: 'furigana',
    languageMode: 'mixed',
    sttQuality: 'fast',
    voiceProvider: 'native',
    voiceName: 'Kore',
    speechRate: 1,
    kokoroUrl: 'http://127.0.0.1:8880',
    thinkingLevel: 'low',
    autoTeachUnknown: true,
    callHandsFree: false,
    noiseSuppression: true,
    autoSpeakChat: false,
    webSearchEnabled: false,
    targetResponseWords: 80,
    ...overrides,
  };
}

describe('presets', () => {
  it('detects provider from known API key prefixes', () => {
    expect(detectProviderFromApiKey('sk-or-v1-abc')).toBe('openrouter');
    expect(detectProviderFromApiKey('AIzaSyTest')).toBe('gemini');
    expect(detectProviderFromApiKey('sk-ant-api03')).toBe('anthropic');
    expect(detectProviderFromApiKey('gsk_12345')).toBe('groq');
    expect(detectProviderFromApiKey('xai-123')).toBe('xai');
    expect(detectProviderFromApiKey('sk-proj-abc')).toBe('openai');
    expect(detectProviderFromApiKey('   ')).toBeNull();
    expect(detectProviderFromApiKey('unknown-prefix')).toBeNull();
  });

  it('validates readiness based on whether provider requires an API key', () => {
    expect(isAiConfigReady(makeConfig({ provider: 'gemini', apiKey: '' }))).toBe(false);
    expect(isAiConfigReady(makeConfig({ provider: 'gemini', apiKey: 'AIzaTest' }))).toBe(true);
    expect(
      isAiConfigReady(
        makeConfig({
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
          model: 'qwen2.5:7b',
          apiKey: '',
        }),
      ),
    ).toBe(true);
    expect(
      isAiConfigReady(
        makeConfig({
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
          model: '   ',
          apiKey: '',
        }),
      ),
    ).toBe(false);
  });
});

describe('registry', () => {
  afterEach(() => {
    resetAiProviderRegistry();
  });

  it('maps all 11 providers to the expected default protocol adapter', () => {
    const expected: Record<AiProviderId, string> = {
      gemini: 'gemini',
      anthropic: 'anthropic',
      ollama: 'ollama',
      openai: 'openai_compatible',
      openrouter: 'openai_compatible',
      groq: 'openai_compatible',
      deepseek: 'openai_compatible',
      xai: 'openai_compatible',
      mistral: 'openai_compatible',
      lmstudio: 'openai_compatible',
      custom: 'openai_compatible',
    };
    for (const [provider, protocol] of Object.entries(expected)) {
      expect(getAiProviderAdapter(provider as AiProviderId).protocol).toBe(protocol);
    }
  });

  it('rejects calls and returns ok:false for testAiConnection when API key is missing', async () => {
    const cfg = makeConfig({ provider: 'openai', apiKey: '  ' });
    await expect(
      callAiTutorModel(cfg, { systemPrompt: 'sys', messages: [{ role: 'user', text: 'hola' }] }),
    ).rejects.toThrow(/API Key para OpenAI/);

    await expect(
      callAiTutorModelStream(
        cfg,
        { systemPrompt: 'sys', messages: [{ role: 'user', text: 'hola' }] },
        { onToken: () => {} },
      ),
    ).rejects.toThrow(/API Key para OpenAI/);

    const testRes = await testAiConnection(cfg);
    expect(testRes.ok).toBe(false);
    expect(testRes.message).toMatch(/OpenAI/);
  });

  it('supports registering a custom adapter and resetting the registry', async () => {
    const fakeAdapter: AiProviderAdapter = {
      protocol: 'openai_compatible',
      callTutor: vi.fn().mockResolvedValue('mock-reply'),
      streamTutor: vi.fn().mockImplementation(async (_cfg, _params, cbs) => {
        cbs.onToken('hi', 'hi');
        return 'hi';
      }),
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok', models: ['m1'] }),
    };
    registerAiProviderAdapter('gemini', fakeAdapter);
    const cfg = makeConfig({ provider: 'gemini', apiKey: 'AIza123' });

    expect(
      await callAiTutorModel(cfg, { systemPrompt: 's', messages: [{ role: 'user', text: 'u' }] }),
    ).toBe('mock-reply');
    expect(await testAiConnection(cfg)).toEqual({ ok: true, message: 'ok', models: ['m1'] });

    resetAiProviderRegistry();
    expect(getAiProviderAdapter('gemini').protocol).toBe('gemini');
  });
});

describe('pricingQuota', () => {
  it('estimates tokens and formats counts, durations, and USD costs', () => {
    expect(estimateJapaneseMixTokens('')).toBe(0);
    expect(estimateJapaneseMixTokens('こんにちは')).toBe(4);
    expect(formatTokenCount(950)).toBe('950');
    expect(formatTokenCount(2500)).toBe('2.5k');
    expect(formatTokenCount(2_500_000)).toBe('2.50M');
    expect(formatDurationSec(4200)).toBe('4.2 s');
    expect(formatDurationSec(65000)).toBe('1m 5s');
    expect(formatUsdCost(0)).toBe('$0.00');
    expect(formatUsdCost(0.00001)).toBe('<$0.0001');
    expect(formatUsdCost(0.0023)).toBe('$0.0023');
    expect(formatUsdCost(0.123)).toBe('$0.123');
    expect(formatUsdCost(1.5)).toBe('$1.50');
  });

  it('computes turn cost using catalog quotas or provider-reported cost', () => {
    const localQuota = getCatalogModelQuota('ollama', 'qwen2.5:7b');
    expect(localQuota.isLocal).toBe(true);
    expect(computeAiTurnCostUsd(localQuota, 1000, 500)).toBe(0);

    const openAiQuota = getCatalogModelQuota('openai', 'gpt-4o-mini');
    expect(computeAiTurnCostUsd(openAiQuota, 1_000_000, 1_000_000)).toBeCloseTo(0.75);
    expect(computeAiTurnCostUsd(openAiQuota, 100, 100, 0.042)).toBeCloseTo(0.042);
  });
});

describe('subtitleVision', () => {
  it('parses Japanese context words and strips thinking/code fences', () => {
    const raw = '<think>hmm</think>\n```\nCTX: 時間, 繰り返し, 時間, englishOnly, アニメ\n```';
    expect(parseSubtitleContextWords(raw)).toEqual(['時間', '繰り返し', 'アニメ']);
  });

  it('parses refined subtitles, discards silence, and strips repeated previous prefixes', () => {
    const refined = parseSubtitleRefinerOutput(
      'JA: 今日はいい天気だ\nCTX: 天気, 今日',
      'きょうはいいてんきだ',
    );
    expect(refined).toEqual({
      refinedJa: '今日はいい天気だ',
      contextWords: ['天気', '今日'],
      changed: true,
    });

    const silence = parseSubtitleRefinerOutput('JA: SILENCIO\nCTX: 音楽', 'あー');
    expect(silence.discard).toBe(true);
    expect(silence.refinedJa).toBe('');

    const deduped = parseSubtitleRefinerOutput('JA: こんにちは、元気ですか？', '元気ですか？', [
      'こんにちは',
    ]);
    expect(deduped.refinedJa).toBe('元気ですか？');

    expect(parseSubtitleRefinerOutput('OK', '恋は嘘をつけない')).toEqual({
      refinedJa: '恋は嘘をつけない',
      contextWords: [],
      changed: false,
    });
    expect(parseSubtitleRefinerOutput('JA: OK.', 'この心に')).toEqual({
      refinedJa: 'この心に',
      contextWords: [],
      changed: false,
    });
    expect(parseSubtitleRefinerOutput('問題なし', '何もかも書いてある')).toEqual({
      refinedJa: '何もかも書いてある',
      contextWords: [],
      changed: false,
    });
    expect(parseSubtitleRefinerOutput('どんなに平気な振りしても', 'どんなに兵器なふりしても')).toEqual({
      refinedJa: 'どんなに平気な振りしても',
      contextWords: [],
      changed: true,
    });
    expect(FAST_SUBTITLE_VERIFY_SYSTEM_PROMPT.toLowerCase()).not.toContain('letra cantada');

    // Gemma 4 <|channel>thought...<channel|> tags are stripped cleanly
    expect(
      parseSubtitleRefinerOutput(
        '<|channel>thought\nchecking...\n<channel|>OK',
        '恋は嘘をつけない',
      ),
    ).toEqual({
      refinedJa: '恋は嘘をつけない',
      contextWords: [],
      changed: false,
    });
    expect(
      parseSubtitleRefinerOutput(
        '<|channel>thought\nfix kanji\n<channel|>どんなに平気な振りしても',
        'どんなに兵器なふりしても',
      ),
    ).toEqual({
      refinedJa: 'どんなに平気な振りしても',
      contextWords: [],
      changed: true,
    });

    // Strips echoed prompt prefixes from small 2B models
    expect(
      parseSubtitleRefinerOutput(
        'SOLO 君に会いたい人だったをこねてる',
        '君に会いたいとなった。遅れてる',
        [],
        true,
      ),
    ).toEqual({
      refinedJa: '君に会いたい人だったをこねてる',
      contextWords: [],
      changed: true,
    });
    expect(
      parseSubtitleRefinerOutput(
        'SOLO la frase japonesa corregida: きみに出会いたい人だったをこねてる',
        '君に会いたい人だったをこねてる',
        [],
        true,
      ),
    ).toEqual({
      refinedJa: 'きみに出会いたい人だったをこねてる',
      contextWords: [],
      changed: true,
    });
    expect(
      parseSubtitleRefinerOutput('CORRECCIÓN: 恋は嘘をつけない', '恋は嘘つけない'),
    ).toEqual({
      refinedJa: '恋は嘘をつけない',
      contextWords: [],
      changed: true,
    });
  });

  it('buffers early Electron IPC stream events fired before aiStreamStart resolves', async () => {
    const prevApi = window.sumikotoAPI;
    let emitEvt:
      | ((evt: { streamId: string; type: 'chunk' | 'end' | 'error'; text?: string }) => void)
      | null = null;
    try {
      window.sumikotoAPI = {
        ...prevApi,
        onAiStreamEvent: (cb) => {
          emitEvt = cb;
          return () => {
            emitEvt = null;
          };
        },
        aiStreamStart: async (payload) => {
          emitEvt?.({ streamId: payload.streamId || 'fallback_id', type: 'chunk', text: 'OK' });
          emitEvt?.({ streamId: payload.streamId || 'fallback_id', type: 'end' });
          return { ok: true, streamId: payload.streamId || 'fallback_id', status: 200 };
        },
        aiStreamAbort: async () => true,
      } as typeof window.sumikotoAPI;

      let out = '';
      const res = await runRawStream(
        {
          url: 'http://127.0.0.1:1234/v1/chat/completions',
          headers: {},
          body: '{}',
          timeoutMs: 1500,
        },
        (chunk) => {
          out += chunk;
        },
      );
      expect(res.ok).toBe(true);
      expect(out).toBe('OK');
    } finally {
      window.sumikotoAPI = prevApi;
    }
  });
});

describe('webSearch', () => {
  it('filters trivial greetings and detects queries needing web search', () => {
    expect(shouldRunWebSearchForTurn('hola!')).toEqual({ shouldSearch: false, query: '' });
    expect(shouldRunWebSearchForTurn('こんにちは')).toEqual({ shouldSearch: false, query: '' });
    const q = shouldRunWebSearchForTurn('por favor busca qué es el kanji 時間');
    expect(q.shouldSearch).toBe(true);
    expect(q.query).toContain('kanji 時間');
  });

  it('formats web search context blocks cleanly', () => {
    expect(formatWebSearchContextBlock('test', [])).toBe('');
    const block = formatWebSearchContextBlock('JLPT', [
      {
        title: 'JLPT Official',
        url: 'https://www.jlpt.jp',
        domain: 'jlpt.jp',
        snippet: 'Examen oficial',
      },
    ]);
    expect(block).toContain('[1] JLPT Official (jlpt.jp): Examen oficial');
    expect(block).toContain('«JLPT»');
  });
});

describe('ttsClient', () => {
  it('wraps PCM16 base64 into a valid RIFF/WAVE data URL with expected header and size', () => {
    const pcm = new Uint8Array([0x01, 0x02, 0x03, 0x04]);
    const pcmBase64 = btoa(String.fromCharCode(...pcm));
    const url = wrapPcm16ToWavDataUrl(pcmBase64, 24000);
    expect(url.startsWith('data:audio/wav;base64,')).toBe(true);

    const binary = atob(url.replace('data:audio/wav;base64,', ''));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...bytes.slice(start, start + len));

    expect(bytes.length).toBe(44 + pcm.length);
    expect(ascii(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + pcm.length);
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(view.getUint32(24, true)).toBe(24000);
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(pcm.length);
    expect(Array.from(bytes.slice(44))).toEqual([1, 2, 3, 4]);
  });
});

describe('wordGlossClient cache', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('round-trips valid dynamic glosses and ignores malformed entries', () => {
    saveCachedDynamicGlosses({
      水: { reading: 'みず', meaningEs: 'agua' },
      ねこ: { meaningEs: 'gato' },
    });
    expect(loadCachedDynamicGlosses()).toEqual({
      水: { reading: 'みず', meaningEs: 'agua' },
      ねこ: { meaningEs: 'gato' },
    });

    window.localStorage.setItem(
      'sumikoto_dynamic_gloss_v1',
      JSON.stringify({ ok: { meaningEs: 'bien' }, bad: { meaningEs: '' }, num: 42 }),
    );
    expect(loadCachedDynamicGlosses()).toEqual({ ok: { meaningEs: 'bien' } });
  });
});

describe('openAiCompatibleAdapter OpenRouter auth hardening', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('calls /auth/key first for openrouter testConnection and fails when /auth/key returns 401', async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.endsWith('/auth/key')) {
        return new Response(
          JSON.stringify({ error: { message: 'Missing Authentication header', code: 401 } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ data: [{ id: 'openrouter/free' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const adapter = getAiProviderAdapter('openrouter');
    const res = await adapter.testConnection(
      makeConfig({
        provider: 'openrouter',
        baseUrl: AI_PROVIDER_PRESETS.openrouter.baseUrl,
        apiKey: 'not-an-openrouter-key',
        model: 'openrouter/free',
      }),
    );
    expect(res.ok).toBe(false);
    expect(calledUrls[0]).toBe('https://openrouter.ai/api/v1/auth/key');
    expect(calledUrls).not.toContain('https://openrouter.ai/api/v1/models');
  });

  it('translates OpenRouter 401 Missing Authentication header into a clear Spanish message on callTutor and streamTutor', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ error: { message: 'Missing Authentication header', code: 401 } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = getAiProviderAdapter('openrouter');
    const badCfg = makeConfig({
      provider: 'openrouter',
      baseUrl: AI_PROVIDER_PRESETS.openrouter.baseUrl,
      apiKey: 'not-an-openrouter-key',
      model: 'openrouter/free',
    });

    await expect(
      adapter.callTutor(badCfg, { systemPrompt: 'sys', messages: [{ role: 'user', text: 'Hola.' }] }),
    ).rejects.toThrow(/sk-or-v1-/);

    await expect(
      adapter.streamTutor(
        badCfg,
        { systemPrompt: 'sys', messages: [{ role: 'user', text: 'Hola.' }] },
        { onToken: () => {} },
      ),
    ).rejects.toThrow(/sk-or-v1-/);
  });
});

describe('Gemini thinking config & Auto-Route failover', () => {
  afterEach(() => {
    resetAiProviderRegistry();
  });

  it('sets explicit thinking configs for gemini-2.5, gemma-4, *-latest, and gemini-3', () => {
    expect(getGeminiThinkingConfig('gemini-2.5-flash', 'low')).toEqual({ thinkingBudget: 0 });
    expect(getGeminiThinkingConfig('gemini-2.5-flash-lite', 'low')).toEqual({
      thinkingBudget: 0,
    });
    expect(getGeminiThinkingConfig('gemini-2.5-pro', 'low')).toEqual({ thinkingBudget: 128 });
    expect(getGeminiThinkingConfig('gemma-4-31b-it', 'low')).toEqual({
      thinkingLevel: 'minimal',
    });
    expect(getGeminiThinkingConfig('gemma-4-31b-it', 'high')).toEqual({
      thinkingLevel: 'high',
    });
    expect(getGeminiThinkingConfig('gemini-flash-latest', 'low')).toEqual({
      thinkingLevel: 'minimal',
    });
    expect(getGeminiThinkingConfig('gemini-flash-lite-latest', 'low')).toEqual({
      thinkingLevel: 'minimal',
    });
    expect(getGeminiThinkingConfig('gemini-pro-latest', 'low')).toEqual({
      thinkingLevel: 'low',
    });
    expect(getGeminiThinkingConfig('gemini-3-flash-preview', 'low')).toEqual({
      thinkingLevel: 'minimal',
    });
    expect(getGeminiThinkingConfig('gemini-3.1-pro-preview', 'low')).toEqual({
      thinkingLevel: 'low',
    });
  });

  it('falls back from thinkingLevel to thinkingBudget (not null) on 400 and caches winning style per model', async () => {
    resetGeminiThinkingCache();
    vi.restoreAllMocks();
    const sentThinkingConfigs: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const parsedBody = JSON.parse(String(init?.body || '{}')) as {
        generationConfig?: { thinkingConfig?: unknown };
      };
      const tCfg = parsedBody.generationConfig?.thinkingConfig ?? null;
      sentThinkingConfigs.push(tCfg);
      if (
        tCfg &&
        typeof tCfg === 'object' &&
        'thinkingLevel' in (tCfg as Record<string, unknown>)
      ) {
        return new Response(
          JSON.stringify({ error: { message: 'thinkingLevel unsupported' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"reply":"hola"}' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const adapter = getAiProviderAdapter('gemini');
    const cfg = makeConfig({
      provider: 'gemini',
      apiKey: 'AIza-key',
      model: 'gemini-flash-latest',
      thinkingLevel: 'low',
    });

    const firstReply = await adapter.callTutor(cfg, {
      systemPrompt: 'sys',
      messages: [{ role: 'user', text: 'hola' }],
    });
    expect(firstReply).toBe('{"reply":"hola"}');
    expect(sentThinkingConfigs).toEqual([{ thinkingLevel: 'minimal' }, { thinkingBudget: 0 }]);

    sentThinkingConfigs.length = 0;
    await adapter.callTutor(cfg, {
      systemPrompt: 'sys',
      messages: [{ role: 'user', text: 'hola de nuevo' }],
    });
    // Cached winning style hit on the very first HTTP call!
    expect(sentThinkingConfigs).toEqual([{ thinkingBudget: 0 }]);
    resetGeminiThinkingCache();
  });

  it('cools down 404 models in Auto-Route so Turn 2 jumps straight to healthy model until cleared', async () => {
    const calls: string[] = [];
    const fakeGemini: AiProviderAdapter = {
      protocol: 'gemini',
      callTutor: vi.fn(async (cfg) => {
        calls.push(cfg.model);
        if (cfg.model === 'gemini-2.5-flash-lite') {
          throw new Error('Gemini respondió 404: model not found');
        }
        return `ok-from-${cfg.model}`;
      }),
      streamTutor: vi.fn(),
      testConnection: vi.fn(),
    };
    registerAiProviderAdapter('gemini', fakeGemini);

    const cfg = makeConfig({
      provider: 'gemini',
      apiKey: 'AIza-key',
      model: 'gemini-2.5-flash-lite',
      autoRouteEnabled: true,
      autoRoutePool: 'all',
      apiKeysByProvider: { gemini: 'AIza-key' },
      modelsByProvider: {
        gemini: [{ id: 'gemini-2.5-flash-lite' }, { id: 'gemini-2.5-flash' }],
      },
    });

    // Turn 1: dead flash-lite fails 404 -> falls back to flash
    expect(
      await callAiTutorModel(cfg, {
        systemPrompt: 'sys',
        messages: [{ role: 'user', text: 'hola' }],
      }),
    ).toBe('ok-from-gemini-2.5-flash');
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-2.5-flash']);

    // Turn 2: skips cooled-down flash-lite completely
    calls.length = 0;
    expect(
      await callAiTutorModel(cfg, {
        systemPrompt: 'sys',
        messages: [{ role: 'user', text: 'hola' }],
      }),
    ).toBe('ok-from-gemini-2.5-flash');
    expect(calls).toEqual(['gemini-2.5-flash']);

    // After clearing health cache, flash-lite is eligible first again
    clearAutoRouteHealthCache();
    calls.length = 0;
    await callAiTutorModel(cfg, {
      systemPrompt: 'sys',
      messages: [{ role: 'user', text: 'hola' }],
    });
    expect(calls).toEqual(['gemini-2.5-flash-lite', 'gemini-2.5-flash']);
  });

  it('classifies requests accurately in inferAutoRouteTask', () => {
    const baseCfg = makeConfig({ thinkingLevel: 'low' });
    expect(
      inferAutoRouteTask(baseCfg, {
        systemPrompt: 'sys',
        messages: [{ role: 'user', text: 'hola' }],
      }),
    ).toBe('fast');
    expect(
      inferAutoRouteTask(baseCfg, {
        systemPrompt: 'sys',
        messages: [
          { role: 'user', text: 'explica a fondo la diferencia entre は y が paso a paso' },
        ],
      }),
    ).toBe('analysis');
    expect(
      inferAutoRouteTask(baseCfg, {
        systemPrompt: 'sys',
        messages: [{ role: 'user', text: 'escribe un script en python para leer un json' }],
      }),
    ).toBe('code');
    expect(
      inferAutoRouteTask(baseCfg, {
        systemPrompt: 'sys',
        messages: [{ role: 'user', text: '¿qué ves?' }],
        imageBase64: 'abc',
      }),
    ).toBe('vision');
  });

  it('fails over across models and skips broken providers on auth errors in callAiTutorModel and callAiTutorModelStream', async () => {
    const calls: string[] = [];
    let resolvedInfo: { provider: string; model: string; switched: boolean } | null = null;
    const fakeGemini: AiProviderAdapter = {
      protocol: 'gemini',
      callTutor: vi.fn(async (cfg) => {
        calls.push(`call:${cfg.provider}:${cfg.model}`);
        if (cfg.model === 'gemini-2.5-flash-lite') throw new Error('Gemini respondió 500: boom');
        if (cfg.model === 'gemini-2.5-flash') throw new Error('Gemini respondió 404: not found');
        return 'ok-from-third';
      }),
      streamTutor: vi.fn(async (cfg, _p, _cbs) => {
        calls.push(`stream:${cfg.provider}:${cfg.model}`);
        throw new Error('Gemini respondió 401: invalid api key');
      }),
      testConnection: vi.fn(),
    };
    const fakeOpenAi: AiProviderAdapter = {
      protocol: 'openai_compatible',
      callTutor: vi.fn(async (cfg) => {
        calls.push(`call:${cfg.provider}:${cfg.model}`);
        return 'ok-from-openai';
      }),
      streamTutor: vi.fn(async (cfg, _p, cbs) => {
        calls.push(`stream:${cfg.provider}:${cfg.model}`);
        cbs.onToken('hola!', 'hola!');
        return 'hola!';
      }),
      testConnection: vi.fn(),
    };
    registerAiProviderAdapter('gemini', fakeGemini);
    registerAiProviderAdapter('openai', fakeOpenAi);

    const cfg = makeConfig({
      provider: 'gemini',
      apiKey: 'AIza-key',
      model: 'gemini-2.5-flash-lite',
      autoRouteEnabled: true,
      autoRoutePool: 'all',
      apiKeysByProvider: { gemini: 'AIza-key', openai: 'sk-proj-key' },
      modelsByProvider: {
        gemini: [
          { id: 'gemini-2.5-flash-lite' },
          { id: 'gemini-2.5-flash' },
          { id: 'gemma-4-26b-a4b-it' },
        ],
        openai: [{ id: 'gpt-4o-mini' }],
      },
    });

    const nonStreamReply = await callAiTutorModel(cfg, {
      systemPrompt: 'sys',
      messages: [{ role: 'user', text: 'hola' }],
      onModelResolved: (info) => {
        resolvedInfo = info;
      },
    });
    expect(nonStreamReply).toBe('ok-from-third');
    expect(resolvedInfo).toEqual({
      provider: 'gemini',
      model: 'gemma-4-26b-a4b-it',
      switched: true,
    });

    calls.length = 0;
    resolvedInfo = null;
    const streamReply = await callAiTutorModelStream(
      cfg,
      { systemPrompt: 'sys', messages: [{ role: 'user', text: 'hola' }] },
      {
        onToken: () => {},
        onModelResolved: (info) => {
          resolvedInfo = info;
        },
      },
    );
    expect(streamReply).toBe('hola!');
    // Only 1 Gemini model attempted before 401 skipped the rest of Gemini and jumped straight to OpenAI
    expect(calls.filter((c) => c.startsWith('stream:gemini:'))).toHaveLength(1);
    expect(calls.at(-1)).toBe('stream:openai:gpt-4o-mini');
    expect(resolvedInfo).toEqual({
      provider: 'openai',
      model: 'gpt-4o-mini',
      switched: true,
    });

    // User abort must stop immediately without failing over
    calls.length = 0;
    const userCtrl = new AbortController();
    userCtrl.abort();
    await expect(
      callAiTutorModelStream(
        cfg,
        { systemPrompt: 'sys', messages: [{ role: 'user', text: 'hola' }] },
        { onToken: () => {}, signal: userCtrl.signal },
      ),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('maps OpenAI-compatible reasoning effort for lmstudio, custom, and groq gemma-4', () => {
    expect(getOpenAiReasoningEffort('lmstudio', 'google/gemma-4-e2b', 'low')).toBe('none');
    expect(getOpenAiReasoningEffort('lmstudio', 'google/gemma-4-e2b', 'medium')).toBe('medium');
    expect(getOpenAiReasoningEffort('lmstudio', 'google/gemma-4-e2b', 'ultra')).toBe('high');
    expect(getOpenAiReasoningEffort('custom', 'local-model', 'low')).toBe('none');
    expect(getOpenAiReasoningEffort('groq', 'gemma-4-26b-a4b-it', 'low')).toBe('low');
    expect(getOpenAiReasoningEffort('groq', 'gemma-4-26b-a4b-it', 'ultra')).toBe('high');
    expect(getOpenAiReasoningEffort('groq', 'llama-3.3-70b-versatile', 'low')).toBeNull();
  });

  it('retries with reasoning_effort none when lmstudio returns empty content on callTutor and streamTutor', async () => {
    vi.restoreAllMocks();
    const sentCallBodies: Record<string, unknown>[] = [];
    const sentStreamBodies: Record<string, unknown>[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/local-proxy') {
        return new Response('', { status: 404 });
      }
      const rawOuter = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      const body =
        url === '/api/local-stream'
          ? (JSON.parse(String(rawOuter.body || '{}')) as Record<string, unknown>)
          : rawOuter;
      if (body.stream) {
        sentStreamBodies.push(body);
        const ssePayload =
          body.reasoning_effort === 'none'
            ? 'data: {"choices":[{"delta":{"content":"Hola desde fallback"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'
            : 'data: {"choices":[{"delta":{"reasoning_content":"pensando..."},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n';
        return new Response(ssePayload, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      sentCallBodies.push(body);
      const replyJson =
        body.reasoning_effort === 'none'
          ? { choices: [{ message: { content: 'OK fallback' } }] }
          : { choices: [{ message: { content: '' } }] };
      return new Response(JSON.stringify(replyJson), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const adapter = getAiProviderAdapter('lmstudio');
    const cfg = makeConfig({
      provider: 'lmstudio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'google/gemma-4-e2b',
      thinkingLevel: 'high',
    });

    const callRes = await adapter.callTutor(cfg, {
      systemPrompt: 'sys',
      messages: [{ role: 'user', text: 'hola' }],
    });
    expect(callRes).toBe('OK fallback');
    expect(sentCallBodies.map((b) => b.reasoning_effort)).toEqual(['high', 'none']);

    let streamed = '';
    const streamRes = await adapter.streamTutor(
      cfg,
      { systemPrompt: 'sys', messages: [{ role: 'user', text: 'hola' }] },
      {
        onToken: (_delta, full) => {
          streamed = full;
        },
      },
    );
    expect(streamRes).toBe('Hola desde fallback');
    expect(streamed).toBe('Hola desde fallback');
    expect(sentStreamBodies.map((b) => b.reasoning_effort)).toEqual(['high', 'none']);
  });
});
