import { io } from 'socket.io-client';
import { AccountCrypto, authChallenge, b64, b64url, unb64, random, boxFromSeed, openBox, sealBox, concat } from './crypto.js';
export function serverOrigin(input) {
  const u = new URL(input);
  if (u.username || u.password || u.search || u.hash || u.pathname !== '/') throw Error('请输入服务器根地址，不要包含路径、账户或参数');
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))) throw Error('真实服务器必须使用 HTTPS；HTTP 仅允许本机测试');
  return u.origin;
}
export function terminalPublicKey(url) {
  const match = /^happy:\/\/terminal\?([A-Za-z0-9_-]{43}=?)$/.exec(String(url).trim());
  if (!match) throw Error('请扫描 Happy CLI 的终端二维码，或输入 happy://terminal? 开头的完整链接');
  const publicKey = unb64(match[1]);
  if (publicKey.length !== 32 || b64url(publicKey) !== match[1].replace(/=$/, '')) throw Error('终端公钥无效');
  return publicKey;
}
function formatted(value) {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}
function toolText(name, args) {
  return ['工具 · ' + (name || '工具调用'), formatted(args)].filter(Boolean).join('\n');
}
function blockText(block) {
  if (block?.type === 'text') return block.text;
  if (block?.type === 'tool_use') return toolText(block.name, block.input);
  if (block?.type === 'tool_result') return formatted(block.content);
  return formatted(block);
}
export function classicRecord(record) {
  if (record?.role !== 'session') return record;
  return record.content?.data?.ev ? record.content.data : record.content;
}
export function messageText(record) {
  const envelope = classicRecord(record);
  if (envelope !== record && envelope?.ev) return messageText(envelope);
  const ev = record?.ev;
  if (ev?.t === 'tool-call-start') return toolText(ev.name || ev.title, ev.args);
  if (ev?.t === 'tool-call-end') return ['工具已结束', formatted(ev.output ?? ev.result)].filter(Boolean).join('\n');
  if (record?.ev?.t === 'turn-start') return '正在处理…';
  if (record?.ev?.t === 'turn-end') return record.ev.status === 'completed' ? '本轮已完成' : `本轮结束：${record.ev.status || '未知状态'}`;
  if (record?.ev?.t === 'text' || record?.ev?.t === 'service') return record.ev.text;
  if (typeof record?.content?.text === 'string') return record.content.text;
  const data = record?.content?.data;
  if (record?.content?.type === 'event' && data?.type === 'ready') return '等待下一条消息';
  if (data?.type === 'tool-call') return toolText(data.name, data.input);
  if (data?.type === 'tool-call-result') return ['工具结果', formatted(data.output?.content ?? data.output)].filter(Boolean).join('\n');
  if (data?.type === 'exec_command_end') return ['命令已结束', data.output || data.aggregated_output, data.stderr || data.error].filter(Boolean).join('\n');
  if (typeof data?.message === 'string') return data.message;
  if (typeof data?.text === 'string') return data.text;
  const blocks = data?.message?.content;
  if (Array.isArray(blocks)) return blocks.map(blockText).join('\n');
  return JSON.stringify(record, null, 2); // unknown events remain inspectable
}
// Attribute protocol text blocks individually. A Claude assistant record can also contain tools.
export function classicMessageParts(record) {
  const rec = classicRecord(record);
  const { content, ev } = rec || {};
  const data = content?.data;
  const text = messageText(record);
  const role = rec?.role ?? rec?.data?.role;
  const model = role === 'agent' || role === 'assistant';
  if (!model || content?.type === 'event') return [{ text, generated: false }];
  if (ev) return [{ text, generated: ev.t === 'text' && !ev.thinking && typeof ev.text === 'string' && !!ev.text.trim() }];
  if (Array.isArray(data?.message?.content)) {
    const assistant = (!data.type || data.type === 'assistant') && (!data.message.role || data.message.role === 'assistant');
    return data.message.content.map(block => ({
      text: blockText(block), generated: assistant && block?.type === 'text' && typeof block.text === 'string' && !!block.text.trim()
    }));
  }
  const plain = (!content?.type || content.type === 'text') && typeof content?.text === 'string';
  const providerText = (!data?.role || ['agent', 'assistant'].includes(data.role)) &&
    ['message', 'agent_message', 'agent-message', 'text'].includes(data?.type) &&
    (typeof data.message === 'string' || typeof data.text === 'string');
  return [{ text, generated: (plain || providerText) && !!text.trim() }];
}
// A batch with an image contains two independent relay records.
function deliveryParts({message,attachment}) {
  const text={localId:message.localId,content:message.content};
  return attachment ? [attachment,text] : [text];
}

