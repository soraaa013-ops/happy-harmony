import { b64 } from './crypto.js';
import { operationId } from './agent-documents.js';
import { tailcatLiveResource } from './tailcat.js';

export function liveAddress(record) {
  if (
    typeof record?.url !== 'string' ||
    record.url.length > 4096 ||
    typeof record.networkId !== 'string' ||
    !record.networkId
  )
    throw Error('服务器未发布此作品的网络和地址');
  const url = new URL(record.url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('实时作品地址无效');
  if (url.protocol === 'https:')
    throw Error('此版本尚不支持作品隧道内的 HTTPS，无法预览此开发服务');
  return url;
}
export async function openLivePreview(
  agent,
  artifactId,
  version,
  alive = () => true,
  bridge = globalThis.HarmonyRandom,
  readTailcat = tailcatLiveResource
) {
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(artifactId) ||
    !Number.isSafeInteger(version.number) ||
    version.number < 1
  )
    throw Error('作品版本无效');
  if (!bridge?.liveOpen) throw Error('请在鸿蒙应用中打开实时预览');
  const pinned = liveAddress(version.live);
  const record = await agent.request('/v0/artifacts/' + encodeURIComponent(artifactId));
  const current = liveAddress(record.artifact?.live);
  if (
    record.artifact.id !== artifactId ||
    record.artifact.deletedAt ||
    current.origin !== pinned.origin ||
    record.artifact.live.networkId !== version.live.networkId
  )
    throw Error('作品发布地址已变更，请打开最新版本');
  const creds = agent.credentials;
  if (creds.origin) {
    const health = await agent.request('/v0/health');
    if (!health.capabilities?.webSocketTunnels) throw Error('该服务器未提供作品 WebSocket 隧道');
  } else if (!creds.address || !creds.port) throw Error('该连接尚不能打开作品隧道');
  if (!alive()) return;
  const id = operationId();
  let closed = false;
  const allowed = () => !closed && alive() && !agent.disposed;
  const close = () => {
    closed = true;
    window.removeEventListener('harmony-live', handle);
  };
  async function handle(event) {
    if (event.detail?.id !== id) return;
    if (event.detail.request === null) {
      close();
      return;
    }
    let key;
    try {
      const pair = JSON.parse(event.detail.request);
      if (!Array.isArray(pair) || pair.length !== 2 || !/^\d{1,12}$/.test(pair[0])) return;
      [key] = pair;
      const path = pair[1];
      if (
        !allowed() ||
        typeof path !== 'string' ||
        !path.startsWith('/') ||
        path.startsWith('//') ||
        /[\\\s]/.test(path) ||
        path.length > 8192 ||
        new URL(path, pinned).origin !== pinned.origin
      )
        throw Error();
      if (creds.origin) {
        const currentCreds = agent.credentials;
        bridge.liveRemote(
          id,
          key,
          JSON.stringify({
            origin: currentCreds.origin,
            artifact: artifactId,
            site: pinned.origin,
            bearer: currentCreds.deviceToken || currentCreds.oauth?.accessToken
          })
        );
        return;
      }
      const value = await readTailcat(creds, artifactId, pinned.origin, path);
      if (!allowed()) throw Error();
      if (!(value.bytes instanceof Uint8Array) || value.bytes.length > 8 * 1024 * 1024)
        throw Error();
      if (value.status >= 200 && value.status < 300) {
        for (let offset = 0; offset < value.bytes.length; offset += 262144)
          bridge.livePut(id, key, b64(value.bytes.subarray(offset, offset + 262144)));
      }
      bridge.liveFinish(id, key, value.status, value.mime);
    } catch {
      if (!closed && key) bridge.liveFinish(id, key, 502, 'text/plain');
    }
  }
  window.addEventListener('harmony-live', handle);
  try {
    bridge.liveOpen(id, version.title || '实时应用', pinned.pathname + pinned.search + pinned.hash);
  } catch (e) {
    close();
    throw e;
  }
}
