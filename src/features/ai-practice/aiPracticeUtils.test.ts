import { describe, expect, it } from 'vitest';
import {
  buildLocalBaseUrl,
  downsampleFloat32ToInt16,
  estimateSessionRemainingSec,
  extractPortFromUrl,
  formatAudioCountdown,
  getEstimatedChunkSecAt1x,
  hasLumaChanged,
  isTextOverlapVideoEcho,
  joinDictatedText,
  normalizeVideoEchoText,
  recordSessionChunkDuration,
  sanitizeTextForSpeech,
  shortModelLabel,
  trackFromProvider,
  type ReadAloudSessionState,
} from './aiPracticeUtils';

describe('joinDictatedText & shortModelLabel', () => {
  it('joins dictated chunks with or without space around Japanese punctuation', () => {
    expect(joinDictatedText('', 'hola')).toBe('hola');
    expect(joinDictatedText('hola', '')).toBe('hola');
    expect(joinDictatedText('hola', 'mundo')).toBe('hola mundo');
    expect(joinDictatedText('こんにちは。', '元気ですか')).toBe('こんにちは。元気ですか');
  });

  it('shortens model IDs to their leaf name and truncates long labels', () => {
    expect(shortModelLabel('   ')).toBe('Modelo');
    expect(shortModelLabel('google/gemini-2.5-flash')).toBe('gemini-2.5-flash');
    expect(shortModelLabel('org/super-very-long-model-identifier-v3')).toBe('super-very-long-mod…');
  });
});

describe('hasLumaChanged', () => {
  it('handles nulls, mismatched lengths, and threshold comparisons', () => {
    const a = new Uint8Array([10, 10, 10, 10]);
    const b = new Uint8Array([15, 15, 15, 15]);
    const c = new Uint8Array([30, 30, 30, 30]);

    expect(hasLumaChanged(a, null)).toBe(false);
    expect(hasLumaChanged(null, a)).toBe(true);
    expect(hasLumaChanged(new Uint8Array([10]), a)).toBe(true);
    expect(hasLumaChanged(a, b, 11)).toBe(false);
    expect(hasLumaChanged(a, c, 11)).toBe(true);
  });
});

describe('sanitizeTextForSpeech & formatAudioCountdown', () => {
  it('strips markdown headings, bullets, rules, and formatting markers', () => {
    const raw = '# Título\n---\n- *Hola* __mundo__ `agua`';
    expect(sanitizeTextForSpeech(raw)).toBe('Título\nHola mundo agua');
  });

  it('normalizes elapsed video timestamps misread as night clock times', () => {
    expect(sanitizeTextForSpeech('Ocurrió a las 00:12 de la noche.')).toBe(
      'Ocurrió al segundo 12.',
    );
    expect(sanitizeTextForSpeech('Mira el tramo 00:05–00:30.')).toBe(
      'Mira el tramo del segundo 5 al segundo 30.',
    );
  });

  it('formats audio countdown durations cleanly', () => {
    expect(formatAudioCountdown(5)).toBe('0:05');
    expect(formatAudioCountdown(125)).toBe('2:05');
    expect(formatAudioCountdown(3665)).toBe('1h 01m 05s');
    expect(formatAudioCountdown(-10)).toBe('0:00');
    expect(formatAudioCountdown(Number.NaN)).toBe('0:00');
  });
});

describe('read-aloud duration calibration', () => {
  function makeSession(): ReadAloudSessionState {
    return {
      msgId: 'm1',
      segments: [
        { text: 'こんにちは世界', lang: 'ja' },
        { text: 'Hola mundo esto es una prueba larga', lang: 'es' },
      ],
      weights: [7, 35],
      prefixChars: [0, 7],
      totalChars: 42,
      totalWords: 8,
      currentIdx: 0,
      measuredSecAt1x: [null, null],
      calSecEs: 0,
      calCharsEs: 0,
      calSecJa: 0,
      calCharsJa: 0,
      lastSegFrac: 0,
      isLiveStream: false,
    };
  }

  it('estimates, records calibration per language, and scales remaining time by rate', () => {
    const sess = makeSession();
    const initialJa = getEstimatedChunkSecAt1x(sess, 0);
    expect(initialJa).toBeGreaterThan(0.4);

    recordSessionChunkDuration(sess, 0, 2.8);
    expect(getEstimatedChunkSecAt1x(sess, 0)).toBeCloseTo(2.8);

    const rem1x = estimateSessionRemainingSec(sess, 0, 0.5, 1.0);
    const rem2x = estimateSessionRemainingSec(sess, 0, 0.5, 2.0);
    expect(rem2x).toBeCloseTo(rem1x / 2);
  });
});

describe('provider & URL helpers', () => {
  it('maps providers to setup tracks and extracts/builds local URLs', () => {
    expect(trackFromProvider('gemini')).toBe('gemini');
    expect(trackFromProvider('ollama')).toBe('local');
    expect(trackFromProvider('lmstudio')).toBe('local');
    expect(trackFromProvider('openai')).toBe('other');

    expect(extractPortFromUrl('http://127.0.0.1:1234/v1', '11434')).toBe('1234');
    expect(extractPortFromUrl('not-a-url', '11434')).toBe('11434');
    expect(buildLocalBaseUrl('lmstudio', '9999')).toBe('http://127.0.0.1:9999/v1');
    expect(buildLocalBaseUrl('ollama', '')).toBe('http://127.0.0.1:11434');
  });
});

describe('downsampleFloat32ToInt16', () => {
  it('clamps samples at the same rate and downsamples 48kHz to 16kHz', () => {
    const same = downsampleFloat32ToInt16(new Float32Array([-2, 0, 2]), 16000, 16000);
    expect(Array.from(same)).toEqual([-32768, 0, 32767]);

    const input = new Float32Array([0.5, 0.5, 0.5, 0, 0, 0]);
    const down = downsampleFloat32ToInt16(input, 48000, 16000);
    expect(down.length).toBe(2);
    expect(down[0]).toBeGreaterThan(15000);
    expect(down[1]).toBe(0);
  });
});

describe('video echo detection', () => {
  it('normalizes katakana to hiragana and strips punctuation', () => {
    expect(normalizeVideoEchoText('アニメ！テスト')).toBe('あにめてすと');
  });

  it('detects exact, substring, bigram overlap, joined tail entries, and ignores expired entries', () => {
    const now = Date.now();
    expect(isTextOverlapVideoEcho('今日はいい天気', [{ text: '今日はいい天気', at: now }])).toBe(
      true,
    );
    expect(isTextOverlapVideoEcho('天気', [{ text: '今日はいい天気だ', at: now }])).toBe(true);
    expect(isTextOverlapVideoEcho('今日はいい', [{ text: '今日はいい天気です', at: now }])).toBe(
      true,
    );
    expect(
      isTextOverlapVideoEcho('今日は元気', [
        { text: '今日は', at: now },
        { text: '元気です', at: now },
      ]),
    ).toBe(true);
    expect(
      isTextOverlapVideoEcho('今日はいい天気', [{ text: '今日はいい天気', at: now - 20_000 }]),
    ).toBe(false);
    expect(isTextOverlapVideoEcho('猫が好き', [{ text: '雨が降る', at: now }])).toBe(false);
  });
});
