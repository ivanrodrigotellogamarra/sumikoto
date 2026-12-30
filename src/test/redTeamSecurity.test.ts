import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import {
  buildCardsFromRows,
  isSafeRegexPattern,
  parseDelimitedText,
  parseJsonDeck,
} from '../core/deckImporter';
import { buildWordGlossDictionary } from '../core/japaneseWordGloss';
import { GRAMMAR_POINTS } from '../data/grammarGuide';
import { findLiveDeckExamples } from '../features/grammar/grammarUtils';
import { createWebDevPlatformAdapter } from '../platform/webDevAdapter';
import type { StoragePort } from '../platform/ports';
import { createBackupService } from '../storage/backupService';
import { createDeckRepository } from '../storage/deckRepository';
import { createProfileRepository } from '../storage/profileRepository';
import { createStudyModesRepository } from '../storage/studyModesRepository';

const require = createRequire(import.meta.url);
const mainDir = path.resolve(process.cwd(), 'electron/main');

const windowSpec = require(path.join(mainDir, 'windowSpec.cjs')) as {
  sanitizeSaveKey: (key: unknown) => string;
};
const net = require(path.join(mainDir, 'net.cjs')) as {
  isAllowedAiUrl: (rawUrl: string) => boolean;
  isPublicWebUrl: (rawUrl: string) => boolean;
  isTrustedLocalUrl: (url: string) => boolean;
  nativeUnlimitedRequest: (
    url: string,
    opts?: Record<string, unknown>,
  ) => Promise<{ res: http.IncomingMessage; status: number; cleanup: () => void }>;
};
const ipcHandlers = require(path.join(mainDir, 'ipcHandlers.cjs')) as {
  sanitizeOutboundHeaders: (raw: unknown) => Record<string, string>;
};
const windowManager = require(path.join(mainDir, 'windowManager.cjs')) as {
  attachWindowSecurityGuards: (win: unknown) => void;
};
const sttWorker = require(path.join(mainDir, 'sttWorker.cjs')) as {
  createSttWorkerManager: (opts: {
    electronDir: string;
    getUserDataDir?: () => string;
    idPrefix?: string;
  }) => { resolveSttWorkerScript: () => string | null };
};
const apkgParser = require(path.join(mainDir, 'apkgParser.cjs')) as {
  parseApkgBuffer: (
    buf: Buffer,
    fallbackName?: string,
    opts?: { maxUncompressedBytes?: number; maxNotes?: number },
  ) => Promise<unknown>;
};

function createMemoryStorage(): { port: StoragePort; data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  const port: StoragePort = {
    read: async <T>(k: string) => (data.has(k) ? (data.get(k) as T) : null),
    write: async (k: string, v: unknown) => {
      data.set(k, v);
      return true;
    },
    readSync: <T>(k: string) => (data.has(k) ? (data.get(k) as T) : null),
    writeSync: (k: string, v: unknown) => {
      data.set(k, v);
      return true;
    },
  };
  return { port, data };
}

