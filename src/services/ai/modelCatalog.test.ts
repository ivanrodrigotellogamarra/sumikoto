import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_CONFIG } from '../../storage/aiDataRepository';
import {
  classifyAiModel,
  groupModelsByPrice,
  isRateLimitOrQuotaError,
  matchesModelFilter,
  pickBestDefaultModel,
  resolveAutoRouteCandidates,
} from './modelCatalog';
import {
  detectIndieProviderFromApiKey,
  inferCompanyNameFromUrl,
  normalizeEndpointCandidates,
  sanitizeApiKeyInput,
} from './presets';
import { probeCustomOpenAiEndpoint, smartDetectApiKey } from './transport';

describe('modelCatalog', () => {
  it('classifies local, free, free-tier, paid, privacy, and vision capabilities accurately', () => {
    const local = classifyAiModel('ollama', 'qwen2.5:7b');
    expect(local.isLocal).toBe(true);
    expect(local.isFree).toBe(true);
    expect(local.priceBadge).toBe('Gratis (Local)');
    expect(local.privacyBadge).toBe('No entrena (Local)');

    const orFree = classifyAiModel('openrouter', 'openrouter/free');
    expect(orFree.isFree).toBe(true);
    expect(orFree.priceBadge).toBe('Gratis ($0)');
    expect(orFree.privacyBadge).toBe('Puede entrenar (Gratis)');
    expect(orFree.supportsVision).toBe(true);

    const orPaid = classifyAiModel('openrouter', 'anthropic/claude-3.5-haiku', {
      id: 'anthropic/claude-3.5-haiku',
      inputPricePer1M: 0.8,
      outputPricePer1M: 4,
      isFreeLive: false,
      supportsVision: true,
    });
    expect(orPaid.isFree).toBe(false);
    expect(orPaid.priceBadge).toContain('De pago');
    expect(orPaid.privacyTier).toBe('no_train');
    expect(orPaid.supportsVision).toBe(true);

    const gemini = classifyAiModel('gemini', 'gemini-2.5-flash');
    expect(gemini.pricingTier).toBe('free_tier');
    expect(gemini.isFree).toBe(true);
    expect(gemini.supportsVision).toBe(true);
    expect(gemini.privacyTier).toBe('may_train_free');

    const grouped = groupModelsByPrice([orFree, orPaid, local]);
    expect(grouped.freeModels.map((m) => m.id)).toEqual(['openrouter/free', 'qwen2.5:7b']);
    expect(grouped.paidModels.map((m) => m.id)).toEqual(['anthropic/claude-3.5-haiku']);

    expect(matchesModelFilter(local, 'local')).toBe(true);
    expect(matchesModelFilter(orPaid, 'local')).toBe(false);
    expect(matchesModelFilter(orPaid, 'paid')).toBe(true);
    expect(matchesModelFilter(orPaid, 'no_train')).toBe(true);
    expect(matchesModelFilter(gemini, 'no_train')).toBe(false);
    expect(matchesModelFilter(orFree, 'vision')).toBe(true);
  });

  it('picks best default model and detects rate-limit / quota errors', () => {
    expect(
      pickBestDefaultModel('openrouter', [
        { id: 'openai/gpt-4o' },
        { id: 'google/gemini-2.5-flash' },
      ]),
    ).toBe('google/gemini-2.5-flash');

    expect(
      pickBestDefaultModel('openrouter', [
        { id: 'some/paid-model' },
        { id: 'openrouter/free' },
      ]),
    ).toBe('openrouter/free');

    expect(isRateLimitOrQuotaError(new Error('HTTP 429 rate limit exceeded'))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error('RESOURCE_EXHAUSTED quota'))).toBe(true);
    expect(isRateLimitOrQuotaError(new Error('Invalid JSON syntax'))).toBe(false);
  });

  it('resolves auto-route candidates respecting pool and task', () => {
    const cfg = {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini' as const,
      apiKey: 'AIza-key',
      model: 'gemini-2.5-flash',
      autoRouteEnabled: true,
      autoRoutePool: 'paid' as const,
      apiKeysByProvider: {
        gemini: 'AIza-key',
        openai: 'sk-proj-key',
      },
      modelsByProvider: {
        openai: [
          { id: 'gpt-4o-mini', supportsVision: true },
          { id: 'gpt-4o', supportsVision: true },
        ],
      },
    };

    const paidOnly = resolveAutoRouteCandidates(cfg, 'vision');
    expect(paidOnly.length).toBeGreaterThan(0);
    expect(paidOnly.every((c) => c.provider === 'openai')).toBe(true);

    const localOnly = resolveAutoRouteCandidates(
      { ...cfg, autoRoutePool: 'local' },
      'chat',
      [{ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', models: ['qwen2.5:7b'] }],
    );
    expect(localOnly[0].provider).toBe('ollama');
    expect(localOnly[0].model).toBe('qwen2.5:7b');
  });
});

describe('smartDetectApiKey', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('detects provider from key prefix and loads models cleanly', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/key')) {
        return new Response(JSON.stringify({ data: { label: 'test' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'google/lyria-4',
              name: 'Lyria 4',
              pricing: { prompt: '0', completion: '0' },
              architecture: { input_modalities: ['text'], output_modalities: ['audio'] },
            },
            {
              id: 'openrouter/free',
              name: 'OpenRouter Free',
              pricing: { prompt: '0', completion: '0' },
              architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const res = await smartDetectApiKey('sk-or-v1-demo-key');
    expect(fetchMock).toHaveBeenCalled();
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('openrouter');
    expect(res.selectedModel).toBe('openrouter/free');
    expect(res.models.map((m) => m.id)).toEqual(['openrouter/free']);
    expect(res.models[0].isFreeLive).toBe(true);
    expect(res.models[0].supportsVision).toBe(true);
  });

  it('rejects OpenRouter when /auth/key returns 401 even if public /models returns 200', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('openrouter.ai/api/v1/auth/key')) {
        return new Response(
          JSON.stringify({ error: { message: 'Missing Authentication header', code: 401 } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('openrouter.ai/api/v1/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'openrouter/free' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    });

    const badPrefixRes = await smartDetectApiKey('sk-or-v1-invalid');
    expect(badPrefixRes.ok).toBe(false);
    expect(badPrefixRes.provider).toBe('openrouter');

    const unknownRes = await smartDetectApiKey('zzz-other-company-key');
    expect(unknownRes.ok).toBe(false);
    expect(unknownRes.provider).toBeUndefined();
    expect(unknownRes.needsCustomUrl).toBe(true);
  });

  it('sanitizes pasted API keys and skips non-chat models in auto-route candidates', () => {
    expect(sanitizeApiKeyInput('  Bearer sk-or-v1-abc\u200B\r\n  ')).toBe('sk-or-v1-abc');
    expect(sanitizeApiKeyInput('  "sk-or-v1-abc"  ')).toBe('sk-or-v1-abc');
    expect(sanitizeApiKeyInput("  'sk-or-v1-xyz'  ")).toBe('sk-or-v1-xyz');

    const candidates = resolveAutoRouteCandidates(
      {
        ...DEFAULT_AI_CONFIG,
        provider: 'openrouter',
        apiKey: 'sk-or-v1-abc',
        autoRouteEnabled: true,
        autoRoutePool: 'free',
        modelsByProvider: {
          openrouter: [
            { id: 'google/lyria-4', isFreeLive: true },
            { id: 'openrouter/free', isFreeLive: true },
          ],
        },
      },
      'chat',
    );
    expect(candidates.map((c) => c.model)).toEqual(['openrouter/free']);
  });

  it('probes ambiguous keys and selects the responding provider', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('api.deepseek.com')) {
        return new Response(
          JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    });

    const res = await smartDetectApiKey('sk-ambiguous-key-123');
    expect(res.ok).toBe(true);
    expect(res.provider).toBe('deepseek');
    expect(res.models.map((m) => m.id)).toContain('deepseek-chat');
  });

  it('detects indie provider prefixes, infers company names, and prompts URL for unknown keys', async () => {
    expect(detectIndieProviderFromApiKey('csk-123')?.id).toBe('cerebras');
    expect(detectIndieProviderFromApiKey('pplx-123')?.id).toBe('perplexity');
    expect(detectIndieProviderFromApiKey('fw_123')?.id).toBe('fireworks');
    expect(inferCompanyNameFromUrl('https://api.mi-startup.ai/v1')).toBe('Mi Startup');
    expect(normalizeEndpointCandidates('cerebras.ai')).toEqual(['https://api.cerebras.ai/v1']);
    expect(normalizeEndpointCandidates('mi-ia.dev')).toEqual([
      'https://api.mi-ia.dev/v1',
      'https://mi-ia.dev/v1',
      'https://api.mi-ia.dev',
      'https://mi-ia.dev',
    ]);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://api.cerebras.ai/v1/models') {
        return new Response(
          JSON.stringify({ data: [{ id: 'llama-3.3-70b' }, { id: 'llama3.1-8b' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === 'https://api.pequena-ia.dev/v1/models') {
        return new Response(
          JSON.stringify({ models: [{ id: 'pequena-7b-free', name: 'Pequeña 7B' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    });

    const indieRes = await smartDetectApiKey('csk-demo-key');
    expect(indieRes.ok).toBe(true);
    expect(indieRes.provider).toBe('custom');
    expect(indieRes.customProvider?.name).toBe('Cerebras');
    expect(indieRes.models.map((m) => m.id)).toContain('llama-3.3-70b');

    const customProbe = await probeCustomOpenAiEndpoint('pequena-ia.dev', 'key-xyz');
    expect(customProbe.ok).toBe(true);
    expect(customProbe.customProvider?.name).toBe('Pequena Ia');
    expect(customProbe.models[0].id).toBe('pequena-7b-free');

    const unknownRes = await smartDetectApiKey('zzz-completely-unknown-key');
    expect(unknownRes.ok).toBe(false);
    expect(unknownRes.needsCustomUrl).toBe(true);
  });

  it('classifies custom cloud providers properly and includes them in auto-route candidates', () => {
    const cloudCustom = classifyAiModel('custom', 'my-paid-model', undefined, {
      isLocal: false,
      pricingHint: 'paid',
      privacyNote: 'No entrena (API)',
    });
    expect(cloudCustom.isLocal).toBe(false);
    expect(cloudCustom.isFree).toBe(false);
    expect(cloudCustom.privacyBadge).toBe('No entrena (API)');

    const candidates = resolveAutoRouteCandidates(
      {
        ...DEFAULT_AI_CONFIG,
        autoRouteEnabled: true,
        autoRoutePool: 'paid',
        customProviders: [
          {
            id: 'mi-ia',
            name: 'Mi IA',
            baseUrl: 'https://api.mi-ia.dev/v1',
            apiKey: 'secret',
            pricingHint: 'paid',
            models: [{ id: 'mi-ia-pro' }],
          },
        ],
      },
      'chat',
    );
    expect(candidates.some((c) => c.provider === 'custom' && c.activeCustomProviderId === 'mi-ia')).toBe(
      true,
    );
  });

  it('ranks fast GA vs heavy/code models by task fit and filters nano-banana/image/customtools', () => {
    const cfg = {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini' as const,
      apiKey: 'AIza-key',
      model: 'gemini-flash-latest',
      autoRouteEnabled: true,
      autoRoutePool: 'all' as const,
      apiKeysByProvider: { gemini: 'AIza-key' },
      modelsByProvider: {
        gemini: [
          { id: 'gemini-2.5-pro' },
          { id: 'gemini-flash-latest' },
          { id: 'gemini-2.5-flash-lite' },
          { id: 'gemini-2.5-flash' },
          { id: 'nano-banana-pro-preview' },
          { id: 'gemini-2.5-flash-image' },
          { id: 'gemini-3.1-pro-preview-customtools' },
        ],
      },
    };

    const fastList = resolveAutoRouteCandidates(cfg, 'fast');
    const fastIds = fastList.map((c) => c.model);
    expect(fastIds).not.toContain('nano-banana-pro-preview');
    expect(fastIds).not.toContain('gemini-2.5-flash-image');
    expect(fastIds).not.toContain('gemini-3.1-pro-preview-customtools');
    expect(fastIds[0]).toBe('gemini-2.5-flash-lite');
    expect(fastIds.indexOf('gemini-2.5-flash')).toBeLessThan(fastIds.indexOf('gemini-2.5-pro'));

    const analysisList = resolveAutoRouteCandidates(cfg, 'analysis');
    expect(analysisList[0].model).toBe('gemini-2.5-pro');

    const codeList = resolveAutoRouteCandidates(cfg, 'code');
    expect(codeList[0].model).toBe('gemini-2.5-pro');
  });

  it('prefers gemma-4-26b-a4b-it over dense gemma-4-31b-it for chat and fast turns', () => {
    const cfg = {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini' as const,
      apiKey: 'AIza-key',
      model: 'gemma-4-31b-it',
      autoRouteEnabled: true,
      autoRoutePool: 'all' as const,
      apiKeysByProvider: { gemini: 'AIza-key' },
      modelsByProvider: {
        gemini: [{ id: 'gemma-4-31b-it' }, { id: 'gemma-4-26b-a4b-it' }],
      },
    };

    const chatIds = resolveAutoRouteCandidates(cfg, 'chat').map((c) => c.model);
    expect(chatIds.indexOf('gemma-4-26b-a4b-it')).toBeLessThan(chatIds.indexOf('gemma-4-31b-it'));

    const fastIds = resolveAutoRouteCandidates(cfg, 'fast').map((c) => c.model);
    expect(fastIds.indexOf('gemma-4-26b-a4b-it')).toBeLessThan(fastIds.indexOf('gemma-4-31b-it'));

    const analysisIds = resolveAutoRouteCandidates(cfg, 'analysis').map((c) => c.model);
    expect(analysisIds.indexOf('gemma-4-31b-it')).toBeLessThan(
      analysisIds.indexOf('gemma-4-26b-a4b-it'),
    );
  });
});
