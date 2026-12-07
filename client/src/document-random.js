// lib0 uses this for Yjs client IDs. ArkWeb can also draw bytes through
// the system random-number bridge when Web Crypto isn't available.
import { random } from './crypto.js';
export const subtle = globalThis.crypto?.subtle;
export function getRandomValues(array) {
  if (globalThis.crypto?.getRandomValues) return globalThis.crypto.getRandomValues(array);
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  for (let i = 0; i < bytes.length; i += 256) bytes.set(random(Math.min(256, bytes.length - i)), i);
  return array;
}
