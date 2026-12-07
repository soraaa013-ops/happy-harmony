import { messageText } from './happy-client.js';

const HAPPY_VOICE_AGENT = 'agent_6701k211syvvegba4kt7m68nxjmw';
const denialReasons = {
  voice_hard_limit_reached: '语音额度已用完',
  voice_conversation_limit_reached: '已达到语音通话次数上限',
  subscription_required: '此账户需要语音订阅'
};

export async function voiceGrant(client) {
  const grant = await client.request('/v1/voice/conversations', { method: 'POST', body: { agentId: HAPPY_VOICE_AGENT } });
  if (!grant?.allowed) throw Error(denialReasons[grant?.reason] || '服务器拒绝语音通话');
  if (!grant.conversationToken || !grant.elevenUserId) throw Error('服务器未返回完整的语音凭据');
  return { conversationToken: grant.conversationToken, userId: grant.elevenUserId };
}

export function voiceTools(client, current, permitted, optionsForSession) {
  return {
    async sendMessageToSession({ sessionId, message } = {}) {
      if (!current() || !permitted(sessionId) || typeof message !== 'string' || !message.trim()) return 'error (invalid session or message)';
      await client.sendPrepared(client.prepareMessage(sessionId, message, optionsForSession(sessionId)));
      return 'sent';
    },
    async processPermissionRequest({ requestId, decision } = {}) {
      if (!current() || typeof requestId !== 'string' || !['allow','deny'].includes(decision)) return 'error (invalid request)';
      const session = Array.from(client.sessions.values()).find(s => permitted(s.id) && Object.hasOwn(s.agentState?.requests || {}, requestId));
      if (!session) return 'error (permission request not found)';
      await client.rpc(session.id, 'permission', { id: requestId, approved: decision === 'allow', decision: decision === 'allow' ? 'approved' : 'denied' });
      return 'done';
    }
  };
}