export function confirmedParts(delivery,rows,history=false) {
  if(!Array.isArray(rows))return [];
  return deliveryParts(delivery).filter(part=>rows.some(row=>{
    if(typeof row?.id!=='string' || !row.id || !Number.isSafeInteger(row.seq) || row.seq<1)return false;
    const exact=row.content?.t==='encrypted' && row.content.c===part.content;
    if(row.localId!=null && row.localId!==part.localId)return false;
    // Some relays omit localId from reads. The exact authenticated ciphertext
    // (including its fresh nonce) can identify this submission in that session.
    return (history || row.content!=null) ? exact : row.localId===part.localId;
  })).map(part=>part.localId);
}

export class HappyClient {
  constructor(server, { fetcher = globalThis.fetch.bind(globalThis), socketFactory = io, onUpdate = () => {}, onStatus = () => {} } = {}) {
    this.server = serverOrigin(server); this.fetcher = fetcher; this.socketFactory = socketFactory;
    this.onUpdate = onUpdate; this.onStatus = onStatus; this.sessions = new Map(); this.closed = false; this.requests = new Set();
  }
  async request(path, { method = 'GET', body, authenticated = true, signal } = {}) {
    if (this.closed) throw Error('连接已关闭');
    if (signal?.aborted) throw Error('请求已取消');
    const token = this.token, abort = new AbortController(), timeout = setTimeout(() => abort.abort(), 15000);
    const cancel=()=>abort.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    this.requests.add(abort);
    try {
      const response = await this.fetcher(this.server + path, { method, signal: abort.signal, redirect: 'error', credentials: 'omit', headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(authenticated && this.token ? { Authorization: `Bearer ${this.token}` } : {})
      }, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (!response.ok) throw Object.assign(Error(`Happy 服务返回 HTTP ${response.status}`),{status:response.status,path});
      const result=await response.json();
      if(this.closed || (authenticated && token!==this.token))throw Error('账户连接已改变');
      if(abort.signal.aborted) throw Error('请求已取消');
      return result;
    } catch(error) {
      if(this.closed) throw Error('账户连接已改变');
      if(signal?.aborted) throw Error('请求已取消');
      if(abort.signal.aborted) throw Error('连接服务器超时');
      throw error;
    } finally { signal?.removeEventListener('abort',cancel); clearTimeout(timeout); this.requests.delete(abort); }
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
    const snapshot = new Map(), cursors = new Set();
    let cursor;
    do {
      const page = await this.request('/v2/sessions?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      if (!Array.isArray(page.sessions)) throw Error('会话列表格式不受支持');
      for (const session of page.sessions) {
        if (!session || typeof session.id !== 'string' || !session.id) throw Error('会话标识无效');
        let item;
        try {
          const key = this.crypto.dataKey(session.dataEncryptionKey);
          item = { ...session, key, metadata: this.crypto.decrypt(session.metadata, key), agentState: session.agentState ? this.crypto.decrypt(session.agentState, key) : {} };
        } catch { item = { ...session, metadata: { name: '无法解密的会话' }, agentState:{}, locked: true }; }
        snapshot.set(session.id,item);
      }
      if (!page.hasNext) break;
      cursor = page.nextCursor;
      if (typeof cursor !== 'string' || !cursor || cursors.has(cursor)) throw Error('会话列表分页没有前进');
      cursors.add(cursor);
    } while (cursor);
    // Only publish a complete list, including removals and newly unreadable sessions.
    this.sessions = snapshot;
    return [...snapshot.values()];
  }
  session(id) { const s = this.sessions.get(id); if (!s || s.locked) throw Error('请先同步并解密会话'); return s; }
  async messagePage(id, cursor, backwards = false) {
    const session = this.session(id);
    const direction = backwards ? 'before_seq' : 'after_seq';
    const page = await this.request('/v3/sessions/'+encodeURIComponent(id)+'/messages?'+direction+'='+cursor+'&limit=100');
    if (!Array.isArray(page.messages)) throw Error('消息分页格式无效');
    const messages = page.messages.map(m => {
      if (!m || typeof m.id !== 'string' || !Number.isSafeInteger(m.seq) || m.seq<1 ||
          (backwards ? m.seq>=cursor : m.seq<=cursor)) throw Error('消息分页没有前进');
      let record;
      try { if (m.content?.t !== 'encrypted') throw Error(); record = this.crypto.decrypt(m.content.c, session.key); }
      catch { record = { role: 'system', content: { text: '[无法解密或不支持的消息]' } }; }
      return { ...m, record };
    }).sort((a,b)=>a.seq-b.seq);
    if (page.hasMore && !messages.length) throw Error('消息分页没有前进');
    return {messages,hasMore:!!page.hasMore};
  }
  async messages(id, afterSeq = 0) {
    const messages = [];
    let cursor = afterSeq;
    for (;;) {
      const page = await this.messagePage(id,cursor);
      messages.push(...page.messages);
      if (!page.hasMore) return messages;
      cursor = page.messages[page.messages.length-1].seq;
    }
  }
  prepareMessage(id, text, options = {}) {
    const session = this.session(id);
    if (!text.trim()) throw Error('消息不能为空');
    if (!session.active) throw Error('会话当前离线，请先恢复会话');
    const localId = b64url(random(18));
    const meta = { sentFrom: 'harmony' };
    for (const name of ['model', 'effort', 'permissionMode']) {
      if (typeof options[name] === 'string' && options[name]) meta[name] = options[name];
    }
    if (options.source === 'voice') meta.source = 'voice';
    const record = { role: 'user', content: { type: 'text', text }, meta };
    return { sessionId: id, localId, record, content: this.crypto.encrypt(record, session.key) };
  }
  sendDelivery(delivery) {
    const id=delivery.message.sessionId;
    this.session(id);
    return this.request('/v3/sessions/'+encodeURIComponent(id)+'/messages',{method:'POST',body:{messages:deliveryParts(delivery)}});
  }
  sendPrepared(message) {return this.sendDelivery({message});}
  async rpc(id, method, params) {
    return this.encryptedRpc(id, this.session(id).key, method, params);
  }
  async encryptedRpc(id, key, method, params) {
    if (!this.socket?.connected) throw Error('实时连接未建立');
    const answer = await this.socket.timeout(50000).emitWithAck('rpc-call', { method: `${id}:${method}`, params: this.crypto.encrypt(params, key) });
    if (!answer?.ok) throw Error(answer?.error || '电脑没有确认操作');
    return answer.result ? this.crypto.decrypt(answer.result, key) : null;
  }
  async linkTerminal(url) {
    const publicKey = terminalPublicKey(url);
    const state = await this.request('/v1/auth/request/status?publicKey=' + encodeURIComponent(b64(publicKey)));
    if (state.status !== 'pending') throw Error('终端配对请求已失效或已处理，请检查终端登录状态和两端的 Happy 后端地址');
    const plain = state.supportsV2 ? concat(new Uint8Array([0]), this.crypto.content.publicKey) : this.crypto.secret;
    const response = await this.request('/v1/auth/response', { method: 'POST', body: { publicKey: b64(publicKey), response: b64(sealBox(plain, publicKey)) } });
    if (response.success === false) throw Error('服务器未接受终端配对，请在电脑上重新发起登录');
    return response;
  }
  close() { this.closed = true; for(const controller of this.requests)controller.abort(); this.requests.clear(); this.socket?.disconnect(); this.crypto?.destroy(); for (const s of this.sessions.values()) s.key?.fill(0); this.sessions.clear(); this.token = null; }
}
