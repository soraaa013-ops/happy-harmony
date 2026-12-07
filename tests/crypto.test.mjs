import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, verify } from 'node:crypto';
import nacl from 'tweetnacl';
import { AccountCrypto, deriveKey, boxFromSeed, authChallenge, b64, unb64, b64url, parseSecret, concat, sealBox, openBox } from '../client/src/crypto.js';
const secret = Uint8Array.from({ length: 32 }, (_, i) => i);
test('derivation matches independent HMAC-SHA512 and libsodium seed derivation', () => {
  const root = createHmac('sha512', 'Happy EnCoder Master Seed').update(secret).digest();
  const child = createHmac('sha512', root.subarray(32)).update(Buffer.concat([Buffer.from([0]), Buffer.from('content')])).digest().subarray(0, 32);
  assert.deepEqual(Buffer.from(deriveKey(secret, 'Happy EnCoder', ['content'])), child);
  const pair = boxFromSeed(child);
  // X25519 PKCS8 is independently implemented by OpenSSL.
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), Buffer.from(pair.secretKey)]), format: 'der', type: 'pkcs8' });
  assert.deepEqual(Buffer.from(pair.publicKey), createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32));
});
test('Ed25519 challenge verifies with OpenSSL', () => {
  const data = authChallenge(secret);
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(unb64(data.publicKey))]), format: 'der', type: 'spki' });
  assert(verify(null, unb64(data.challenge), key, unb64(data.signature)));
});
test('AES-GCM messages interoperate with Node crypto and reject tampering', () => {
  const c = new AccountCrypto(secret), key = new Uint8Array(32).fill(37), value = { role: 'user', text: '你好，鸿蒙 👋' };
  const bytes = unb64(c.encrypt(value, key));
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.slice(1, 13)); decipher.setAuthTag(bytes.slice(-16));
  assert.deepEqual(JSON.parse(Buffer.concat([decipher.update(bytes.slice(13, -16)), decipher.final()]).toString()), value);
  const iv = Buffer.alloc(12, 7), cipher = createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(value)), encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  assert.deepEqual(c.decrypt(b64(concat(new Uint8Array([0]), iv, encrypted)), key), value);
  bytes[15] ^= 1; assert.throws(() => c.decrypt(b64(bytes), key));
});
test('key wrapping, legacy secretbox and malformed payload rejection', () => {
  const c = new AccountCrypto(secret), key = new Uint8Array(32).fill(29);
  const wrapped = b64(concat(new Uint8Array([0]), sealBox(key, c.content.publicKey)));
  assert.deepEqual(c.dataKey(wrapped), key);
  assert.deepEqual(c.decrypt(c.encrypt({ message: 'legacy' }, null), null), { message: 'legacy' });
  assert.throws(() => c.dataKey(b64(new Uint8Array([1, 2]))));
  assert.throws(() => openBox(new Uint8Array(12), key));
  const copy = Uint8Array.from(secret), account = new AccountCrypto(copy); copy.fill(0);
  assert.deepEqual(account.secret, secret); account.destroy(); assert(account.secret.every(x => x === 0));
});
test('recovery key parsing accepts base64url dashes and Happy base32 backup', () => {
  const dashed = new Uint8Array(32).fill(251); assert(b64url(dashed).includes('-'));
  assert.deepEqual(parseSecret(b64url(dashed)), dashed);
  assert.deepEqual(parseSecret('AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AAAAA-AA'), new Uint8Array(32));
  assert.throws(() => parseSecret('not a secret'));
});
test('large tool payloads round-trip without overflowing the JavaScript stack', () => {
  const account = new AccountCrypto(secret);
  const value = { patch: '新增一行代码\n'.repeat(30000) };
  assert.deepEqual(account.decrypt(account.encrypt(value, secret), secret), value);
});