export function mountVoice({ getClient, getSession, getHistory, messageOptions }) {
  const panel = document.createElement('details');
  panel.hidden = true;
  panel.innerHTML = `<summary>实时语音</summary>
    <p class="hint">通话会把麦克风声音、当前会话最近的消息与待审批请求发给 ElevenLabs。语音助手可按你的指令发送消息及处理审批。</p>
    <label>语音语言 <select data-id="language"><option value="">自动</option></select></label>
    <label>自定义公开 ElevenLabs Agent ID <input data-id="agent" placeholder="留空使用 Happy 语音服务" spellcheck="false"></label>
    <label><input data-id="all" type="checkbox"> 让语音助手访问本账户的其他在线会话</label>
    <button data-id="start">开始语音通话</button><button data-id="end" hidden>挂断</button>
    <button data-id="mute" hidden>静音</button><button data-id="usage">查询语音用量</button>
    <p data-id="state" role="status"></p><p data-id="transcript" aria-live="polite"></p>`;
  document.querySelector('#chat .chat-head').after(panel);
  const field = id => panel.querySelector('[data-id="' + id + '"]');
  // Provider codes supported by the upstream voice language menu.
  const languages = ['en','es','fr','de','it','pt-br','pt','ru','zh','ja','ko','ar','hi','nl',
    'sv','no','da','fi','pl','tr','vi','id','ms','uk','cs','hu','ro','bg','el','hr','sk'];
  const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['zh-CN'], { type: 'language' }) : null;
  for (const code of languages) field('language').add(new Option(names?.of(code) || code, code));
  let conversation, epoch = 0, sessionId, starting = false, muted = false, context, allowed, contextStamp;
  function buttons() {
    const busy = starting || !!conversation;
    field('start').hidden = busy;
    field('end').hidden = !busy;
    field('mute').hidden = !conversation;
    field('mute').textContent = muted ? '取消静音' : '静音';
    for (const name of ['language','agent','all']) field(name).disabled = busy;
  }
  function stop() {
    ++epoch;
    const c = conversation;
    conversation = null; context = null; allowed = null; starting = false; muted = false; contextStamp = null;
    buttons(); field('state').textContent = ''; field('transcript').textContent = '';
    if (c) void c.endSession().catch(() => {});
  }
  function updateContext() {
    if (!conversation || !allowed || !context) return;
    const rows = getHistory(context.id);
    const session = context.client.sessions.get(context.id);
    const pending = session?.agentState?.requests || {};
    const stamp = JSON.stringify([rows.at(-1)?.id, Object.keys(pending)]);
    if (stamp === contextStamp) return;
    contextStamp = stamp;
    const last = rows.at(-1);
    const text = last ? String(messageText(last.record) || '').slice(-2000) : '';
    conversation.sendContextualUpdate(JSON.stringify({ sessionId:context.id, latestMessage:text, pendingRequests:pending }).slice(0,12000));
  }
  field('usage').onclick = async () => {
    const c = getClient(), n = epoch;
    field('usage').disabled = true;
    try {
      const data = await c.request('/v1/voice/usage');
      if (c === getClient() && n === epoch) field('state').textContent =
        '已使用 ' + Math.round(data.usedSeconds / 60) + ' / ' + Math.round(data.limitSeconds / 60) + ' 分钟，共 ' + data.conversationCount + ' 次通话';
    } catch (e) { if (n === epoch) field('state').textContent = e.message; }
    finally { field('usage').disabled = false; }
  };
  field('end').onclick = stop;
  field('mute').onclick = () => {
    if (!conversation) return;
    muted = !muted;
    conversation.setMicMuted(muted); buttons();
  };
  field('start').onclick = async () => {
    if (starting || conversation) return;
    const c = getClient(), s = getSession();
    if (!s?.active || !c) return;
    const n = ++epoch;
    const current = () => n === epoch && c === getClient() && s.id === getSession()?.id;
    starting = true; buttons();
    field('state').textContent = '正在连接语音服务…';
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('当前 Web 运行环境无法访问麦克风');
      const custom = field('agent').value.trim();
      if (custom && !/^agent_[A-Za-z0-9_-]+$/.test(custom)) throw Error('请输入完整的公开 ElevenLabs Agent ID');
      const all = field('all').checked;
      const sessions = [...c.sessions.values()].filter(row => row.active && !row.locked && (all || row.id === s.id));
      const ids = new Set(sessions.map(row => row.id));
      const data = sessions.map(row => ({ sessionId:row.id, title:row.metadata?.name || row.metadata?.path,
        pendingRequests:row.agentState?.requests || {}, messages:getHistory(row.id).slice(-6).map(m => String(messageText(m.record)||'').slice(-700)) }));
      const grant = custom ? { agentId:custom } : await voiceGrant(c);
      if (!current()) return;
      const { Conversation } = await import('@elevenlabs/client');
      if (!current()) return;
      const language = field('language').value;
      const opened = await Conversation.startSession({
        ...grant, connectionType:'webrtc',
        dynamicVariables: { sessionId:s.id, initialConversationContext:JSON.stringify(data).slice(0,24000) },
        ...(language ? {overrides:{agent:{language}}} : {}),
        clientTools:voiceTools(c, current, id => ids.has(id), id => id === s.id ? messageOptions() : {}),
        onDisconnect: () => { if (current()) { stop(); field('state').textContent = '语音通话已结束'; } },
        onError: () => { if (current()) field('state').textContent = '语音服务连接异常'; },
        onModeChange: ({ mode }) => { if (current()) field('state').textContent = mode === 'speaking' ? '语音助手正在说话' : '正在聆听'; },
        onMessage: ({message,source}) => { if (current()) field('transcript').textContent = (source === 'user' ? '你：' : '语音助手：') + message; }
      });
      if (!current()) { await opened.endSession(); return; }
      conversation = opened; context = {client:c, id:s.id}; allowed = ids;
      field('state').textContent = '语音已连接'; updateContext();
    } catch (e) { if (current()) { stop(); field('state').textContent = '语音连接失败：' + e.message; } }
    finally { if (current()) { starting = false; buttons(); } }
  };
  function update() {
    const s = getSession();
    if (s?.id !== sessionId || !getClient() || !s?.active) {
      if (sessionId || starting || conversation) stop();
      sessionId = s?.id;
    }
    panel.hidden = !s?.active || !getClient();
    if (!panel.hidden) updateContext();
  }
  function reset() {
    stop(); sessionId = null; panel.open = false; panel.hidden = true;
    field('agent').value = ''; field('all').checked = false; field('language').value = '';
  }
  window.addEventListener('pagehide', reset);
  return { update, reset };
}
