import { io } from 'socket.io-client';
import { AccountCrypto, authChallenge, b64, b64url, unb64, random, boxFromSeed, openBox, sealBox, concat } from './crypto.js';
export function serverOrigin(input) {
  const u = new URL(input);
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') throw Error('请输入服务器根地址，不要包含路径、账户或参数');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) throw Error('真实服务器必须使用 HTTPS；HTTP 仅允许本机测试');
  return u.origin;
}
export function messageText(record) {
  if (record?.ev?.t === 'text' || record?.ev?.t === 'service') return record.ev.text;
  if (typeof record?.content?.text === 'string') return record.content.text;
  const data = record?.content?.data;
  if (typeof data?.message === 'string') return data.message;
  if (typeof data?.text === 'string') return data.text;
  const blocks = data?.message?.content;
  if (Array.isArray(blocks)) return blocks.filter(b => b.type === 'text').map(b => b.text).join('\n');
  return JSON.stringify(record, null, 2); // unknown events remain inspectable
}
export class HappyClient {
  constructor(server, { fetcher = globalThis.fetch, socketFactory = io, onUpdate = () => {}, onStatus = () => {} } = {}) {
    this.server = serverOrigin(server); this.fetcher = fetcher; this.socketFactory = socketFactory;
    this.onUpdate = onUpdate; this.onStatus = onStatus; this.sessions = new Map(); this.closed = false;
  }
  async request(path, { method = 'GET', body, authenticated = true } = {}) {
    if (this.closed) throw Error('连接已关闭');
    const abort = new AbortController(), timeout = setTimeout(() => abort.abort(), 15000);
    try {
      const response = await this.fetcher(this.server + path, { method, signal: abort.signal, redirect: 'error', credentials: 'omit', headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(authenticated && this.token ? { Authorization: `Bearer ${this.token}` } : {})
      }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) throw Error(`Happy 服务返回 HTTP ${response.status}`);
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  async restore(secret) {
    const { token } = await this.request('/v1/auth', { method: 'POST', body: authChallenge(secret), authenticated: false });
    this.login(token, secret);
  }
  login(token, secret) {
    if (typeof token !== 'string' || !token || secret.length !== 32 || this.closed) throw Error('账户登录结果无效');
    this.token = token; this.crypto = new AccountCrypto(secret); this.connect();
  }
  async createLink() {
    const pair = boxFromSeed(random(32));
    const poll = async () => {
      const state = await this.request('/v1/auth/account/request', { method: 'POST', body: { publicKey: b64(pair.publicKey) }, authenticated: false });
      if (state.state !== 'authorized') return false;
      const secret = openBox(unb64(state.response), pair.secretKey);
      this.login(state.token, secret); pair.secretKey.fill(0); return true;
    };
    await this.request('/v1/auth/account/request', { method: 'POST', body: { publicKey: b64(pair.publicKey) }, authenticated: false });
    return { url: 'happy:///account?' + b64url(pair.publicKey), poll, dispose: () => pair.secretKey.fill(0) };
  }
  connect() {
    this.socket?.disconnect();
    this.socket = this.socketFactory(this.server, { path: '/v1/updates', transports: ['websocket'], auth: { token: this.token, clientType: 'user-scoped' }, reconnection: true, reconnectionDelayMax: 5000, timeout: 15000 });
    this.socket.on('connect', () => { this.onStatus('实时连接已建立'); this.onUpdate(); });
    this.socket.on('disconnect', () => this.onStatus('连接断开，正在重连'));
    this.socket.on('connect_error', () => this.onStatus('实时连接失败，可手动刷新'));
    this.socket.on('update', () => this.onUpdate());
  }
  async listSessions() {
    let cursor, result = [];
    do {
      const page = await this.request('/v2/sessions?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      if (!Array.isArray(page.sessions)) throw Error('会话列表格式不受支持');
      for (const session of page.sessions) {
        try {
          const key = this.crypto.dataKey(session.dataEncryptionKey);
          const item = { ...session, key, metadata: this.crypto.decrypt(session.metadata, key), agentState: session.agentState ? this.crypto.decrypt(session.agentState, key) : {} };
          this.sessions.set(item.id, item); result.push(item);
        } catch { result.push({ ...session, metadata: { name: '无法解密的会话' }, locked: true }); }
      }
      const next = page.hasNext ? page.nextCursor : null;
      if (next && next === cursor) throw Error('服务器返回重复游标');
      cursor = next;
    } while (cursor);
    return result;
  }
  session(id) { const s = this.sessions.get(id); if (!s || s.locked) throw Error('请先同步并解密会话'); return s; }
  async messages(id, afterSeq = 0) {
    const session = this.session(id); let seq = afterSeq, messages = [];
    for (;;) {
      const page = await this.request(`/v3/sessions/${encodeURIComponent(id)}/messages?after_seq=${seq}&limit=100`);
      for (const m of page.messages || []) {
        let record;
        try { if (m.content?.t !== 'encrypted') throw Error(); record = this.crypto.decrypt(m.content.c, session.key); }
        catch { record = { role: 'system', content: { text: '[无法解密或不支持的消息]' } }; }
        messages.push({ ...m, record });
      }
      const next = Math.max(seq, ...(page.messages || []).map(m => m.seq));
      if (!page.hasMore) break;
      if (next <= seq) throw Error('消息分页没有前进');
      seq = next;
    }
    return messages;
  }
  prepareMessage(id, text) {
    const session = this.session(id);
    if (!text.trim()) throw Error('消息不能为空');
    if (!session.active) throw Error('会话当前离线；Demo 不会自动新建或恢复会话');
    const localId = b64url(random(18));
    const record = { role: 'user', content: { type: 'text', text }, meta: { sentFrom: 'harmony' } };
    return { sessionId: id, localId, record, content: this.crypto.encrypt(record, session.key) };
  }
  async sendPrepared(message) {
    this.session(message.sessionId);
    return this.request(`/v3/sessions/${encodeURIComponent(message.sessionId)}/messages`, { method: 'POST', body: { messages: [{ localId: message.localId, content: message.content }] } });
  }
  async rpc(id, method, params) {
    const s = this.session(id);
    if (!this.socket?.connected) throw Error('实时连接未建立');
    const answer = await this.socket.timeout(50000).emitWithAck('rpc-call', { method: `${id}:${method}`, params: this.crypto.encrypt(params, s.key) });
    if (!answer?.ok) throw Error(answer?.error || '电脑没有确认操作');
    return answer.result ? this.crypto.decrypt(answer.result, s.key) : null;
  }
  async linkTerminal(url) {
    const match = /^happy:\/\/terminal\?([A-Za-z0-9_-]+={0,2})$/.exec(url.trim());
    if (!match) throw Error('这里只接受 happy://terminal?… 链接；新 Agent 配对协议暂不支持');
    const publicKey = unb64(match[1]); if (publicKey.length !== 32) throw Error('终端公钥长度错误');
    const state = await this.request('/v1/auth/request/status?publicKey=' + encodeURIComponent(b64(publicKey)));
    if (state.status !== 'pending') throw Error('终端配对请求不存在或已经处理');
    const plain = state.supportsV2 ? concat(new Uint8Array([0]), this.crypto.content.publicKey) : this.crypto.secret;
    return this.request('/v1/auth/response', { method: 'POST', body: { publicKey: b64(publicKey), response: b64(sealBox(plain, publicKey)) } });
  }
  close() { this.closed = true; this.socket?.disconnect(); this.crypto?.destroy(); for (const s of this.sessions.values()) s.key?.fill(0); this.sessions.clear(); this.token = null; }
}
