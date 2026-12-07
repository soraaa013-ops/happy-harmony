import { announceReplies, classicReply, replyStatus, restoreLostFocus } from './accessibility.js';
import { mountSupportInfo } from './support-info.js';
import { localizeTemplate, t } from './locale.js';
import { mountSubscription } from './subscription.js';
import { mountMigration } from './migration-hub.js';
import { listenForShares, shareTarget } from './incoming-share.js';
import { mountSessionFiles } from './session-files.js';
import { mountClassicUi, sessionRow, sessionTitle } from './classic-ui.js';
import { mountMachines } from './machines-ui.js';
import { setupPrivacy } from './privacy.js';
import { mountShell } from './shell.js';
import { mountAccountHub } from './account-hub.js';
import { preparePicture, fileEvent, readPicture } from './attachments.js';
import { mountDeviceSettings } from './device-settings.js';
import { mountSuggestions } from './suggestions.js';
import { generatedLabel, messageActions, shareBody } from './message-actions.js';
import { messageBody } from './rich-message.js';
import { mountCallV3 } from './call-v3.js';
import { agentStore } from './agent-store.js';
import { tailcatTransport } from './tailcat.js';
import { agentTransport } from './agent-connection.js';
import { mountGuestChat } from './guest-chat.js';
import { mountAgentHub } from './agent-hub.js';
import { mountAgentWorkspace } from './agent-workspace.js';
import { nativeAgentTransport, nativeAuthForm } from './native-agent.js';
import { mountPhotoEditor } from './photo-editor.js';
import { draftsFor } from './drafts.js';
import { messageOptions as sessionMessageOptions } from './machines.js';
import { mountVoice } from './voice.js';
import qrCode from 'qrcode-generator';
import { HappyClient, confirmedParts, classicRecord, classicMessageParts, messageText, serverOrigin, terminalPublicKey } from './happy-client.js';
import { parseSecret, random, b64url, b64, sealBox } from './crypto.js';
localizeTemplate(document.querySelector('.app'));
const $ = id => document.getElementById(id);
let client, demo = false, selected, sessions = [], generation = 0, interval, pairing, pairTimer, link, refreshing = false, refreshAgain = false, pending;
const newReplies=replyStatus();
$('messages').after(newReplies);
const histories = new Map();
const earlierHistory = new Map();
const olderRequests = new Map();
let searchRevision = 0;
function mergeHistory(id,batch) {
  const rows=new Map((histories.get(id) || []).map(m=>[m.id,m]));
  for(const message of batch) rows.set(message.id,message);
  histories.set(id,[...rows.values()].sort((a,b)=>a.seq-b.seq));
  observeDelivery(id,batch,true);
}
async function loadEarlier(id) {
  if (!earlierHistory.get(id)) return;
  if (olderRequests.has(id)) return olderRequests.get(id);
  const c=client;
  const first=histories.get(id)?.[0];
  if (!first || !c) return;
  const request=c.messagePage(id,first.seq,true).then(page=>{
    if(c!==client || !earlierHistory.has(id)) return;
    mergeHistory(id,page.messages);
    earlierHistory.set(id,page.hasMore);
    if(selected?.id===id) { displayedCount=undefined; renderChat(); }
  }).finally(()=>{if(olderRequests.get(id)===request) olderRequests.delete(id);});
  olderRequests.set(id,request);
  return request;
}
const draftsInMemory=new Map(), sends=new Map(), draftPictures=new Map();
let displayedSession, displayedCount;
let syncFailures=0, syncError='', updateTimer;
const suggestions=mountSuggestions($('draft'),$('composer-suggestions'),()=>({client:demo ? null : client,session:selected}));
const deviceSettings = mountDeviceSettings($('device-settings'),{getClient:()=>demo?null:client,scan});
const photo = mountPhotoEditor($('picture'), $('photo-editor'), notice);
const filesPanel = mountSessionFiles($('session-files'));
const machines = mountMachines({ getClient: () => demo ? null : client, getSession: () => selected,
  notice, refresh, openSession: selectById });
const voice = mountVoice({getClient: () => demo ? null : client, getSession: () => selected,
  getHistory: id => histories.get(id) || [], messageOptions: id => sessionMessageOptions(client?.sessions.get(id))});
const calls = mountCallV3({getClient: () => demo ? null : client,
  getFocus: () => $('workspace').classList.contains('chat-open') ? selected : null,
  goHome: () => { $('workspace').classList.remove('chat-open'); calls.update(); },
  openSession: selectById, getSessions: () => sessions, getHistory: id => histories.get(id) || []});
