import { rcp } from '@kit.RemoteCommunicationKit';
import { url, util } from '@kit.ArkTS';

interface AgentRequest {
  origin: string;
  path: string;
  method: string;
  bearer: string;
  headers: Record<string, string>;
  content?: string;
  binary: boolean;
  oauthEndpoint?: string;
}

interface OAuthMethod {
  type: string;
  authorizationUrl: string;
  tokenUrl: string;
  refreshUrl?: string;
}
interface Discovery { methods?: OAuthMethod[]; }

const tokenEndpoints: Map<string, Set<string>> = new Map();
function rememberDiscovery(origin: string, bytes: Uint8Array): void {
  const approved = new Set<string>();
  const discovery = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(bytes)) as Discovery;
  for (const method of discovery.methods || []) {
    if (method.type !== 'oauth') continue;
    try {
      const authorization = new url.URL(method.authorizationUrl);
      if (authorization.protocol !== 'https:' || authorization.username || authorization.password) continue;
      for (const uri of [method.tokenUrl, method.refreshUrl || method.tokenUrl]) {
        const endpoint = new url.URL(uri);
        if (endpoint.origin === authorization.origin && !endpoint.username && !endpoint.password && !endpoint.hash) approved.add(endpoint.href);
      }
    } catch { continue; }
  }
  tokenEndpoints.set(origin, approved);
}

function cloudRoute(origin: string, path: string, method: string): boolean {
  if (origin === 'https://api.revenuecat.com') {
    return method === 'GET' && /^\/v1\/subscribers\/%24RCAnonymousID%3A[0-9a-f]{32}$/i.test(path);
  }
  if (origin === 'https://app.happy.engineering') {
    return (method === 'POST' && path === '/v1/bot-invites/redeem') ||
      (/^\/v1\/bot-guest\/sessions\/[a-zA-Z0-9_-]{1,128}\/messages$/.test(path) && ['GET','POST'].includes(method)) ||
      (/^\/v1\/bot-guest\/sessions\/[a-zA-Z0-9_-]{1,128}\/(report|block)$/.test(path) && method === 'POST');
  }
  if (origin === 'https://auth.happy.engineering') {
    return method === 'POST' && ['/token', '/v2/auth/email/start', '/v2/auth/email/verify', '/v2/auth/password', '/v2/auth/native'].includes(path);
  }
  if (origin !== 'https://api.happy-clusters.com') return false;
  if (method === 'GET') return ['/v1/me', '/v1/servers', '/v1/servers/availability'].includes(path);
  return method === 'POST' && (['/v1/session', '/v1/servers', '/v1/invites/preview', '/v1/invites/accept', '/token', '/revoke'].includes(path)
    || /^\/v1\/servers\/[a-zA-Z0-9_-]+\/token$/.test(path));
}

// Requests originate from the packaged page after pairing. TLS uses the system trust store.
export async function sendAgentRequest(serialized: string): Promise<string> {
  const data = JSON.parse(serialized) as AgentRequest;
  const base = new url.URL(data.origin);
  const target = new url.URL(data.path, data.origin);
  if (base.protocol !== 'https:' || base.origin !== data.origin || target.origin !== base.origin ||
      (!(data.path.startsWith('/v0/') && target.pathname.startsWith('/v0/')) && !cloudRoute(base.origin,target.pathname,data.method)) ||
      target.username || target.password || target.hash) throw new Error('无效的 Agent 地址');
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(data.method)) throw new Error('无效的请求方式');
  const discovery = target.pathname === '/v0/authentication' && data.method === 'GET';
  const headers: Record<string, string> = {};
  if (data.oauthEndpoint) {
    if (data.method !== 'POST' || data.bearer || !tokenEndpoints.get(base.origin)?.has(data.oauthEndpoint))
      throw new Error('授权端点未通过发现校验');
  } else if (data.bearer && !/[\r\n]/.test(data.bearer)) {
    headers.Authorization = 'Bearer ' + data.bearer;
  } else if (!discovery && !cloudRoute(base.origin,target.pathname,data.method)) throw new Error('授权凭据无效');
  const allowed = ['accept', 'content-type', 'if-match', 'if-none-match', 'idempotency-key', 'range', 'content-range'];
  for (const name of Object.keys(data.headers)) {
    if (!allowed.includes(name.toLowerCase()) || /[\r\n]/.test(data.headers[name])) throw new Error('不支持的请求标头');
    headers[name] = data.headers[name];
  }
  const codec = new util.Base64Helper();
  const request = new rcp.Request(data.oauthEndpoint || target.href);
  request.method = data.method;
  request.headers = headers;
  if (data.content !== undefined) {
    request.content = data.binary ? codec.decodeSync(data.content).buffer : data.content;
  }
  request.configuration = { transfer: { autoRedirect: false, timeout: {connectMs: 15000, transferMs: 60000} } };
  const session = rcp.createSession();
  const channelFile = data.method === 'GET' && /^\/v0\/messaging\/channels\/[^/]+\/files\/[a-f0-9]{64}$/.test(target.pathname);
  let length = 0;
  const blocks: ArrayBuffer[] = [];
  if (channelFile) {
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.Range || '');
    const limit = range ? Math.min(1048576, Math.max(65536, Number(range[2])-Number(range[1])+1)) : 8388608;
    request.destination = (block: ArrayBuffer): void => {
      if (block.byteLength > limit-length) {
        session.cancel(request);
        throw new Error('附件大小超出范围');
      }
      length += block.byteLength;
      blocks.push(block);
    };
  }
  try {
    const result = await session.fetch(request);
    const bytes = channelFile ? new Uint8Array(length) : new Uint8Array(result.body || new ArrayBuffer(0));
    let offset = 0;
    for (const block of blocks) {
      bytes.set(new Uint8Array(block), offset);
      offset += block.byteLength;
    }
    if (bytes.length > 16 * 1024 * 1024) throw new Error('响应超过 16 MB');
    if (discovery && !data.bearer && result.statusCode === 200) rememberDiscovery(base.origin, bytes);
    return JSON.stringify({ status: result.statusCode, body: codec.encodeToStringSync(bytes) });
  } finally {
    session.close();
  }
}