describe('Red Team Security Audit Suite', () => {
  it('RT-01: fallback STT worker copy includes modular electron/stt/*.py helpers', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sumikoto-rt-stt-'));
    try {
      // Simulate non-asar path where electronDir is a copied directory without app.asar.unpacked
      const fakeElectron = path.join(tmpRoot, 'app.asar', 'electron');
      const fakeStt = path.join(fakeElectron, 'stt');
      const userData = path.join(tmpRoot, 'userData');
      fs.mkdirSync(fakeStt, { recursive: true });
      fs.writeFileSync(path.join(fakeElectron, 'stt_worker.py'), 'from stt.adapters import X\n');
      for (const name of ['__init__.py', 'adapters.py', 'audio_dsp.py', 'text_filters.py', 'model_inspect.py']) {
        fs.writeFileSync(path.join(fakeStt, name), '# stub\n');
      }
      const mgr = sttWorker.createSttWorkerManager({
        electronDir: fakeElectron,
        getUserDataDir: () => userData,
      });
      const resolved = mgr.resolveSttWorkerScript();
      expect(resolved).toBe(path.join(userData, 'stt_worker.py'));
      expect(fs.existsSync(path.join(userData, 'stt_worker.py'))).toBe(true);
      for (const name of ['__init__.py', 'adapters.py', 'audio_dsp.py', 'text_filters.py', 'model_inspect.py']) {
        expect(fs.existsSync(path.join(userData, 'stt', name))).toBe(true);
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('RT-03: backupService blocks prototype pollution, unsafe media URLs, ReDoS regex, and oversized files', async () => {
    const mem = createMemoryStorage();
    const profiles = createProfileRepository(() => mem.port);
    const decks = createDeckRepository(() => mem.port);
    const studyModes = createStudyModesRepository(() => mem.port);
    const backup = createBackupService({ getStorage: () => mem.port, profiles, decks, studyModes });

    const hostileBackup =
      '{"format":"sumikoto-profile-backup","version":1,"profile":{"name":"Evil","__proto__":{"polluted":true},"learnedWords":["ok",123,null]},"customDecks":[{"id":"d1","name":"D1","sourceFormat":"json","createdAt":"2026-01-01","cards":[{"id":"c1","rank":1,"sourceGroup":"custom","kanji":"水","kana":"みず","commonKanji":true,"romajiHints":[],"meaningEs":"agua","category":"test","script":"hiragana","wordKind":"concrete","usualKana":false,"contextBeforeJa":"","contextAfterJa":"","contextEs":"","customImageDataUrl":"data:image/svg+xml;base64,PHN2Zz4=","customAudioDataUrl":"javascript:alert(1)","customSentenceAudioDataUrl":"https://evil.example/tracker.mp3"}],"grammarPoints":[{"id":"g1","category":"particulas_basicas","badge":"は","title":"T","summaryEs":"S","formula":[],"explanationEs":"E","examples":[],"deckMatchRegex":"(a+)+$"}]}]}';

    const res = await backup.importProfileBackup(hostileBackup);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(res.imported.learnedWords).toEqual(['ok']);

    const savedDecks = mem.data.get(`decks_${res.imported.id}`) as Array<{
      cards: Array<{
        customImageDataUrl?: string;
        customAudioDataUrl?: string;
        customSentenceAudioDataUrl?: string;
      }>;
      grammarPoints?: Array<{ deckMatchRegex: string }>;
    }>;
    expect(savedDecks[0].cards[0].customImageDataUrl).toBeUndefined();
    expect(savedDecks[0].cards[0].customAudioDataUrl).toBeUndefined();
    expect(savedDecks[0].cards[0].customSentenceAudioDataUrl).toBeUndefined();
    expect(savedDecks[0].grammarPoints?.[0].deckMatchRegex).toBe('は');

    await expect(backup.importProfileBackup('x'.repeat(26 * 1024 * 1024))).rejects.toThrow(
      /tamaño máximo/,
    );
  });

  it('RT-04: webDevAdapter.openExternal allows only https: URLs', async () => {
    const openUrl = vi.fn();
    const adapter = createWebDevPlatformAdapter({ openUrl });
    expect(await adapter.window.openExternal('https://example.com/docs')).toBe(true);
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(await adapter.window.openExternal('javascript:alert(1)')).toBe(false);
    expect(await adapter.window.openExternal('data:text/html,<script>alert(1)</script>')).toBe(
      false,
    );
    expect(await adapter.window.openExternal('file:///etc/passwd')).toBe(false);
    expect(await adapter.window.openExternal('http://insecure.example')).toBe(false);
    expect(openUrl).toHaveBeenCalledTimes(1);
  });

  it('RT-05: blocks ReDoS grammar patterns while keeping all built-in GRAMMAR_POINTS valid, strips script tags, and caps size', () => {
    for (const gp of GRAMMAR_POINTS) {
      expect(isSafeRegexPattern(gp.deckMatchRegex), `Built-in regex failed: ${gp.id} -> ${gp.deckMatchRegex}`).toBe(true);
    }
    expect(isSafeRegexPattern('(a+)+$')).toBe(false);
    expect(isSafeRegexPattern('([あ-ん]+)+$')).toBe(false);
    expect(isSafeRegexPattern('(a|aa)+')).toBe(false);
    expect(isSafeRegexPattern('(a+){2,}')).toBe(false);
    expect(isSafeRegexPattern('(?<=foo)bar')).toBe(false);
    expect(isSafeRegexPattern('(a)\\1')).toBe(false);
    expect(isSafeRegexPattern('a'.repeat(161))).toBe(false);

    const dict = buildWordGlossDictionary([], []);
    const maliciousPoint = {
      id: 'evil_redos',
      category: 'particulas_basicas' as const,
      badge: 'x',
      title: 'Evil',
      summaryEs: 'Evil',
      formula: [],
      explanationEs: 'Evil',
      examples: [],
      deckMatchRegex: '(a+)+$',
    };
    expect(
      findLiveDeckExamples(
        maliciousPoint,
        [
          {
            id: 'c1',
            rank: 1,
            sourceGroup: 'custom',
            kanji: 'a',
            kana: 'a',
            commonKanji: false,
            romajiHints: [],
            meaningEs: 'a',
            category: 't',
            script: 'hiragana',
            wordKind: 'concrete',
            usualKana: false,
            contextBeforeJa: '',
            contextAfterJa: '',
            contextEs: 'a',
            fullSentenceJa: 'a'.repeat(40) + '!',
          },
        ],
        dict,
      ),
    ).toEqual([]);

    const csv = parseDelimitedText('kanji,kana,meaningEs\n<script>alert(1)</script>猫,ねこ,Gato');
    const cards = buildCardsFromRows(csv.rows.slice(1), { kanji: 0, kana: 1, meaningEs: 2, sentenceJa: -1, sentenceEs: -1, category: -1, nuanceEs: -1, romaji: -1 }, 'xss');
    expect(cards[0].kanji).not.toContain('<script>');

    const sanitizedJson = parseJsonDeck(
      JSON.stringify({
        name: 'Safe',
        cards: [],
        grammarPoints: [maliciousPoint],
      }),
      'Fallback',
    );
    expect(sanitizedJson.grammarPoints?.[0].deckMatchRegex).toBe('x');

    expect(() => parseDelimitedText('a'.repeat(21 * 1024 * 1024))).toThrow(/tamaño máximo/);
    expect(() => parseJsonDeck('a'.repeat(21 * 1024 * 1024), 'Fallback')).toThrow(/tamaño máximo/);
  });

  it('RT-06: hardens sanitizeSaveKey, outbound headers, SSRF/IP encodings, file:// redirects, window guards, and corrupt APKG', async () => {
    for (const bad of [null, undefined, {}, '../secret', 'CON', 'nul', 'COM1', 'LPT9', 'a'.repeat(101), '']) {
      expect(() => windowSpec.sanitizeSaveKey(bad)).toThrow('Invalid save key');
    }
    expect(windowSpec.sanitizeSaveKey('profile_ok-1')).toBe('profile_ok-1.json');

    const cleanedHeaders = ipcHandlers.sanitizeOutboundHeaders({
      Authorization: 'Bearer ok',
      Host: 'evil.com',
      'Transfer-Encoding': 'chunked',
      'Content-Length': '999',
      Connection: 'keep-alive',
      'X-Injected': 'val\r\nEvil: 1',
      'X-Bad\r\nName': 'val',
      'X-NonStr': 123,
      'X-Keep': 'good',
    });
    expect(cleanedHeaders).toEqual({ Authorization: 'Bearer ok', 'X-Keep': 'good' });

    expect(net.isPublicWebUrl('http://2130706433/')).toBe(false);
    expect(net.isPublicWebUrl('http://0x7f000001/')).toBe(false);
    expect(net.isAllowedAiUrl('https://[::ffff:169.254.169.254]/latest')).toBe(false);
    expect(net.isTrustedLocalUrl('http://localhost.attacker.com')).toBe(false);
    expect(net.isPublicWebUrl('file:///etc/passwd')).toBe(false);
    expect(net.isPublicWebUrl('javascript:alert(1)')).toBe(false);

    // Redirect to file:// must be rejected
    const redir = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'file:///etc/passwd' });
      res.end();
    });
    await new Promise<void>((resolve) => redir.listen(0, '127.0.0.1', resolve));
    try {
      const port = (redir.address() as import('node:net').AddressInfo).port;
      await expect(net.nativeUnlimitedRequest(`http://127.0.0.1:${port}/go`)).rejects.toThrow(
        'Redirect protocol blocked by policy',
      );
    } finally {
      redir.close();
    }

    // Window navigation guards
    const listeners = new Map<string, (ev: { preventDefault: () => void }, url: string) => void>();
    let capturedOpenHandler: (() => { action: string }) | null = null;
    windowManager.attachWindowSecurityGuards({
      webContents: {
        setWindowOpenHandler: (fn: () => { action: string }) => {
          capturedOpenHandler = fn;
        },
        on: (evt: string, fn: (ev: { preventDefault: () => void }, url: string) => void) => {
          listeners.set(evt, fn);
        },
      },
    });
    expect(capturedOpenHandler).not.toBeNull();
    expect((capturedOpenHandler as unknown as () => { action: string })()).toEqual({
      action: 'deny',
    });
    const evilEv = { preventDefault: vi.fn() };
    listeners.get('will-navigate')?.(evilEv, 'https://evil.test');
    expect(evilEv.preventDefault).toHaveBeenCalledTimes(1);
    const spoofEv = { preventDefault: vi.fn() };
    listeners.get('will-redirect')?.(spoofEv, 'http://localhost.evil.com');
    expect(spoofEv.preventDefault).toHaveBeenCalledTimes(1);
    const localEv = { preventDefault: vi.fn() };
    listeners.get('will-navigate')?.(localEv, 'http://localhost:5173/');
    expect(localEv.preventDefault).not.toHaveBeenCalled();

    // Corrupt / missing-DB APKG
    await expect(apkgParser.parseApkgBuffer(Buffer.from('not-a-zip'))).rejects.toThrow();
    const emptyZip = new JSZip();
    emptyZip.file('readme.txt', 'empty');
    const emptyBuf = await emptyZip.generateAsync({ type: 'nodebuffer' });
    await expect(apkgParser.parseApkgBuffer(emptyBuf)).rejects.toThrow(/base de datos de Anki/);
  });
});
