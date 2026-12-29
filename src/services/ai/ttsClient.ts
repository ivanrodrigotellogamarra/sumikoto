import type { AiConfig } from '../../types/app';
import { aiRequest } from './transport';

export function wrapPcm16ToWavDataUrl(pcmBase64: string, sampleRate = 24000): string {
  const pcmBytes = Uint8Array.from(atob(pcmBase64), (c) => c.charCodeAt(0));
  const dataSize = pcmBytes.length;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  wav.set(pcmBytes, 44);

  let binary = '';
  for (let i = 0; i < wav.length; i += 1) {
    binary += String.fromCharCode(wav[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Síntesis de voz neural (Gemini TTS / OpenAI TTS / Kokoro Local).
 * Si está en modo `native` o falla, devuelve `null` para usar `soundEngine.speakKana`.
 */
export async function synthesizeAiSpeech(config: AiConfig, textJa: string): Promise<string | null> {
  const cleanText = textJa.trim();
  if (!cleanText || config.voiceProvider === 'native') return null;

  try {
    if (config.voiceProvider === 'kokoro_local') {
      const base = (config.kokoroUrl || 'http://127.0.0.1:8880').replace(/\/+$/, '');
      const res = await aiRequest({
        url: `${base}/v1/audio/speech`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'kokoro',
          voice: 'jf_alpha',
          input: cleanText,
          speed: config.speechRate || 0.95,
        }),
        responseType: 'base64',
        timeoutMs: 0,
      });
      if (!res.ok || !res.base64) return null;
      return `data:${res.contentType || 'audio/mpeg'};base64,${res.base64}`;
    }

    if (config.voiceProvider === 'gemini_tts') {
      const key = config.apiKey.trim();
      if (config.provider !== 'gemini' || !key) return null;
      const res = await aiRequest({
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(key)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: cleanText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: config.voiceName || 'Kore' },
              },
            },
          },
        }),
        timeoutMs: 0,
      });
      if (!res.ok || !res.text) return null;
      const json = JSON.parse(res.text) as {
        candidates?: {
          content?: {
            parts?: { inlineData?: { data?: string; mimeType?: string } }[];
          };
        }[];
      };
      const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inline?.data) return null;
      if (inline.mimeType?.includes('wav')) {
        return `data:audio/wav;base64,${inline.data}`;
      }
      return wrapPcm16ToWavDataUrl(inline.data, 24000);
    }

    if (config.voiceProvider === 'openai_tts') {
      const key = config.apiKey.trim();
      if (config.provider !== 'openai' || !key) return null;
      const res = await aiRequest({
        url: 'https://api.openai.com/v1/audio/speech',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          voice: config.voiceName || 'coral',
          input: cleanText,
          speed: config.speechRate || 0.95,
        }),
        responseType: 'base64',
        timeoutMs: 0,
      });
      if (!res.ok || !res.base64) return null;
      return `data:audio/mpeg;base64,${res.base64}`;
    }
  } catch {
    return null;
  }

  return null;
}
