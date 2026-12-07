import { b64, b64url, random, unb64 } from './crypto.js';

export function nativeAgentTransport({origin, path, method = 'GET', bearer, body, headers = {}, responseType, oauthEndpoint}) {
  const id = b64url(random(12));
  const binary = body instanceof Uint8Array;
  const content = body == null ? undefined : binary ? b64(body) : (oauthEndpoint || Object.entries(headers).some(([k,v]) => k.toLowerCase()==='content-type' && v.startsWith('application/x-www-form-urlencoded'))) ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(Error('Agent 请求超时')), 80000);
    function finish(error, result) {
      clearTimeout(timer);
      window.removeEventListener('harmony-agent-response', receive);
      if (error) reject(error); else resolve(result);
    }
    function receive(event) {
      if (event.detail?.id !== id) return;
      try {
        if (event.detail.error) throw Error(event.detail.error);
        const {status, body} = event.detail.result;
        const bytes = unb64(body);
        if (status < 200 || status >= 300) {
          const error = Error('Agent 返回 HTTP ' + status);
          error.status = status;
          try { error.code = JSON.parse(new TextDecoder().decode(bytes)).code; } catch {}
          throw error;
        }
        finish(null, responseType === 'bytes' ? bytes : bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : null);
      } catch (e) { finish(e); }
    }
    window.addEventListener('harmony-agent-response', receive);
    try {
      window.HarmonyRandom.agentRequest(id, JSON.stringify({origin, path, method, bearer,
        headers: {...(content === undefined ? {} : {'Content-Type': binary ? 'application/octet-stream' : 'application/json'}), ...headers},
        content, binary, oauthEndpoint}));
    } catch (e) { finish(e); }
  });
}

export function nativeAuthForm(origin, url, fields) {
  const fixed = (origin === 'https://auth.happy.engineering' && url === origin + '/token') ||
    (origin === 'https://api.happy-clusters.com' && (url === origin + '/token' || url === origin + '/revoke'));
  return nativeAgentTransport({origin, path:fixed ? new URL(url).pathname : '/v0/authentication', method:'POST', oauthEndpoint:fixed ? undefined : url,
    headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:new URLSearchParams(fields).toString()});
}
