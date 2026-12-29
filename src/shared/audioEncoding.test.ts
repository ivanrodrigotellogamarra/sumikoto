import { describe, expect, it } from 'vitest';
import { int16ToBase64, uint8ToBase64 } from './audioEncoding';

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

describe('audioEncoding', () => {
  it('encodes empty, ASCII, and binary Uint8Array values', () => {
    expect(uint8ToBase64(new Uint8Array())).toBe('');
    expect(uint8ToBase64(new TextEncoder().encode('SUMIKOTO'))).toBe(btoa('SUMIKOTO'));

    const binary = new Uint8Array([0, 1, 127, 128, 254, 255]);
    expect(base64ToUint8(uint8ToBase64(binary))).toEqual(binary);
  });

  it('handles arrays larger than the 32KB chunk boundary', () => {
    const big = new Uint8Array(0x8000 * 2 + 123);
    for (let i = 0; i < big.length; i += 1) {
      big[i] = i % 256;
    }
    expect(base64ToUint8(uint8ToBase64(big))).toEqual(big);
  });

  it('encodes Int16Array including sliced views with non-zero byteOffset', () => {
    const full = new Int16Array([100, -32768, 0, 32767, -1234, 5678]);
    const slice = full.subarray(1, 5);
    expect(slice.byteOffset).toBe(2);

    const decoded = base64ToUint8(int16ToBase64(slice));
    const reinterpreted = new Int16Array(
      decoded.buffer,
      decoded.byteOffset,
      decoded.byteLength / 2,
    );
    expect(Array.from(reinterpreted)).toEqual([-32768, 0, 32767, -1234]);
  });
});