const selectedPicture=()=>photo.file() || draftPictures.get(selected?.id);
const classic = mountClassicUi($, selectedPicture);
let sessionListStamp, permissionStamp;
const submittedApprovals = new Set();
let draftStore, draftTimer;
let disposeHub, preferences = {}, transfers = new AbortController();
const bridge = window.HarmonyRandom;
listenForShares();
shareTarget($('composer-share'), $('draft'), $('picture'));
const guest = mountGuestChat($('guest-hub'), bridge?.agentRequest ? nativeAgentTransport : agentTransport, agentStore(bridge,'guest'));
const agentHub = mountAgentHub($('agent-hub'), {
  scan: bridge?.scanTerminal ? () => scan($('first-terminal')) : undefined,
  ...agentStore(bridge), cloudStore: agentStore(bridge,true),
  authForm: bridge?.agentRequest ? nativeAuthForm : undefined,
  openExternal: bridge?.openExternal ? value => bridge.openExternal(value) : undefined,
  takeOAuthCallback: bridge?.takeOAuthCallback ? () => bridge.takeOAuthCallback() : undefined,
  transport: options => options.address ? tailcatTransport(options) : bridge?.agentRequest ? nativeAgentTransport(options) : agentTransport(options),
  mountWorkspace: mountAgentWorkspace
});
mountSubscription($('subscriptions'),{
  product:typeof HAPPY_HARMONY_IAP_PRODUCT_ID==='string' ? HAPPY_HARMONY_IAP_PRODUCT_ID : '',
  verifier:typeof HAPPY_HARMONY_IAP_VERIFIER_ORIGIN==='string' ? HAPPY_HARMONY_IAP_VERIFIER_ORIGIN : '',
  key:typeof HAPPY_HARMONY_REVENUECAT_WEB_KEY==='string' ? HAPPY_HARMONY_REVENUECAT_WEB_KEY : '',
  link:typeof HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK==='string' ? HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK : '',
  transport:bridge?.agentRequest?nativeAgentTransport:agentTransport,bridge
});
const migration=mountMigration($('migration'),{
  bridge,scan,getAccount:()=>!demo && !$('workspace').hidden ? client : null,getServer:()=>$('server').value,
  restore:async(server,secret)=>{
    $('server').value=server;
    await loginAction(()=>signIn(secret));
  },
  linkPhone:server=>{
    shell.go('connection');$('server').value=server;$('pair').click();$('pair').scrollIntoView({block:'center'});
  },
  linkDesktop:url=>url.startsWith('happy://direct?') ? agentHub.pair(url) :
    client?.crypto && !demo ? approveTerminal(client,url) : loginAction(()=>firstTerminal(url))
});
const shell=mountShell({openAccountTab: name=>disposeHub?.openTab(name), clearBackup:hideBackup});
setupPrivacy($('privacy-content'), {logoutPush:deviceSettings.logoutPush});
mountSupportInfo($('privacy-content'),typeof HAPPY_HARMONY_BUILD_VERSION==='string' ? HAPPY_HARMONY_BUILD_VERSION : '开发预览');
const previewUrls = new Set();
function clearPreviews() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls.clear();
}
function writeDraft(id,text,delivery) {
  draftsInMemory.set(id,{text,pending:delivery});
  if(!draftStore)return;
  try {draftStore.put(id,text,delivery);}
  catch {notice('设备未能保存草稿，关闭前请复制消息');}
}
function saveDraft() {
  clearTimeout(draftTimer);
  if(selected)writeDraft(selected.id,$('draft').value,pending);
}
const currentDelivery=id=>selected?.id===id ? pending : draftsInMemory.get(id)?.pending;
function observeDelivery(id,rows,history,expected) {
  const delivery=currentDelivery(id);
  if(!delivery || delivery.message.sessionId!==id || (expected && delivery.message.localId!==expected))return false;
  const found=confirmedParts(delivery,rows,history);
  if(!found.length)return false;
  const known=new Set(delivery.confirmed || []);
  const previous=known.size;
  found.forEach(key=>known.add(key));
  if(!known.has(delivery.message.localId) || (delivery.attachment && !known.has(delivery.attachment.localId))){
    if(previous!==known.size){
      delivery.confirmed=[...known];
      writeDraft(id,selected?.id===id ? $('draft').value : draftsInMemory.get(id)?.text || '',delivery);
    }
    return false;
  }
  writeDraft(id,'',null);draftPictures.delete(id);
  if(sends.get(id)?.delivery?.message.localId===delivery.message.localId)sends.delete(id);
  if(selected?.id===id){
    pending=null;$('picture').value='';photo.reset();$('draft').value='';
    $('send-status').textContent='服务器已存储；等待电脑端处理';
    if(delivery.error && $('notice').textContent===delivery.error)notice();
  }
  return true;
}
$('draft').oninput = () => {
  clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 250);
};
function selectById(id, focusChat = true) {
  const session = sessions.find(s => s.id === id);
  if (!session || session.locked) return;
  const changed=selected?.id!==id;
  if (changed) {
    if(selected && !pending && photo.file())draftPictures.set(selected.id,photo.file());
    saveDraft(); suggestions.reset();
    let saved;
    try { saved = draftsInMemory.get(id) ?? draftStore?.get(id); } catch { notice('无法恢复设备上的草稿'); }
    $('draft').value = saved?.text || '';
    pending=saved?.pending?.message?.sessionId===id ? saved.pending : null;
    $('picture').value = ''; photo.reset(); $('message-filter').value = '';
    clearPreviews(); newReplies.replaceChildren();
    $('send-status').textContent = pending ? t('正在核对上次投递，可以用原编号重试。') : demo ? '' : (session.active ? t('消息在设备端加密') : t('会话已离线'));
  }
  classic.close(); selected = session;
  const previousPicture=changed && !pending && draftPictures.get(id);
  if(previousPicture){
    try{
      const transfer=new DataTransfer();transfer.items.add(previousPicture);
      $('picture').files=transfer.files;$('picture').dispatchEvent(new Event('change',{bubbles:true}));
    }catch{ /* The composer can still send the retained File directly. */ }
    $('send-status').textContent=sends.has(id)?'图片正在加密并上传。':'图片尚未发送。';
  }
  if(pending)observeDelivery(id,histories.get(id),true);
  if (focusChat) $('workspace').classList.add('chat-open');
  classic.fitDraft();
  renderSessions(); renderChat();
  if(focusChat && !$('classic-home').getClientRects().length) $('classic-info').focus({preventScroll:true});
  if (!demo) void refresh();
}
$('session-filter').oninput = renderSessions;
$('message-filter').oninput = async () => {
  const revision=++searchRevision, id=selected?.id;
  displayedCount=undefined; renderChat();
  try {
    while (revision===searchRevision && selected?.id===id && $('message-filter').value.trim() && earlierHistory.get(id)) {
      await loadEarlier(id);
    }
  } catch (error) { if(revision===searchRevision && selected?.id===id) notice(error.message); }
};
function notice(text = '') {
  $('notice').textContent = text; $('notice').hidden = !text;
  const inline = $('classic-sheet-notice');
  if (inline) { inline.textContent = text; inline.hidden = !text || !$('classic-sheet').open; }
}
function status(text) { $('connection').textContent = text; }
function node(tag, text, cls) { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; return el; }
function stopPairing() { clearTimeout(pairTimer); pairing = null; link?.dispose(); link = null; $('pairing').hidden = true; $('pair').disabled = false; }
function reset() {
  newReplies.replaceChildren(); classic.reset(); submittedApprovals.clear(); permissionStamp = undefined; sessionListStamp = undefined;
  clearTimeout(draftTimer); draftStore = undefined;
  disposeHub?.(); disposeHub = undefined; preferences = {};
  transfers.abort(); transfers = new AbortController();
  suggestions.reset(); deviceSettings.reset(); clearPreviews(); calls.reset(); voice.reset(); machines.reset(); filesPanel.setSession(null, null);
  $('picture').value = ''; photo.reset(); $('session-filter').value = ''; $('message-filter').value = '';
  $('session-detail').textContent = '';
  sends.clear();draftsInMemory.clear();draftPictures.clear(); displayedSession = undefined; displayedCount = undefined;
  generation++; clearTimeout(interval); clearTimeout(updateTimer); updateTimer=undefined; syncFailures=0; syncError=''; stopPairing(); client?.close(); client = null;
  demo = false; selected = null; sessions = []; histories.clear(); earlierHistory.clear(); olderRequests.clear(); searchRevision++; pending = null; refreshing = false; refreshAgain = false;
  $('first-terminal').value = ''; hideBackup(); $('send-status').textContent = t('消息在设备端加密');
  $('draft').value = ''; $('secret').value = ''; $('terminal').value = ''; $('messages').replaceChildren(); $('permissions').replaceChildren(); $('sessions').replaceChildren();
  $('migration').hidden=false; migration.refresh();
  $('workspace').classList.remove('chat-open'); $('login').hidden = false; $('workspace').hidden = true; $('badge').textContent = t('未连接'); notice(); status('无需改动现有 Happy 后端');
}
function makeClient() {
  client?.close();
  const g = generation;
  client = new HappyClient($('server').value, { onStatus: text => { if (g === generation) status(text); }, onUpdate: () => {
    if (g!==generation || document.hidden || updateTimer) return;
    updateTimer=setTimeout(()=>{updateTimer=undefined; if(g===generation) void refresh();},120);
  } });
  return client;
}
function hideBackup() {
  $('backup-secret').textContent = '';
  $('backup-secret').hidden = true;
  $('account-panel').open = false;
  $('show-backup').textContent = t('显示恢复密钥');
}
function saveAccount(c) {
  const bridge = window.HarmonyRandom;
  if (bridge?.saveAccount && !bridge.saveAccount(c.server, b64url(c.crypto.secret))) {
    throw Error('系统未能保存账户，请检查设备是否已解锁后重试');
  }
}
function opened(accountSaved=false) {
  if (!demo) {
    if(!accountSaved) saveAccount(client);
    void deviceSettings.syncPush();
    try { draftStore = draftsFor(client, window.localStorage); } catch { draftStore = undefined; }
  }
  $('account-panel').hidden = demo;
  $('scan-another').disabled = demo;
  stopPairing(); $('secret').value = ''; $('login').hidden = true; $('workspace').hidden = false;
  $('migration').hidden=demo; migration.refresh();
  $('badge').textContent = demo ? t('离线演示') : t('真实后端');
  $('terminal').disabled = demo; $('link-terminal').disabled = demo;
  status(demo ? t('离线演示 · 所有内容均为本地模拟') : t('正在同步 Happy 会话…'));
  if (!demo) disposeHub = mountAccountHub($('account-hub'), client, {onSettings: settings => { preferences = {agentInputEnterToSend:true,sortSessionsByActivity:true,...settings}; renderSessions(); }});
  shell.signedIn(demo);
  machines.update(); calls.update(); classic.update(selected);
  if (!demo) scheduleSync();
}
function renderSessions() {
  $('count').textContent = sessions.length;
  const query = $('session-filter').value.trim().toLowerCase();
  const ordered = preferences.sortSessionsByActivity ? [...sessions].sort((a,b) => b.updatedAt - a.updatedAt) : sessions;
  const visible = ordered.filter(s => !query || [sessionTitle(s),s.metadata?.path,s.metadata?.host,s.id].some(value => String(value || '').toLowerCase().includes(query)));
  const signature = JSON.stringify([selected?.id, !!query, visible.map(s => [s.id,sessionTitle(s),s.metadata?.path,s.metadata?.host,s.metadata?.flavor,!!s.locked,!!s.active,Object.keys(s.agentState?.requests || {}).length])]);
  if (signature === sessionListStamp) return;
  sessionListStamp = signature;
  const list = $('sessions'), previous = list.contains(document.activeElement) ? document.activeElement.dataset.sessionId : null;
  const showSettings = (id, archive) => {
    selectById(id, false);
    if (selected?.id === id && !demo) classic.showSettings(archive);
  };
  const rows = visible.map(s => sessionRow(s, selected?.id === s.id, selectById, demo ? null : showSettings));
  list.replaceChildren(...rows);
  if (!rows.length) list.append(node('p', query ? t('没有匹配的会话') : t('还没有会话。在电脑上运行 happy codex 或 happy claude 后刷新。'), 'empty'));
  if (previous) Array.from(list.querySelectorAll('.session')).find(row => row.dataset.sessionId === previous)?.focus({preventScroll:true});
}

