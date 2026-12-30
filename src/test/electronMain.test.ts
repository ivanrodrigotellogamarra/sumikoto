import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const mainDir = path.resolve(process.cwd(), 'electron/main');

const windowSpec = require(path.join(mainDir, 'windowSpec.cjs')) as {
  sanitizeSaveKey: (key: string) => string;
  parseResolution: (resStr: string) => { width: number; height: number };
  computeAspectSize: (
    baseW: number,
    baseH: number,
    smallInterface: string,
    workArea: { width: number; height: number },
  ) => { width: number; height: number };
  resolveWindowSpec: (
    cfg: Record<string, unknown>,
    display: {
      bounds: { x: number; y: number; width: number; height: number };
      workArea: { x: number; y: number; width: number; height: number };
    },
  ) => {
    mode: string;
    frame: boolean;
    fullscreen: boolean;
    floating: boolean;
    width: number;
    height: number;
    bounds: { x: number; y: number; width: number; height: number } | null;
  };
  sanitizeOverlayShapeRects: (
    winW: number,
    winH: number,
    rawRects: unknown,
  ) => Array<{ x: number; y: number; width: number; height: number }> | null;
};

const net = require(path.join(mainDir, 'net.cjs')) as {
  isAllowedAiUrl: (rawUrl: string) => boolean;
  isTrustedLocalUrl: (url: string) => boolean;
  isChatModelId: (id: string) => boolean;
  extractLocalPort: (rawUrl: string) => number | null;
};

const jaDict = require(path.join(mainDir, 'jaDict.cjs')) as {
  hepburnRomajiToHiragana: (raw: string) => string;
};

const webSearch = require(path.join(mainDir, 'webSearch.cjs')) as {
  decodeWebEntities: (raw: string) => string;
  safeWebDomain: (urlStr: string, fallback?: string) => string;
  formatShortPubDate: (raw: string) => string;
  extractReadableTextFromHtml: (
    html: string,
    queryWords?: string[],
  ) => { title: string; text: string } | null;
};

const sttWorker = require(path.join(mainDir, 'sttWorker.cjs')) as {
  normalizeSttChannel: (channel: unknown) => string;
};

describe('electron/main/windowSpec.cjs', () => {
  it('validates save keys and rejects traversal characters', () => {
    expect(windowSpec.sanitizeSaveKey('profile_1-abc')).toBe('profile_1-abc.json');
    expect(() => windowSpec.sanitizeSaveKey('../secret')).toThrow('Invalid save key');
    expect(() => windowSpec.sanitizeSaveKey('foo/bar')).toThrow('Invalid save key');
    expect(() => windowSpec.sanitizeSaveKey('')).toThrow('Invalid save key');
  });

  it('parses resolutions and clamps minimum size', () => {
    expect(windowSpec.parseResolution('1920x1080')).toEqual({ width: 1920, height: 1080 });
    expect(windowSpec.parseResolution('640x360')).toEqual({ width: 960, height: 540 });
    expect(windowSpec.parseResolution('bad')).toEqual({ width: 1280, height: 720 });
  });

  it('resolves fullscreen, borderless, borderless_fit floating, and switch_windowed specs', () => {
    const display = {
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    };

    const fs = windowSpec.resolveWindowSpec({ displayMode: 'fullscreen' }, display);
    expect(fs).toMatchObject({
      mode: 'fullscreen',
      fullscreen: true,
      floating: false,
      frame: false,
    });

    const bl = windowSpec.resolveWindowSpec({ displayMode: 'borderless' }, display);
    expect(bl).toMatchObject({
      mode: 'borderless',
      fullscreen: false,
      floating: false,
      bounds: display.bounds,
    });

    const fit = windowSpec.resolveWindowSpec(
      {
        displayMode: 'fullscreen',
        width: 1280,
        height: 720,
        smallInterface: '4:3',
        smallInterfaceBehavior: 'borderless_fit',
      },
      display,
    );
    expect(fit.mode).toBe('borderless');
    expect(fit.floating).toBe(true);
    expect(fit.width).toBe(960);
    expect(fit.height).toBe(720);

    const win = windowSpec.resolveWindowSpec(
      {
        displayMode: 'fullscreen',
        width: 1280,
        height: 720,
        smallInterface: '16:9',
        smallInterfaceBehavior: 'switch_windowed',
      },
      display,
    );
    expect(win.mode).toBe('windowed');
    expect(win.floating).toBe(false);
    expect(win.bounds).toBeNull();
  });

  it('clips overlay shape rects below y=48 and within window bounds', () => {
    expect(windowSpec.sanitizeOverlayShapeRects(800, 300, [])).toBeNull();
    expect(
      windowSpec.sanitizeOverlayShapeRects(800, 300, [
        { x: -10, y: 20, width: 120, height: 100 },
        { x: 750, y: 250, width: 100, height: 100 },
      ]),
    ).toEqual([
      { x: 0, y: 48, width: 110, height: 72 },
      { x: 750, y: 250, width: 50, height: 50 },
    ]);
  });
});

