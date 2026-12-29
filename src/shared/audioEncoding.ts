export function uint8ToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function int16ToBase64(samples: Int16Array): string {
  return uint8ToBase64(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
}