function renderPermissions() {
  const entries = Object.entries(selected?.agentState?.requests || {});
  const sessionId = selected?.id;
  const keys = entries.map(([id]) => JSON.stringify([sessionId, id]));
  for (const key of submittedApprovals) {
    if (JSON.parse(key)[0] === sessionId && !keys.includes(key)) submittedApprovals.delete(key);
  }
  const stamp = JSON.stringify([sessionId, entries, keys.map(key => submittedApprovals.has(key))]);
  if (permissionStamp === stamp) return;
  permissionStamp = stamp;
  const region = $('permissions');
  region.replaceChildren();
  for (const [id, request] of entries) {
    const req = request || {}, key = JSON.stringify([sessionId, id]);
    const el = node('div', '', 'permission'), details = document.createElement('details');
    const name = req.tool || req.toolName || req.name || t('工具请求');
    details.append(node('summary', name), node('pre', JSON.stringify(req.arguments ?? req.input ?? req, null, 2)));
    el.append(node('strong', t('等待你的审批')), details);
    const controls = node('div', '', 'classic-permission-actions'), approvalClient = client;
    for (const [label,approved] of [['拒绝',false],['允许',true]]) {
      const button = node('button', t(label));
      button.disabled = submittedApprovals.has(key);
      button.onclick = async () => {
        if (approvalClient !== client || selected?.id !== sessionId || submittedApprovals.has(key)) return;
        submittedApprovals.add(key);
        for (const control of controls.children) control.disabled = true;
        try {
          if (demo) {
            delete selected.agentState.requests[id];
            const text = approved ? '【离线演示】已允许查看 Git 变更。示例结果：README.md 有 1 处修改。' : '【离线演示】已拒绝请求，示例任务已停止。';
            const rows = histories.get(sessionId);
            rows.push({id:'demo-approval-result',record:{role:'agent',content:{text}}});
            renderSessions(); renderChat(); announceReplies(newReplies,[classicReply(rows.at(-1))]);
            return;
          }
          await approvalClient.rpc(sessionId,'permission',{id,approved,decision:approved?'approved':'denied'});
          if (approvalClient === client) { notice('已收到电脑端的操作确认'); await refresh(); }
        } catch (error) {
          if (approvalClient === client) {
            submittedApprovals.delete(key); permissionStamp = undefined;
            notice(error.message); renderPermissions();
          }
        }
      };
      controls.append(button);
    }
    el.append(controls); region.append(el);
  }
}
function renderChat() {
  const sending=sends.has(selected?.id);
  $('stop-delivery-retry').hidden=!pending || sending;
  calls.update(); voice.update(); machines.update(); filesPanel.setSession(demo ? null : client, selected);
  $('chat-detail').hidden = !selected;
  $('session-detail').textContent = selected ? [selected.metadata?.path, selected.metadata?.host, selected.metadata?.flavor, selected.id].filter(Boolean).join('\n') : '';
  $('picture-label').hidden = demo || !selected?.active || (selected.metadata?.flavor && !['codex','claude'].includes(selected.metadata.flavor));
  $('picture').disabled = sending || !!pending;
  $('title').textContent = sessionTitle(selected);
  $('chat').classList.toggle('has-session', !!selected);
  $('subtitle').textContent = selected ? t(selected.active ? '在线' : '离线') + ' · ' + (selected.metadata?.path || selected.id) : t('从电脑端启动 Happy 后，在这里继续。');
  $('draft').disabled = !selected?.active || !!pending || sending;
  updateSendButton();
  $('send').setAttribute('aria-label', sending ? t('发送中…') : pending ? t('重试发送 ↑') : t('发送 ↑'));
  $('stop').disabled = !selected?.active || demo;
  $('stop').hidden = $('stop').disabled;
  classic.update(selected); classic.fitDraft(); classic.updateAttachment();
  const rows = histories.get(selected?.id) || [];
  if (displayedSession !== selected?.id || displayedCount !== rows.length) {
    const log = $('messages');
    const follow = displayedSession !== selected?.id || log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    const top=log.getBoundingClientRect().top;
    const anchor=follow ? null : [...log.querySelectorAll('[data-message-id]')].find(el=>el.getBoundingClientRect().bottom>top);
    const anchorTop=anchor?.getBoundingClientRect().top;
    clearPreviews(); log.replaceChildren();
    if(earlierHistory.get(selected?.id)) {
      const id=selected.id;
      const older=node('button',t('加载更早的消息'));
      older.type='button'; older.className='older-messages';
      older.onclick=async()=>{
        older.disabled=true;
        try { await loadEarlier(id); }
        catch (error) { if(selected?.id===id) notice(error.message); }
        finally { older.disabled=false; }
      };
      log.append(older);
    }
    if (!rows.length) log.append(node('div', selected ? t('等待消息。') : t('选择会话，查看任务进展。'), 'empty'));
    const fragment = document.createDocumentFragment();
    for (const m of rows) {
      const ev = fileEvent(m.record);
      const parts = ev || demo ? [{text: ev ? ev.name : messageText(m.record)}] : classicMessageParts(m.record);
      const text = parts.map(part => part.text).join('\n');
      if ($('message-filter').value && !String(text).toLowerCase().includes($('message-filter').value.toLowerCase())) continue;
      const rec = classicRecord(m.record);
      const role = rec?.role ?? rec?.data?.role;
      const el = node('article', '', 'message ' + (role === 'user' ? 'user' : 'agent'));
      el.dataset.messageId=m.id;
      const kind = rec?.ev?.t || rec?.content?.data?.type;
      const isTool = ['tool-call-start','tool-call-end','tool-call','tool-call-result','exec_command_end'].includes(kind);
      const isActivity = ['turn-start','turn-end'].includes(kind) || (rec?.content?.type === 'event' && kind === 'ready');
      if (isTool) {
        const detail = document.createElement('details'), lines = String(text).split('\n');
        detail.className = 'classic-tool-record';
        detail.append(node('summary', lines.shift()), node('pre', lines.join('\n')));
        el.append(detail);
      } else {
        if (isActivity) el.classList.add('classic-activity');
        for (const part of parts) {
          if (part.generated) el.append(generatedLabel());
          el.append(messageBody(part.text, (role === 'agent' || role === 'assistant') && /(^#{1,6} |^[-*] |```|\*\*|\[.+?\]\(https:)/m.test(part.text)));
        }
      }
      if (ev && client) {
        const view = node('button', t('查看图片'));
        const c = client, sessionId = selected.id;
        view.onclick = async () => {
          view.disabled = true;
          try {
            const blob = await readPicture(c, sessionId, ev, transfers.signal);
            if (!view.isConnected) return;
            const img = document.createElement('img'); img.alt = ev.name;
            img.src = URL.createObjectURL(blob); previewUrls.add(img.src); view.replaceWith(img);
          } catch (e) { if (view.isConnected) { notice(e.message); view.disabled = false; } }
        };
        el.append(view);
      }
      el.append(messageActions(text,m.record,m.createdAt,shareBody(parts))); fragment.append(el);
    }
    if (rows.length && !fragment.childElementCount) log.append(node('div', t('没有匹配的消息'), 'empty'));
    log.append(fragment);
    if (follow) log.scrollTop = log.scrollHeight;
    else if(anchor) {
      const replacement=[...log.querySelectorAll('[data-message-id]')].find(el=>el.dataset.messageId===anchor.dataset.messageId);
      if(replacement) log.scrollTop+=replacement.getBoundingClientRect().top-anchorTop;
    }
    displayedSession = selected?.id; displayedCount = rows.length;
  }
  renderPermissions();
}
function scheduleSync() {
  clearTimeout(interval);
  if (!client?.token || demo || document.hidden || navigator.onLine===false) return;
  const delay=syncFailures ? Math.min(60000,2000*2**Math.min(syncFailures,5)) : client.socket?.connected ? 15000 : 5000;
  interval=setTimeout(refresh,delay);
}
async function findOlderReceipt(c,id) {
  const delivery=currentDelivery(id),first=histories.get(id)?.[0]?.seq;
  const cursor=delivery?.afterSeq;
  if(!Number.isSafeInteger(cursor) || !first || cursor>=first-1)return;
  // A phone may reopen after the receipt has fallen outside the newest 100 rows.
  const page=await c.messagePage(id,cursor);
  if(c!==client || currentDelivery(id)?.message.localId!==delivery.message.localId)return;
  if(observeDelivery(id,page.messages,true))return;
  const end=page.messages.at(-1)?.seq;
  if(end>cursor){
    delivery.afterSeq=Math.min(end,first-1);
    writeDraft(id,selected?.id===id ? $('draft').value : draftsInMemory.get(id)?.text || '',delivery);
  }
}
async function refresh() {
  if (!client?.token || demo) return;
  if (refreshing) { refreshAgain = true; return; }
  clearTimeout(interval); refreshing = true; const g = generation, c = client;
  try {
    const latest = await c.listSessions(); if (g !== generation) return;
    deviceSettings.update(latest); sessions = latest;
    for(const id of histories.keys()) {
      if(!c.sessions.has(id) || c.sessions.get(id).locked) {histories.delete(id); earlierHistory.delete(id);}
    }
    const next = selected && sessions.find(s => s.id === selected.id && !s.locked);
    if (selected && !next) {
      saveDraft(); classic.close(); clearPreviews(); suggestions.reset();
      $('workspace').classList.remove('chat-open');
      $('draft').value = ''; $('picture').value = ''; photo.reset();
      pending = null;
    }
    selected = next || null;
    const currentId = selected?.id;
    if (currentId) {
      const old = histories.get(currentId) || [];
      if (!histories.has(currentId)) {
        // Happy uses an int4 sequence. Its upper bound opens the most recent page.
        const page=await c.messagePage(currentId,2147483647,true);
        if (g !== generation) return;
        mergeHistory(currentId,page.messages);
        earlierHistory.set(currentId,page.hasMore);
        if ($('message-filter').value && selected?.id===currentId) void $('message-filter').oninput();
      } else {
        const batch=await c.messages(currentId,old[old.length-1]?.seq || 0);
        if (g !== generation) return;
        if (batch.length) {
          mergeHistory(currentId,batch);
          if(selected?.id===currentId) announceReplies(newReplies,batch.filter(m=>m.seq>(old.at(-1)?.seq || 0)).map(classicReply).filter(Boolean));
        }
      }
    }
    if(currentId && currentDelivery(currentId)){
      await findOlderReceipt(c,currentId);
      if(g!==generation)return;
    }
    renderSessions(); renderChat();
    if(syncError && $('notice').textContent===syncError) notice();
    syncError=''; syncFailures=0;
  } catch (e) {
    if(g===generation && e.status===401 && e.path?.startsWith('/v2/sessions')){
      saveDraft();reset();shell.signedOut();notice(t('账户登录已失效，请重新授权'));
    } else if(g===generation) {
      syncFailures++;
      syncError='同步中断，恢复连接后会自动重试。'+e.message;
      notice(syncError);
    }
  }
  finally {
    if (g === generation) {
      refreshing = false;
      const queued=refreshAgain; refreshAgain=false;
      if(queued && !syncFailures && !document.hidden) void refresh(); else scheduleSync();
    }
  }
}
$('demo').onclick = () => {
  reset(); demo = true;
  sessions = [{ id: 'demo-codex', active: true, metadata: { flavor:'codex', name: '鸿蒙客户端 · 首次连接', path: '~/projects/happy-harmony' } }, { id: 'demo-claude', active: false, metadata: { flavor:'claude', name: '整理项目文档', path: '~/projects/notes' } }];
  sessions.push({id:'demo-review',active:true,metadata:{flavor:'codex',name:'开发任务 · 工具审批演示',path:'~/projects/example'},
    agentState:{requests:{'demo-status':{tool:'git status',arguments:{command:'git status --short'}}}}});
  histories.set('demo-review',[
    {id:'demo-request',seq:1,record:{role:'user',content:{text:'帮我检查项目里有哪些文件有改动。'}}},
    {id:'demo-answer',seq:2,record:{role:'agent',content:{text:'**离线审批演示**\n\n我会用 `git status --short` 查看工作目录，等你确认后继续。'}}}
  ]);
  histories.set('demo-codex', [{ id: 'welcome', seq: 1, record: { role: 'agent', content: { text: '这是离线演示。你可以查看会话和发送模拟消息；这里不会连接电脑或执行命令。\n\n连接真实账户后，会话和消息来自你现有的 Happy 后端。' } } }]);
  opened(); renderSessions(); renderChat();
};
async function signIn(secret, terminalUrl) {
  const g = ++generation;
  stopPairing();
  const c = makeClient();
  try {
    await c.restore(secret);
    if (g !== generation) return;
    if (terminalUrl && bridge?.saveAccount) {
      // Preserve the identity before authorizing a CLI: its acknowledgement can be lost.
      saveAccount(c);
      $('resume-account').hidden=false;
      await approveTerminal(c,terminalUrl);
      if(g!==generation) return;
      opened(true);
    } else {
      opened();
      if (terminalUrl) await approveTerminal(c, terminalUrl);
    }
    await refresh();
  } catch (e) {
    if (g === generation && $('workspace').hidden) c.close();
    throw e;
  } finally { secret.fill(0); }
}
async function loginAction(action) {
  if ($('login').inert) return;
  const opener=document.activeElement;
  $('login').inert = true;
  notice();
  try { await action(); } catch (e) { notice(e.message || t('登录失败')); }
  finally { $('login').inert = false; restoreLostFocus(opener); }
}
$('restore').onclick = () => loginAction(() => {
  let secret;
  try { secret=parseSecret($('secret').value); }
  catch (error) { throw Error(t(error.message)); }
  return signIn(secret);
});
async function firstTerminal(url) {
  if (url.trim().startsWith('https://app.happy.engineering/bot/invite/')) { shell.go('guest'); return guest.open(url.trim()); }
  if (/^(?:happy:\/\/cloud|https:\/\/happybases\.com)\/join[?#]/.test(url.trim()) || url.trim().startsWith('happy://direct?') || /^happy:\/\/[a-zA-Z0-9_-]{24}\/server\?/.test(url.trim())) { shell.go(/cloud|happybases/.test(url.split(/[?#]/)[0])?'cloud':'agent'); return agentHub.pair(url); }
  terminalPublicKey(url);
  const server = serverOrigin($('server').value);
  const saved = window.HarmonyRandom?.loadAccount?.(server);
  await signIn(saved ? parseSecret(saved) : random(32), url);
}
function scan(manualInput) {
  return new Promise((resolve, reject) => {
    if (!window.HarmonyRandom?.scanTerminal) {
      if(manualInput.id==='first-terminal') shell.go('connection');
      manualInput.closest('details').open = true;
      manualInput.focus();
      reject(Error(t('请粘贴二维码下方的终端链接，或在鸿蒙应用中打开扫码器')));
      return;
    }
    const scanner=window.HarmonyRandom;
    const id=scanner.takeScanResult ? b64url(random(12)) : '';
    let poll;
    function finish(detail) {
      clearTimeout(timeout);clearInterval(poll);
      window.removeEventListener('harmony-scan',result);
      document.removeEventListener('visibilitychange',collect);
      const {url,error}=detail || {};
      if(error || !url)reject(Error(error || t('扫码已取消')));
      else resolve(url);
    }
    function collect() {
      if(!id || document.hidden)return;
      try {
        const value=scanner.takeScanResult(id);
        if(value)finish(JSON.parse(value));
      } catch(e){finish({error:e.message});}
    }
    function result(event) {
      if(!id)finish(event.detail);
      else if(event.detail?.id===id)collect();
    }
    const timeout=setTimeout(()=>{
      try { if(id)scanner.abandonScan?.(id); } catch { /* Native expiry also releases the request. */ }
      finish({error:t('请求失败，请重试。')});
    },300000);
    window.addEventListener('harmony-scan',result);
    if(id){
      document.addEventListener('visibilitychange',collect);
      poll=setInterval(collect,1000);
    }
    try {
      if(id){
        if(!scanner.scanTerminal(id))finish({error:t('请求失败，请重试。')});
      } else scanner.scanTerminal();
    } catch(e){finish({error:e.message});}
  });
}
$('start-scan').onclick = () => { shell.go('computer'); $('scan-terminal').click(); };
$('scan-terminal').onclick = () => loginAction(async () => firstTerminal(await scan($('first-terminal'))));
$('connect-terminal').onclick = () => loginAction(() => firstTerminal($('first-terminal').value));
async function approveTerminal(c, url) {
  await c.linkTerminal(url);
  if (client !== c) return;
  $('first-terminal').value = ''; $('terminal').value = '';
  const instructions=[t('终端关联成功。服务器上的 happy codex 启动后，会话会自动出现在列表中。')];
  if (!window.HarmonyRandom?.saveAccount) instructions.push(t('请在下方备份账户恢复密钥，供下次登录。'));
  notice(instructions.join(' '));
}
$('pair').onclick = async () => {
  stopPairing(); notice(); $('pair').disabled = true; const g = ++generation;
  try {
    const c = makeClient(), created = await c.createLink();
    if (g !== generation) { created.dispose(); return; }
    link=created;
    $('pair-development').hidden=!!window.HarmonyRandom?.saveAccount;
    const code = qrCode(0, 'M'); code.addData(link.url); code.make(); $('qr').innerHTML = code.createSvgTag({ scalable: true, margin: 4 }); $('pair-url').textContent = link.url; $('pair-command').textContent = `npm run demo:pair -- '${link.url}'`; $('pairing').hidden = false;
    pairing = { generation: g, deadline: Date.now() + 300000 };
    const poll = async () => {
      if (!pairing || pairing.generation !== g) return;
      if (Date.now() > pairing.deadline) { stopPairing(); notice(t('配对已过期，请重新生成')); return; }
      try { const done = await link.poll(); if (g !== generation || !pairing) return; if (done) { opened(); await refresh(); return; } }
      catch (e) { if (g !== generation || !pairing) return; stopPairing(); notice(t('配对失败：') + e.message); return; }
      pairTimer = setTimeout(poll, 1500);
    }; pairTimer = setTimeout(poll, 1500);
  } catch (e) { if (g === generation) { stopPairing(); notice(e.message); } }
};
$('cancel-pair').onclick = () => { generation++; stopPairing(); client?.close(); };
$('logout').onclick = () => {
  if (client?.crypto && window.HarmonyRandom?.clearAccount) {
    try {
      void deviceSettings.logoutPush();
      if (!window.HarmonyRandom.clearAccount(client.server)) throw Error();
    } catch { notice('无法清除设备中的登录信息，请解锁设备后重试'); return; }
  }
  let cleanupFailed=false;
  try { draftStore?.clear(); } catch { cleanupFailed=true; }
  reset(); shell.signedOut(); $('resume-account').hidden = true;
  if(cleanupFailed) notice('已退出，但本机草稿未能全部清除。可到「帮助 → 隐私、数据与支持」清除本机数据。');
}; $('refresh').onclick = () => demo ? notice(t('离线演示不连接服务器。')) : refresh();
$('back').onclick = () => {
  classic.close(); $('workspace').classList.remove('chat-open'); calls.update();
  $('sessions').querySelector('.selected')?.focus({preventScroll:true});
};
function updateSendButton() {
  $('send').disabled = !selected?.active || sends.has(selected?.id) || (!pending && !$('draft').value.trim() && !selectedPicture());
}
$('draft').addEventListener('input', updateSendButton);
$('picture').addEventListener('change',()=>{
  if(selected){
    const file=photo.file();
    if(file)draftPictures.set(selected.id,file);else draftPictures.delete(selected.id);
  }
  updateSendButton();
});
$('draft').addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.repeat) return;
  if ((event.ctrlKey || event.metaKey || (preferences.agentInputEnterToSend && !event.shiftKey)) && !$('send').disabled) {
    event.preventDefault();
    $('composer').requestSubmit();
  }
});
$('stop-delivery-retry').onclick=()=>{
  if(!selected || !pending || sends.has(selected.id))return;
  if(!confirm(t('原消息可能已经到达服务器。保留文字并停止重试原编号？再次发送会创建新消息。')))return;
  pending=null;draftPictures.delete(selected.id);$('picture').value='';photo.reset();saveDraft();$('send-status').textContent=t('已停止重试，文字已保留。');notice();renderChat();
};
$('composer').onsubmit = async event => {
  event.preventDefault(); notice(); if (!selected?.active || sends.has(selected.id)) return;
  const id=selected.id,raw=$('draft').value,text=raw.trim(),g=generation,c=client;
  const image=selectedPicture();
  if(!text && !image && !pending)return;
  const returnToDraft=[$('draft'),$('send')].includes(document.activeElement);
  const job={delivery:pending};
  sends.set(id,job);renderChat();
  try {
    if (demo) { const rows = histories.get(id) || []; rows.push({ id: String(Date.now()), record: { role: 'user', content: { text } } }, { id: String(Date.now()) + 'r', record: { role: 'agent', content: { text: '【离线模拟回复】已收到：' + text + '\n真实连接模式下，这条消息会先加密再发送给 Happy。' } } }); histories.set(id, rows); $('draft').value = ''; renderChat(); announceReplies(newReplies,[classicReply(rows.at(-1))]); return; }
    if(!job.delivery){
      const afterSeq=histories.has(id) ? histories.get(id).at(-1)?.seq || 0 : undefined;
      const message=c.prepareMessage(id,text || '请查看这张图片。',machines.messageOptions());
      const attachment=image ? await preparePicture(c,id,image,transfers.signal) : null;
      if(g!==generation)return;
      job.delivery={message,attachment,afterSeq};
      draftPictures.delete(id);
      if(selected?.id===id)pending=job.delivery;
      writeDraft(id,raw,job.delivery);
    }
    const key=job.delivery.message.localId;
    const ack=await c.sendDelivery(job.delivery);
    if(g!==generation)return;
    observeDelivery(id,ack?.messages,false,key);
    if(currentDelivery(id)?.message.localId===key && selected?.id===id)$('send-status').textContent='等待同步消息以核对服务器回执。';
    await refresh();
  }catch(e){
    if(g===generation && selected?.id===id && (!job.delivery || currentDelivery(id)?.message.localId===job.delivery.message.localId)){
      const problem=e.message+(job.delivery?' '+t('投递状态未确认，重试会复用同一消息编号。'):'');
      if(job.delivery){job.delivery.error=problem;$('send-status').textContent=t('投递待确认');}
      notice(problem);
    }
    if(g===generation && job.delivery)void refresh();
  }finally{
    if(g===generation){
      if(sends.get(id)===job)sends.delete(id);
      renderChat();
      if(returnToDraft && selected?.id===id)restoreLostFocus(pending ? $('send') : $('draft'));
    }
  }
};
$('stop').onclick = async () => { if (!selected || demo) return; try { await client.rpc(selected.id, 'abort', { reason: 'User stopped from Harmony client' }); notice('电脑端已确认停止请求'); } catch (e) { notice(e.message); } };
async function linkAnother(useScanner) {
  const c = client;
  $('scan-another').disabled = true; $('link-terminal').disabled = true;
  try {
    const url = useScanner ? await scan($('terminal')) : $('terminal').value;
    if (c !== client) return;
    if (url.trim().startsWith('happy:///account?')) {
      const publicKey = terminalPublicKey(url.trim().replace('happy:///account?', 'happy://terminal?'));
      if (!window.confirm(t('允许这台设备访问你账户中的所有 Happy 会话？'))) return;
      await c.request('/v1/auth/account/response', {method:'POST', body:{publicKey:b64(publicKey),response:b64(sealBox(c.crypto.secret,publicKey))}});
      if (c === client) { $('terminal').value = ''; notice(t('新设备已获授权')); }
    } else await approveTerminal(c, url);
    await refresh();return c===client;
  } catch (e) { if (c === client) notice(e.message); return false; }
  finally { if (c === client) { $('link-terminal').disabled = demo; $('scan-another').disabled = demo; } }
}
$('link-terminal').onclick = () => linkAnother(false);
$('scan-another').onclick = () => linkAnother(true);
$('show-backup').onclick = () => {
  if (!client?.crypto) return;
  const show = $('backup-secret').hidden;
  $('backup-secret').textContent = show ? b64url(client.crypto.secret) : '';
  $('backup-secret').hidden = !show;
  $('show-backup').textContent = show ? t('隐藏恢复密钥') : t('显示恢复密钥');
};
$('account-panel').ontoggle = () => { if (!$('account-panel').open) hideBackup(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) hideBackup(); });
async function resumeAccount() {
  const server = window.HarmonyRandom?.loadServer?.();
  if (!server) return;
  $('resume-account').hidden = false;
  $('server').value = serverOrigin(server);
  const saved = window.HarmonyRandom.loadAccount(server);
  if (!saved) throw Error(t('设备中的账户无法读取，请使用恢复密钥重新登录'));
  await signIn(parseSecret(saved));
}
$('resume-account').onclick = () => loginAction(resumeAccount);
$('official-client').onclick=()=>bridge?.openOfficial ? bridge.openOfficial() : window.open('https://app.happy.engineering/','_blank','noopener,noreferrer');
let launchLink;
function readLaunchLink() {
  const url=bridge?.takeLaunchLink?.();
  if(!url) return;
  launchLink=url;
  const area=$('launch-link');area.hidden=false;
  area.querySelector('span').textContent=url.startsWith('happy://terminal?')?'打开了一个终端关联请求。请核对它来自你正在操作的服务器。':
    url.startsWith('happy:///account?')?'收到新设备的账户关联请求。请核对两台设备。':'打开了一个 Happy 连接邀请。';
}
$('launch-link').querySelector('[data-dismiss]').onclick=()=>{launchLink=null;$('launch-link').hidden=true;};
$('launch-link').querySelector('[data-open]').onclick=async()=>{
  const url=launchLink;if(!url) return;
  try {
    if (url.startsWith('happy:///account?') || (url.startsWith('happy://terminal?') && client?.token)) {
      if (!client?.token || demo) throw Error('请先登录你要授权的经典账户，再继续关联');
      $('terminal').value=url;if(!await linkAnother(false)) return;
    } else await firstTerminal(url);
    if (launchLink===url) {launchLink=null;$('launch-link').hidden=true;}
  } catch(e) { notice(e.message); }
};
window.addEventListener('harmony-link',readLaunchLink);
void loginAction(resumeAccount).finally(readLaunchLink);
window.addEventListener('online',()=>{if(!document.hidden && client?.token) void refresh();});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {clearTimeout(interval); saveDraft();}
  else if (client?.token) void refresh();
});
window.addEventListener('pagehide', () => { saveDraft(); reset(); });
