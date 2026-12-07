import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { AccountCrypto, b64url, sealBox, unb64 } from '../../client/src/crypto.js';

const digest = (text) => createHash('sha256').update(text).digest('hex');
const validKey = (key) => typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key);
const matches = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
export const secretKey = () => randomBytes(32).toString('base64url');
export const fingerprint = (pk) => digest(Buffer.from(pk));
export function privateFile(name, strict = true) {
  const fd = openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (
      !info.isFile() ||
      info.size > 2 * 1024 * 1024 || (process.getuid && info.uid !== process.getuid()) ||
      (strict && (info.mode & 0o077 || (process.getuid && info.uid !== process.getuid())))
    )
      throw Error('私密文件权限须为 0600 且属于当前用户');
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function cliPublicKey(home) {
  // Older Happy releases created access.key with the user's umask. The launcher puts it in a private directory.
  const record = JSON.parse(privateFile(path.join(home, 'access.key'), false));
  if (record.encryption?.publicKey) {
    const pk = unb64(record.encryption.publicKey);
    if (pk.length === 32) return pk;
  }
  if (!record.secret) throw Error('请先用手机完成 Happy CLI 配对');
  const account = new AccountCrypto(unb64(record.secret));
  try {
    return Uint8Array.from(account.content.publicKey);
  } finally {
    account.destroy();
  }
}
export function originOf(address) {
  const u = new URL(address);
  if (u.protocol !== 'https:' || u.origin !== address || u.username || u.password || address.length > 250)
    throw Error('须填写 HTTPS origin');
  return u.origin;
}
export function loadStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const state = statSync(dir);
  if (!state.isDirectory() || state.mode & 0o077 || (process.getuid && state.uid !== process.getuid()))
    throw Error('推送状态目录须属于当前用户，权限为 0700');
  const keyfile = path.join(dir, 'key'),
    dbfile = path.join(dir, 'devices.enc');
  try {
    writeFileSync(keyfile, randomBytes(32), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const key = privateFile(keyfile);
  let rows = [];
  try {
    const bytes = privateFile(dbfile),
      cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    rows = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return {
    read: () => rows,
    save(next) {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv);
      const data = Buffer.concat([cipher.update(JSON.stringify(next), 'utf8'), cipher.final()]);
      const tmp = path.join(dir, '.devices-' + randomBytes(12).toString('hex'));
      writeFileSync(tmp, Buffer.concat([iv, cipher.getAuthTag(), data]), { flag: 'wx', mode: 0o600 });
      renameSync(tmp, dbfile);
      rows = next;
    }
  };
}
export function enrollment(store, origin, pk, now = Date.now) {
  originOf(origin);
  const owner = fingerprint(pk);
  let ticket;
  function challenge() {
    ticket = { origin, nonce: secretKey(), expires: now() + 10 * 60 * 1000 };
    return 'happy-harmony-push:' + b64url(sealBox(Buffer.from(JSON.stringify(ticket)), pk));
  }
  function request(op, auth, body) {
    if (!validKey(auth)) return 401;
    const id = body.id;
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{16}$/.test(id)) return 400;
    if (op !== 'delete' && (typeof body.token !== 'string' || !/^[\x21-\x7e]{12,8192}$/.test(body.token)))
      return 400;
    const rows = store.read().filter((r) => r.until > now()),
      next = rows.filter((r) => r.id !== id),
      old = rows.find((r) => r.id === id);
    const lease = now() + 30 * 86400000;
    if (op === 'bind') {
      // Retry succeeds if the first response was lost, without reusing the ticket for another installation.
      if (!validKey(body.key)) return 400;
      if (
        old &&
        old.owner === owner &&
        matches(old.keyHash, digest(body.key)) &&
        matches(old.ticketHash, digest(auth))
      )
        return 200;
      if (!ticket || now() > ticket.expires || !matches(auth, ticket.nonce) || old) return 403;
      if (rows.length >= 64) return 409;
      store.save([
        ...next.filter((r) => r.token !== body.token),
        { id, keyHash: digest(body.key), ticketHash: digest(auth), owner, token: body.token, until: lease }
      ]);
      ticket = null;
      return 200;
    }
    if (
      (op !== 'refresh' && op !== 'delete') ||
      !old ||
      old.owner !== owner ||
      !matches(old.keyHash, digest(auth))
    )
      return 403;
    store.save(
      op === 'delete'
        ? next
        : [...next.filter((r) => r.token !== body.token), { ...old, token: body.token, until: lease }]
    );
    return 200;
  }
  return { challenge, request, owner };
}
