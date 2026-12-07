import nacl from 'tweetnacl';
import { b64url, concat, deriveKey, random } from './crypto.js';

const maxBytes = 10 * 1024 * 1024;
const transferTimeout = 120000;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
function keyFor(client, session) {
  return deriveKey(session.key || client.crypto.secret, 'Happy Blobs', [session.key ? 'session' : 'master']);
}

function ensureActive(signal) {
  if (signal.aborted) throw Error('附件传输已取消');
}

async function withTransfer(signal, operation) {
  if (signal?.aborted) throw Error('附件传输已取消');
  const controller = new AbortController();
  let fail, timedOut = false;
  const aborted = new Promise((_, reject) => { fail = reject; });
  function cancel() {
    fail(Error(timedOut ? '附件传输超时，请重试' : '附件传输已取消'));
    controller.abort();
  }
  const timer = setTimeout(() => { timedOut = true; cancel(); }, transferTimeout);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await Promise.race([operation(controller.signal), aborted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

function discard(stream) {
  if (stream) void stream.cancel().catch(() => {});
}

async function transfer(client, target, method, body, signal) {
  ensureActive(signal);
  const url = new URL(target, client.server);
  const local = url.origin === client.server;
  if ((!local && url.protocol !== 'https:') || url.username || url.password) throw Error('附件地址无效');
  const headers = {};
  if (local && method !== 'POST') headers.Authorization = 'Bearer ' + client.token;
  if (method === 'PUT') headers['Content-Type'] = 'application/octet-stream';
  const res = await client.fetcher(url.href, {
    method, headers, body, signal, credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer'
  });
  if (!res.ok || signal.aborted) {
    discard(res.body);
    ensureActive(signal);
    throw Error('附件传输失败，HTTP ' + res.status);
  }
  return res;
}

async function boundedDownload(res, signal) {
  const declared = Number(res.headers.get('content-length'));
  if (declared > maxBytes) { discard(res.body); throw Error('附件过大'); }
  if (!res.body?.getReader) throw Error('当前设备无法流式读取附件');
  const reader = res.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  let used = 0;
  let bytes = new Uint8Array(0);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    ensureActive(signal);
    while (true) {
      const { done, value } = await reader.read();
      ensureActive(signal);
      if (done) break;
      if (value.length > maxBytes - used) throw Error('附件过大');
      const size = used + value.length;
      if (size > bytes.length) {
        // A stream may omit Content-Length or deliver decompressed bytes. Grow one bounded buffer.
        const expanded = new Uint8Array(Math.min(maxBytes, Math.max(size, bytes.length * 2, 4096)));
        expanded.set(bytes.subarray(0, used));
        bytes = expanded;
      }
      bytes.set(value, used);
      used = size;
    }
    if (used < 40) throw Error('附件长度无效');
    return bytes.subarray(0, used);
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export async function preparePicture(client, id, file, signal) {
  if (!imageTypes.has(file.type)) throw Error('请选择 JPEG、PNG、GIF 或 WebP 图片');
  if (!file.size || file.size + 40 > maxBytes) throw Error('图片加密后需在 10 MB 以内');
  const session = client.session(id);
  if (!session.active) throw Error('会话已离线');
  return withTransfer(signal, async active => {
    const plain = new Uint8Array(await file.arrayBuffer());
    ensureActive(active);
    if (plain.length !== file.size) throw Error('图片长度已改变，请重新选择');
    const nonce = random(24);
    const cipher = concat(nonce, nacl.secretbox(plain, nonce, keyFor(client, session)));
    const upload = await client.request('/v1/sessions/' + encodeURIComponent(id) + '/attachments/request-upload', {
      method: 'POST', body: { filename: file.name, size: cipher.length }, signal: active
    });
    ensureActive(active);
    if (!upload.ref || !upload.uploadUrl || !['PUT','POST'].includes(upload.method)) throw Error('服务器未返回可用的上传地址');
    let body = cipher;
    if (upload.method === 'POST') {
      body = new FormData();
      for (const [field, value] of Object.entries(upload.formFields || {})) body.append(field, value);
      body.append('file', new Blob([cipher]), file.name);
    }
    const res = await transfer(client, upload.uploadUrl, upload.method, body, active);
    discard(res.body);
    ensureActive(active);
    const eventId = b64url(random(18));
    const ev = { t: 'file', ref: upload.ref, name: file.name, size: file.size, mimeType: file.type };
    const record = { role: 'session', content: { type: 'session', data: { role: 'user', id: eventId, time: Date.now(), ev } } };
    return { localId: eventId, content: client.crypto.encrypt(record, session.key) };
  });
}

export function fileEvent(record) {
  const event = record?.content?.data?.ev || record?.content?.ev;
  return event?.t === 'file' && typeof event.ref === 'string' ? event : null;
}

export async function readPicture(client, id, ev, signal) {
  const session = client.session(id);
  return withTransfer(signal, async active => {
    const { downloadUrl } = await client.request('/v1/sessions/' + encodeURIComponent(id) + '/attachments/request-download', {
      method: 'POST', body: { ref: ev.ref }, signal: active
    });
    ensureActive(active);
    if (!downloadUrl) throw Error('服务器没有返回图片地址');
    const res = await transfer(client, downloadUrl, 'GET', undefined, active);
    const bytes = await boundedDownload(res, active);
    ensureActive(active);
    const plain = nacl.secretbox.open(bytes.subarray(24), bytes.subarray(0, 24), keyFor(client, session));
    if (!plain) throw Error('图片校验失败');
    return new Blob([plain], { type: imageTypes.has(ev.mimeType) ? ev.mimeType : 'application/octet-stream' });
  });
}