describe('electron/main/net.cjs', () => {
  it('checks allowed AI URLs, trusted local URLs, chat models, and local ports', () => {
    expect(net.isAllowedAiUrl('https://api.openai.com/v1')).toBe(true);
    expect(net.isAllowedAiUrl('http://127.0.0.1:11434')).toBe(true);
    expect(net.isAllowedAiUrl('http://localhost:1234/v1')).toBe(true);
    expect(net.isAllowedAiUrl('http://192.168.1.50:1234/v1')).toBe(true);
    expect(net.isAllowedAiUrl('http://macmini.local:8080/v1')).toBe(true);
    expect(net.isAllowedAiUrl('http://localhost.evil.com/v1')).toBe(false);
    expect(net.isAllowedAiUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(net.isAllowedAiUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(net.isAllowedAiUrl('https://metadata.google.internal/computeMetadata/v1')).toBe(false);
    expect(net.isAllowedAiUrl('https://0.0.0.0/v1')).toBe(false);
    expect(net.isAllowedAiUrl('http://example.com')).toBe(false);

    expect(net.isTrustedLocalUrl('file:///app/index.html')).toBe(true);
    expect(net.isTrustedLocalUrl('http://localhost:5173')).toBe(true);
    expect(net.isTrustedLocalUrl('http://127.0.0.1:5173/foo')).toBe(true);
    expect(net.isTrustedLocalUrl('http://[::1]:5173/')).toBe(true);
    expect(net.isTrustedLocalUrl('http://localhost.evil.com:5173')).toBe(false);
    expect(net.isTrustedLocalUrl('http://127.0.0.1.nip.io')).toBe(false);
    expect(net.isTrustedLocalUrl('https://evil.test')).toBe(false);

    expect(net.isChatModelId('qwen2.5:7b')).toBe(true);
    expect(net.isChatModelId('whisper-large-v3')).toBe(false);
    expect(net.isChatModelId('text-embedding-3-small')).toBe(false);

    expect(net.extractLocalPort('http://127.0.0.1:1234/v1')).toBe(1234);
    expect(net.extractLocalPort('http://localhost:11434')).toBe(11434);
    expect(net.extractLocalPort('https://example.com:443')).toBeNull();
  });

  it('blocks private, loopback, metadata, mapped-IPv6, and non-HTTP URLs in isPublicWebUrl', () => {
    const netFull = require(path.join(mainDir, 'net.cjs')) as {
      isPublicWebUrl: (rawUrl: string) => boolean;
    };
    expect(netFull.isPublicWebUrl('https://es.wikipedia.org/wiki/Jap%C3%B3n')).toBe(true);
    expect(netFull.isPublicWebUrl('http://93.184.216.34/')).toBe(true);
    expect(netFull.isPublicWebUrl('file:///etc/passwd')).toBe(false);
    expect(netFull.isPublicWebUrl('javascript:alert(1)')).toBe(false);
    expect(netFull.isPublicWebUrl('http://localhost:1234/v1/models')).toBe(false);
    expect(netFull.isPublicWebUrl('http://127.0.0.1:8080/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://10.0.0.1/admin')).toBe(false);
    expect(netFull.isPublicWebUrl('http://172.16.5.4/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://192.168.1.1/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://100.64.0.1/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://0.0.0.0/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://metadata.google.internal/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://router.local/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[::1]/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[fe80::1]/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[fd00::1]/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[::ffff:127.0.0.1]/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[::ffff:7f00:1]/')).toBe(false);
    expect(netFull.isPublicWebUrl('http://[::ffff:169.254.169.254]/')).toBe(false);
  });

  it('strips sensitive auth headers on cross-origin redirects, enforces validateRedirectUrl, and caps response bytes', async () => {
    const http = await import('node:http');
    const netFull = require(path.join(mainDir, 'net.cjs')) as {
      nativeUnlimitedRequest: (
        url: string,
        opts?: Record<string, unknown>,
      ) => Promise<{
        res: import('node:http').IncomingMessage;
        status: number;
        cleanup: () => void;
      }>;
      readNodeResponseBuffer: (
        res: import('node:http').IncomingMessage,
        opts?: { maxBytes?: number; truncateOnLimit?: boolean },
      ) => Promise<Buffer>;
    };

    let receivedHeaders: Record<string, string | string[] | undefined> = {};
    const targetServer = http.createServer((req, res) => {
      receivedHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('0123456789ABCDEF');
    });
    const redirectServer = http.createServer((req, res) => {
      const targetPort = (targetServer.address() as import('node:net').AddressInfo).port;
      if (req.url === '/hop') {
        res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/final` });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
    });

    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', resolve));
    try {
      const redirPort = (redirectServer.address() as import('node:net').AddressInfo).port;
      const { res, cleanup } = await netFull.nativeUnlimitedRequest(
        `http://127.0.0.1:${redirPort}/hop`,
        {
          headers: {
            Authorization: 'Bearer sk-secret',
            'X-Api-Key': 'key-123',
            Cookie: 'sid=abc',
            'X-Safe': 'keep-me',
          },
        },
      );
      const truncated = await netFull.readNodeResponseBuffer(res, {
        maxBytes: 6,
        truncateOnLimit: true,
      });
      cleanup();
      expect(truncated.toString('utf8')).toBe('012345');
      expect(receivedHeaders.authorization).toBeUndefined();
      expect(receivedHeaders['x-api-key']).toBeUndefined();
      expect(receivedHeaders.cookie).toBeUndefined();
      expect(receivedHeaders['x-safe']).toBe('keep-me');

      await expect(
        netFull.nativeUnlimitedRequest(`http://127.0.0.1:${redirPort}/hop`, {
          validateRedirectUrl: () => false,
        }),
      ).rejects.toThrow('Redirect URL blocked by policy');

      const { res: res2, cleanup: cleanup2 } = await netFull.nativeUnlimitedRequest(
        `http://127.0.0.1:${(targetServer.address() as import('node:net').AddressInfo).port}/big`,
      );
      await expect(
        netFull.readNodeResponseBuffer(res2, { maxBytes: 4 }),
      ).rejects.toThrow('Response exceeded maximum allowed size');
      cleanup2();
    } finally {
      targetServer.close();
      redirectServer.close();
    }
  });
});

describe('electron/main/apkgParser.cjs Zip-Bomb protection', () => {
  it('rejects archives whose uncompressed collection.anki21 exceeds maxUncompressedBytes', async () => {
    const JSZip = (await import('jszip')).default;
    const apkgParser = require(path.join(mainDir, 'apkgParser.cjs')) as {
      parseApkgBuffer: (
        buf: Buffer,
        fallbackName?: string,
        opts?: { maxUncompressedBytes?: number; maxNotes?: number },
      ) => Promise<unknown>;
    };
    const zip = new JSZip();
    zip.file('collection.anki21', Buffer.alloc(4096, 0x41));
    const archiveBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await expect(
      apkgParser.parseApkgBuffer(archiveBuf, 'Bomb', { maxUncompressedBytes: 512 }),
    ).rejects.toThrow(/excede el tamaño máximo permitido/);
  });
});

describe('electron/main/jaDict.cjs', () => {
  it('converts Hepburn romaji to hiragana including macrons, tch, geminates, and n/m', () => {
    expect(jaDict.hepburnRomajiToHiragana('Tōkyō')).toBe('とうきょう');
    expect(jaDict.hepburnRomajiToHiragana('matcha')).toBe('まっちゃ');
    expect(jaDict.hepburnRomajiToHiragana('gakkō')).toBe('がっこう');
    expect(jaDict.hepburnRomajiToHiragana('shimbun')).toBe('しんぶん');
    expect(jaDict.hepburnRomajiToHiragana('konnichiwa')).toBe('こんにちわ');
    expect(jaDict.hepburnRomajiToHiragana('123')).toBe('');
  });

  it('returns reading-only entries when translation is unchanged but reading exists', async () => {
    const jaDictFull = require(path.join(mainDir, 'jaDict.cjs')) as {
      lookupSingleJapaneseWord: (
        rawWord: string,
      ) => Promise<{ reading?: string; meaningEs: string } | null>;
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('translate.googleapis.com')) {
        return {
          ok: true,
          json: async () => [[['呉霧', '呉霧', null, null]]],
        } as Response;
      }
      if (url.includes('jisho.org')) {
        return {
          ok: true,
          json: async () => ({
            data: [{ japanese: [{ word: '呉霧', reading: 'くれぎり' }] }],
          }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    }) as typeof fetch;
    try {
      const entry = await jaDictFull.lookupSingleJapaneseWord('呉霧');
      expect(entry).toEqual({ reading: 'くれぎり', meaningEs: '' });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('electron/main/webSearch.cjs', () => {
  it('decodes entities, extracts safe domains, and formats publication dates', () => {
    expect(webSearch.decodeWebEntities('<![CDATA[<b>A &amp; B</b> &#39;C&#39;]]>')).toBe(
      "A & B 'C'",
    );
    expect(webSearch.safeWebDomain('https://www.example.com/path')).toBe('example.com');
    expect(webSearch.safeWebDomain('not-a-url', 'fallback')).toBe('fallback');
    expect(webSearch.formatShortPubDate('2026-03-15T12:00:00Z')).toBe('15 mar 2026');
    expect(webSearch.formatShortPubDate('invalid')).toBe('');
  });

  it('extracts readable paragraphs ranked by query words and rejects anti-bot challenges', () => {
    const html = `
      <html><head><title>Guía de Japón</title></head><body><article>
        <p>Este párrafo introductorio cuenta información general sobre viajes por tren en el país.</p>
        <p>No olvides revisar la política de privacidad y aceptar cookies antes de navegar.</p>
        <p>El shinkansen conecta Tokio y Kioto rápidamente con excelente puntualidad japonesa.</p>
      </article></body></html>
    `;
    const extracted = webSearch.extractReadableTextFromHtml(html, ['shinkansen', 'tokio']);
    expect(extracted?.title).toBe('Guía de Japón');
    expect(extracted?.text).toContain('shinkansen');
    expect(extracted?.text).not.toContain('cookies');

    const challengeHtml =
      '<html><head><title>Just a moment...</title></head><body>Checking your browser before accessing</body></html>';
    expect(webSearch.extractReadableTextFromHtml(challengeHtml, [])).toBeNull();
  });
});

describe('electron/main/sttWorker.cjs', () => {
  it('normalizes STT channels safely to known values', () => {
    expect(sttWorker.normalizeSttChannel('screen_sub')).toBe('screen_sub');
    expect(sttWorker.normalizeSttChannel('sys_ref')).toBe('sys_ref');
    expect(sttWorker.normalizeSttChannel('practice')).toBe('practice');
    expect(sttWorker.normalizeSttChannel('unknown')).toBe('mic');
  });
});

describe('electron/main/ipcHandlers.cjs safeStorage helpers', () => {
  const ipcHandlers = require(path.join(mainDir, 'ipcHandlers.cjs')) as {
    encryptSensitiveSave: (
      key: string,
      data: Record<string, unknown>,
      safeStorage: {
        isEncryptionAvailable: () => boolean;
        encryptString: (s: string) => Buffer;
        decryptString: (b: Buffer) => string;
      },
    ) => Record<string, unknown>;
    decryptSensitiveSave: (
      key: string,
      data: Record<string, unknown>,
      safeStorage: {
        isEncryptionAvailable: () => boolean;
        encryptString: (s: string) => Buffer;
        decryptString: (b: Buffer) => string;
      },
    ) => Record<string, unknown>;
  };

  it('encrypts ai_config.apiKey at rest and keeps legacy plaintext readable', () => {
    const mockSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`enc:${s}`, 'utf8'),
      decryptString: (b: Buffer) => b.toString('utf8').replace(/^enc:/, ''),
    };

    const written = ipcHandlers.encryptSensitiveSave(
      'ai_config',
      {
        provider: 'gemini',
        apiKey: 'AIza-secret',
        apiKeysByProvider: { gemini: 'AIza-secret', openrouter: 'sk-or-v1-abc' },
      },
      mockSafeStorage,
    );
    expect(written.apiKey).toBe('');
    expect(typeof written.apiKeyEncrypted).toBe('string');
    expect(written.apiKeysByProvider).toEqual({});
    expect(typeof written.apiKeysEncrypted).toBe('string');

    const readBack = ipcHandlers.decryptSensitiveSave('ai_config', written, mockSafeStorage);
    expect(readBack.apiKey).toBe('AIza-secret');
    expect(readBack.apiKeyEncrypted).toBeUndefined();
    expect(readBack.apiKeysByProvider).toEqual({
      gemini: 'AIza-secret',
      openrouter: 'sk-or-v1-abc',
    });
    expect(readBack.apiKeysEncrypted).toBeUndefined();

    // P0: si decryptString falla temporalmente, preservar apiKeyEncrypted y apiKeysEncrypted
    const failingSafeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(s, 'utf8'),
      decryptString: () => {
        throw new Error('keychain locked');
      },
    };
    const preserved = ipcHandlers.decryptSensitiveSave('ai_config', written, failingSafeStorage);
    expect(preserved.apiKeyEncrypted).toBe(written.apiKeyEncrypted);
    expect(preserved.apiKeysEncrypted).toBe(written.apiKeysEncrypted);

    const legacy = ipcHandlers.decryptSensitiveSave(
      'ai_config',
      { provider: 'gemini', apiKey: 'legacy-plain-key' },
      mockSafeStorage,
    );
    expect(legacy.apiKey).toBe('legacy-plain-key');

    const untouched = ipcHandlers.encryptSensitiveSave(
      'profiles',
      { apiKey: 'not-ai-config' },
      mockSafeStorage,
    );
    expect(untouched.apiKey).toBe('not-ai-config');

    // customProviders[].apiKey encryption + P0 preservation
    const withCustom = ipcHandlers.encryptSensitiveSave(
      'ai_config',
      {
        provider: 'custom',
        activeCustomProviderId: 'cerebras',
        customProviders: [
          {
            id: 'cerebras',
            name: 'Cerebras',
            baseUrl: 'https://api.cerebras.ai/v1',
            apiKey: 'csk-secret-99',
            models: [{ id: 'llama-3.3-70b' }],
          },
        ],
      },
      mockSafeStorage,
    );
    expect((withCustom.customProviders as Array<{ apiKey: string }>)[0].apiKey).toBe('');
    expect(typeof withCustom.customProviderKeysEncrypted).toBe('string');

    const restoredCustom = ipcHandlers.decryptSensitiveSave('ai_config', withCustom, mockSafeStorage);
    expect((restoredCustom.customProviders as Array<{ apiKey: string }>)[0].apiKey).toBe(
      'csk-secret-99',
    );
    expect(restoredCustom.customProviderKeysEncrypted).toBeUndefined();

    const preservedCustom = ipcHandlers.decryptSensitiveSave(
      'ai_config',
      withCustom,
      failingSafeStorage,
    );
    expect(preservedCustom.customProviderKeysEncrypted).toBe(withCustom.customProviderKeysEncrypted);
  });

  it('inspects custom ASR model folders including config.json architecture and format', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const ipc = require(path.join(mainDir, 'ipcHandlers.cjs')) as {
      inspectSttModelTarget: (rawPath: string) => {
        exists: boolean;
        isDirectory: boolean;
        format?: string;
        architecture?: string;
        hasModelFiles: boolean;
      };
    };

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumikoto-asr-'));
    try {
      const qwenDir = path.join(tmpRoot, 'mi_modelo');
      fs.mkdirSync(qwenDir);
      fs.writeFileSync(path.join(qwenDir, 'config.json'), JSON.stringify({ model_type: 'qwen3_asr' }));
      fs.writeFileSync(path.join(qwenDir, 'model.safetensors'), 'weights');
      const qwenInfo = ipc.inspectSttModelTarget(qwenDir);
      expect(qwenInfo.exists).toBe(true);
      expect(qwenInfo.isDirectory).toBe(true);
      expect(qwenInfo.format).toBe('transformers');
      expect(qwenInfo.architecture).toBe('qwen3_asr');
      expect(qwenInfo.hasModelFiles).toBe(true);

      const onnxDir = path.join(tmpRoot, 'parakeet_local');
      fs.mkdirSync(onnxDir);
      fs.writeFileSync(path.join(onnxDir, 'encoder.int8.onnx'), 'onnx-data');
      const onnxInfo = ipc.inspectSttModelTarget(onnxDir);
      expect(onnxInfo.format).toBe('onnx');
      expect(onnxInfo.hasModelFiles).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
