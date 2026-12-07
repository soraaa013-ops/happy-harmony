// Wire layouts ported from slopus/happy (MIT); see THIRD_PARTY_NOTICES.md.
import nacl from 'tweetnacl';
import { hmac } from '@noble/hashes/hmac';
import { sha512 } from '@noble/hashes/sha512';
import { gcm } from '@noble/ciphers/aes';
const enc = new TextEncoder(), dec = new TextDecoder();
export function concat(...parts) {
  const bytes = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
export function b64(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x4000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x4000));
  }
  return btoa(binary);
}
export function unb64(text) {
  const normalized = text.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw Error('无效的 Base64 数据');
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}
export const b64url = bytes => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function random(n) {
  if (globalThis.crypto?.getRandomValues) return globalThis.crypto.getRandomValues(new Uint8Array(n));
  if (globalThis.HarmonyRandom?.randomBase64) return unb64(globalThis.HarmonyRandom.randomBase64(n));
  throw Error('当前运行环境不支持安全随机数，无法连接真实账户');
}
export function parseSecret(input) {
  // Prefer a valid 32-byte base64url key, including keys containing a dash.
  try { const raw = unb64(input); if (raw.length === 32) return raw; } catch {}
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const text = input.toUpperCase().replace(/[\s-]/g, '').replace(/0/g, 'O').replace(/1/g, 'I').replace(/8/g, 'B').replace(/9/g, 'G');
  if (text.length !== 52 || [...text].some(c => !alphabet.includes(c))) throw Error('请输入 Happy 的 32 字节账户恢复密钥');
  let bits = 0, value = 0; const result = [];
  for (const c of text) { value = (value << 5) | alphabet.indexOf(c); bits += 5; if (bits >= 8) { bits -= 8; result.push((value >>> bits) & 255); } }
  return Uint8Array.from(result);
}
export function deriveKey(secret, usage, path) {
  let state = hmac(sha512, enc.encode(`${usage} Master Seed`), secret);
  for (const index of path) state = hmac(sha512, state.slice(32), concat(new Uint8Array([0]), enc.encode(index)));
  return state.slice(0, 32);
}
export const boxFromSeed = seed => nacl.box.keyPair.fromSecretKey(sha512(seed).slice(0, 32));
export function sealBox(bytes, publicKey) {
  const pair = nacl.box.keyPair.fromSecretKey(random(32)), nonce = random(24);
  return concat(pair.publicKey, nonce, nacl.box(bytes, nonce, publicKey, pair.secretKey));
}
export function openBox(bundle, secretKey) {
  if (bundle.length < 72) throw Error('加密数据过短');
  const result = nacl.box.open(bundle.slice(56), bundle.slice(32, 56), bundle.slice(0, 32), secretKey);
  if (!result) throw Error('解密失败：账户或密钥不匹配');
  return result;
}
export function authChallenge(secret) {
  const pair = nacl.sign.keyPair.fromSeed(secret), challenge = random(32);
  return { publicKey: b64(pair.publicKey), challenge: b64(challenge), signature: b64(nacl.sign.detached(challenge, pair.secretKey)) };
}
export class AccountCrypto {
  constructor(secret) {
    if (secret.length !== 32) throw Error('账户密钥长度错误');
    this.secret = Uint8Array.from(secret);
    this.content = boxFromSeed(deriveKey(secret, 'Happy EnCoder', ['content']));
  }
  dataKey(wrapped) {
    if (!wrapped) return null; // original Happy CLI secretbox records
    const bytes = unb64(wrapped);
    if (bytes[0] !== 0) throw Error('尚不支持该会话密钥版本');
    const key = openBox(bytes.slice(1), this.content.secretKey);
    if (key.length !== 32) throw Error('会话密钥长度错误');
    return key;
  }
  encrypt(value, key) {
    const bytes = enc.encode(JSON.stringify(value));
    if (key) { const iv = random(12); return b64(concat(new Uint8Array([0]), iv, gcm(key, iv).encrypt(bytes))); }
    const nonce = random(24);
    return b64(concat(nonce, nacl.secretbox(bytes, nonce, this.secret)));
  }
  decrypt(text, key) {
    const bytes = unb64(text); let plain;
    if (key) {
      if (bytes.length < 29 || bytes[0] !== 0) throw Error('无效的 AES-GCM 消息版本');
      plain = gcm(key, bytes.slice(1, 13)).decrypt(bytes.slice(13));
    } else {
      plain = nacl.secretbox.open(bytes.slice(24), bytes.slice(0, 24), this.secret);
      if (!plain) throw Error('消息解密失败');
    }
    return JSON.parse(dec.decode(plain));
  }
  destroy() { this.secret.fill(0); this.content.secretKey.fill(0); }
}
