import qrCode from 'qrcode-generator';
import { HappyClient, messageText } from './happy-client.js';
import { parseSecret } from './crypto.js';
const $ = id => document.getElementById(id);
let client, demo = false, selected, sessions = [], generation = 0, interval, pairing, pairTimer, link, refreshing = false, refreshAgain = false, pending;
const histories = new Map();
function notice(text = '') { $('notice').textContent = text; $('notice').hidden = !text; }
function status(text) { $('connection').textContent = text; }
function node(tag, text, cls) { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; return el; }
function stopPairing() { clearTimeout(pairTimer); pairing = null; link?.dispose(); link = null; $('pairing').hidden = true; $('pair').disabled = false; }
function reset() {
  generation++; clearInterval(interval); stopPairing(); client?.close(); client = null;
  demo = false; selected = null; sessions = []; histories.clear(); pending = null; refreshing = false; refreshAgain = false;
  $('draft').value = ''; $('secret').value = ''; $('terminal').value = ''; $('messages').replaceChildren(); $('permissions').replaceChildren(); $('sessions').replaceChildren();
  $('workspace').classList.remove('chat-open'); $('login').hidden = false; $('workspace').hidden = true; $('badge').textContent = '未连接'; notice(); status('无需改动现有 Happy 后端');
}
function makeClient() {
  client?.close();
  const g = generation;
  client = new HappyClient($('server').value, { onStatus: text => { if (g === generation) status(text); }, onUpdate: () => { if (g === generation) void refresh(); } });
  return client;
}
function opened() {
  stopPairing(); $('secret').value = ''; $('login').hidden = true; $('workspace').hidden = false;
  $('badge').textContent = demo ? '离线演示' : '真实后端';
  $('terminal').disabled = demo; $('link-terminal').disabled = demo;
  status(demo ? '离线演示 · 所有内容均为本地模拟' : '正在同步 Happy 会话…');
  if (!demo) interval = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
}
function renderSessions() {
  $('count').textContent = sessions.length; $('sessions').replaceChildren();
  if (!sessions.length) $('sessions').append(node('p', '还没有会话。在电脑上运行 happy codex 或 happy claude 后刷新。', 'empty'));
  for (const s of sessions) {
    const b = node('button', '', 'session' + (selected?.id === s.id ? ' selected' : ''));
    b.append(node('span', s.locked ? '无法解密' : s.active ? '● 在线' : '○ 离线', 'state'), node('strong', s.metadata?.name || s.metadata?.summary?.text || s.metadata?.path?.split('/').pop() || s.id), node('small', s.metadata?.path || s.id));
    b.disabled = !!s.locked;
    b.onclick = () => { if (pending && selected?.id !== s.id) return notice('当前消息的投递结果未确认，请先重试或退出后重新同步。'); selected = s; $('workspace').classList.add('chat-open'); $('draft').value = ''; renderSessions(); renderChat(); if (!demo) void refresh(); };
    $('sessions').append(b);
  }
}
function renderChat() {
  $('title').textContent = selected?.metadata?.name || selected?.metadata?.summary?.text || selected?.metadata?.path || '选择一个会话';
  $('subtitle').textContent = selected ? (selected.active ? '在线 · ' : '离线 · ') + (selected.metadata?.path || selected.id) : '从电脑端启动 Happy 后，在这里继续。';
  $('draft').disabled = !selected?.active || !!pending;
  $('send').disabled = !selected?.active; $('send').textContent = pending ? '重试发送 ↑' : '发送 ↑';
  $('stop').disabled = !selected?.active || demo;
  const log = $('messages'), nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.replaceChildren();
  const rows = selected ? histories.get(selected.id) || [] : [];
  if (!rows.length) log.append(node('div', selected ? '等待消息。' : '选择会话，查看任务进展。', 'empty'));
  for (const m of rows) {
    const el = node('article', '', 'message ' + (m.record?.role === 'user' ? 'user' : 'agent'));
    el.append(node('small', m.record?.role === 'user' ? '你' : m.record?.role === 'system' ? '系统' : '助手'), node('pre', messageText(m.record))); log.append(el);
  }
  if (nearBottom) log.scrollTop = log.scrollHeight;
  $('permissions').replaceChildren();
  for (const [id, req] of Object.entries(selected?.agentState?.requests || {})) {
    const el = node('div', '', 'permission'); el.append(node('strong', '等待你的审批'), node('pre', `${req.tool || '工具请求'}\n${JSON.stringify(req.arguments || req, null, 2)}`));
    for (const [label, approved] of [['允许', true], ['拒绝', false]]) { const b = node('button', label); b.onclick = async () => { b.disabled = true; try { await client.rpc(selected.id, 'permission', { id, approved }); notice('已收到电脑端的操作确认'); await refresh(); } catch (e) { notice(e.message); } finally { b.disabled = false; } }; el.append(b); }
    $('permissions').append(el);
  }
}
async function refresh() {
  if (!client?.token || demo) return;
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true; const g = generation, c = client;
  try {
    const latest = await c.listSessions(); if (g !== generation) return;
    sessions = latest; selected = selected ? sessions.find(s => s.id === selected.id && !s.locked) : null;
    const currentId = selected?.id;
    if (currentId) {
      const old = histories.get(currentId) || [], seq = Math.max(0, ...old.map(m => m.seq || 0));
      const batch = await c.messages(currentId, seq); if (g !== generation) return;
      const map = new Map(old.map(m => [m.id, m])); for (const m of batch) map.set(m.id, m);
      histories.set(currentId, [...map.values()].sort((a, b) => a.seq - b.seq));
    }
    renderSessions(); renderChat();
  } catch (e) { if (g === generation) notice('同步失败：' + e.message); }
  finally { if (g === generation) { refreshing = false; if (refreshAgain) { refreshAgain = false; void refresh(); } } }
}
$('demo').onclick = () => {
  reset(); demo = true;
  sessions = [{ id: 'demo-codex', active: true, metadata: { name: '鸿蒙客户端 · 首次连接', path: '~/projects/happy-harmony' } }, { id: 'demo-claude', active: false, metadata: { name: '整理项目文档', path: '~/projects/notes' } }];
  histories.set('demo-codex', [{ id: 'welcome', seq: 1, record: { role: 'agent', content: { text: '这是离线演示。你可以查看会话和发送模拟消息；这里不会连接电脑或执行命令。\n\n连接真实账户后，会话和消息来自你现有的 Happy 后端。' } } }]);
  opened(); renderSessions(); renderChat();
};
$('restore').onclick = async () => {
  let secret;
  try { secret = parseSecret($('secret').value); } catch (e) { notice(e.message); return; }
  $('restore').disabled = true; notice();
  try { reset(); const c = makeClient(); await c.restore(secret); opened(); await refresh(); }
  catch (e) { client?.close(); notice(e.message); }
  finally { secret.fill(0); $('restore').disabled = false; }
};
$('pair').onclick = async () => {
  stopPairing(); notice(); $('pair').disabled = true; const g = ++generation;
  try {
    const c = makeClient(); link = await c.createLink(); if (g !== generation) return;
    const code = qrCode(0, 'M'); code.addData(link.url); code.make(); $('qr').innerHTML = code.createSvgTag({ scalable: true, margin: 4 }); $('pair-url').textContent = link.url; $('pairing').hidden = false;
    pairing = { generation: g, deadline: Date.now() + 300000 };
    const poll = async () => {
      if (!pairing || pairing.generation !== g) return;
      if (Date.now() > pairing.deadline) { stopPairing(); notice('配对已过期，请重新生成'); return; }
      try { const done = await link.poll(); if (g !== generation || !pairing) return; if (done) { opened(); await refresh(); return; } }
      catch (e) { if (g !== generation || !pairing) return; stopPairing(); notice('配对失败：' + e.message); return; }
      pairTimer = setTimeout(poll, 1500);
    }; pairTimer = setTimeout(poll, 1500);
  } catch (e) { if (g === generation) { stopPairing(); notice(e.message); } }
};
$('cancel-pair').onclick = () => { generation++; stopPairing(); client?.close(); };
$('logout').onclick = reset; $('refresh').onclick = () => demo ? notice('离线演示不连接服务器。') : refresh();
$('back').onclick = () => $('workspace').classList.remove('chat-open');
$('draft').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.repeat) return;
  if ((event.ctrlKey || event.metaKey) && !$('send').disabled) {
    event.preventDefault();
    $('composer').requestSubmit();
  }
});
$('composer').onsubmit = async event => {
  event.preventDefault(); notice(); if (!selected) return;
  const id = selected.id, text = $('draft').value.trim(), g = generation;
  if (!text && !pending) return;
  $('send').disabled = true;
  try {
    if (demo) { const rows = histories.get(id) || []; rows.push({ id: String(Date.now()), record: { role: 'user', content: { text } } }, { id: String(Date.now()) + 'r', record: { role: 'agent', content: { text: '【离线模拟回复】已收到：' + text + '\n真实连接模式下，这条消息会先加密再发送给 Happy。' } } }); histories.set(id, rows); $('draft').value = ''; renderChat(); return; }
    pending ||= client.prepareMessage(id, text);
    const c = client; await c.sendPrepared(pending); if (g !== generation) return;
    pending = null; $('draft').value = ''; $('send-status').textContent = '服务器已存储；等待电脑端处理'; await refresh();
  } catch (e) { if (g === generation) { notice(e.message + (pending ? '。投递状态未确认，点击重试会复用同一消息编号，避免重复。' : '')); renderChat(); } }
  finally { if (g === generation) $('send').disabled = !selected?.active; }
};
$('stop').onclick = async () => { if (!selected || demo) return; try { await client.rpc(selected.id, 'abort', { reason: 'User stopped from Harmony client' }); notice('电脑端已确认停止请求'); } catch (e) { notice(e.message); } };
$('link-terminal').onclick = async () => { $('link-terminal').disabled = true; try { await client.linkTerminal($('terminal').value); $('terminal').value = ''; notice('终端关联成功，请在电脑上启动会话后刷新'); } catch (e) { notice(e.message); } finally { $('link-terminal').disabled = demo; } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && client?.token) void refresh(); });
window.addEventListener('pagehide', () => { reset(); });
