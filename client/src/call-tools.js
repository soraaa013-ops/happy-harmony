import { patchMetadata, messageOptions } from './machines.js';

const refused = reason => ({ ok:false, reason });
const normalize = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const title = s => s.metadata?.name || s.metadata?.summary?.text || s.metadata?.path?.split('/').pop() || 'New chat';
const status = s => Object.keys(s.agentState?.requests || {}).length ? 'needsInput' : s.thinking ? 'running' : 'idle';
export function spokenText(record) {
  if (record?.role === 'session') return spokenText(record.content);
  if (record?.role !== 'agent' && record?.role !== 'user') return '';
  if (record.ev?.t === 'text') return record.ev.text || '';
  if (record.content?.type === 'text') return record.content.text || '';
  const data = record.content?.data;
  if (data?.type === 'message' && typeof data.message === 'string') return data.message;
  if (data?.type === 'agent_message') return data.message || '';
  return Array.isArray(data?.message?.content) ? data.message.content.filter(b => b.type === 'text').map(b => b.text).join('\n') : '';
}
function exchanges(rows) {
  const turns = [];
  for (const row of rows) {
    const record = row.record?.role === 'session' ? row.record.content : row.record;
    const text = spokenText(record);
    if (!text) continue;
    if (record.role === 'user' || !turns.length) turns.push({ref:'t:' + Number(row.seq).toString(36), ended:false});
    const turn = turns.at(-1);
    if (record.role === 'user') turn.user = text;
    else { turn.assistant = text; turn.ended = true; }
  }
  return turns;
}
function clipped(turn, limit) {
  const copy = { ...turn };
  for (const side of ['user','assistant']) {
    if (!turn[side]) continue;
    const words = turn[side].split(/\s+/u);
    if (words.length <= limit && turn[side].length <= limit * 40) continue;
    const half = Math.floor(limit/2);
    copy[side] = words.length > limit
      ? words.slice(0,half).join(' ') + ' … ' + words.slice(-(limit-half)).join(' ')
      : turn[side].slice(0,limit*20) + ' … ' + turn[side].slice(-limit*20);
    (copy.cut ||= {})[side] = {words:words.length,leftOut:Math.max(0,words.length-limit)};
  }
  return copy;
}

export function callTools({client, getSessions, getFocus, openSession, goHome, isCurrent, onSend}) {
  const refs = new Map(), cursors = new Map(), sends = new Map();
  let lastFocus, focusRevision = 0, next = 1;
  function directory() {
    const rows = getSessions().filter(s => !s.locked && (s.active || s.metadata?.flavor === 'rig') && !s.metadata?.isSideChat);
    return rows.sort((a,b) => b.createdAt - a.createdAt).map(s => {
      if (!refs.has(s.id)) refs.set(s.id, 's' + next++);
      return {ref:refs.get(s.id),title:title(s),kind:s.metadata?.bot ? 'bot' : s.metadata?.task ? 'task' : 'conversation',status:status(s),
        workspace:s.metadata?.path,lastActivity:s.updatedAt ? {at:new Date(s.updatedAt).toISOString()} : undefined};
    });
  }
  function focus() {
    directory();
    const ref = refs.get(getFocus()?.id) || null;
    if (lastFocus !== ref) { lastFocus = ref; focusRevision++; }
    return {ref,focusRevision};
  }
  function byRef(ref) {
    if (typeof ref !== 'string' || !directory().some(item => item.ref === ref)) return null;
    return getSessions().find(s => refs.get(s.id) === ref);
  }
  function listConversations({query = '', cursor} = {}) {
    if (typeof query !== 'string' || (cursor !== undefined && (!cursors.has(cursor) || cursors.get(cursor).query !== query))) return refused('Invalid query or cursor.');
    const start = cursor ? cursors.get(cursor).start : 0;
    const items = directory().filter(x => x.title.toLowerCase().includes(query.toLowerCase()));
    const result = {conversations:items.slice(start,start+50), now:new Date().toISOString()};
    if (items.length > start+50) { result.nextCursor = 'p' + (cursors.size + 1); cursors.set(result.nextCursor,{query,start:start+50}); }
    return result;
  }
  async function readConversation({ref,from,backTo,words = 500} = {}) {
    const s = byRef(ref);
    if (!s) return refused('No such conversation.');
    if (!Number.isInteger(words) || words < 1) return refused('words must be a positive integer.');
    const turns = exchanges(await client.messages(s.id)).reverse();
    if (!isCurrent()) return refused('Call ended.');
    function offset(value, fallback) {
      if (value === undefined) return fallback;
      if (typeof value !== 'string') return -1;
      if (/^\d+$/.test(value)) return Number(value);
      return turns.findIndex(turn => turn.ref === value);
    }
    const start = offset(from,0), end = offset(backTo,start+4);
    if (start < 0 || end < start || (turns.length && start >= turns.length) || (from !== undefined && !turns.length)) return refused('Invalid turn range.');
    const stop = Math.min(end+1,start+50), opts = messageOptions(s);
    return { title:title(s), workspace:s.metadata?.path, model:opts.model ? {id:opts.model,effort:opts.effort} : undefined,
      models:(s.metadata?.models || []).map(m => ({id:m.code,name:m.value,efforts:m.efforts})), working:!!s.thinking, needsInput:status(s)==='needsInput',
      turns:turns.slice(start,stop).reverse().map(t=>clipped(t,Math.min(5000,words))),olderTurns:Math.max(0,turns.length-stop),continueFrom:turns[stop]?.ref };
  }
  async function navigate({to,focusRevision:revision} = {}) {
    const url = typeof to === 'string' ? to.toLowerCase().replace(/\/$/,'') : '';
    const before = focus();
    if (url === 'happy://home') { await goHome(); return {home:true,...focus()}; }
    if (!Number.isInteger(revision) || revision !== before.focusRevision) return {...refused('Screen changed.'),...before};
    if (url === 'happy://back') {
      if (!before.ref) return refused('Already at home.');
      await goHome(); return {home:true,...focus()};
    }
    const s = byRef(/^happy:\/\/conversation\/(s\d+)$/.exec(url)?.[1]);
    if (!s) return refused('Unknown destination.');
    await openSession(s.id);
    const after = focus();
    return after.ref === refs.get(s.id) ? {opened:true,...after} : refused('Conversation did not open.');
  }
  async function message({to,text,model,effort} = {}) {
    if (typeof text !== 'string' || !text.trim() || new TextEncoder().encode(text).length > 8192) return refused('Message must contain 1 to 8192 bytes.');
    if ([to,model,effort].some(v=>v !== undefined && typeof v !== 'string')) return refused('Invalid parameters.');
    const dest = to?.trim() || focus().ref;
    if (/^new-(?:task|bot)(?::|$)/i.test(dest || '') && client.startCallWork) {
      const key = JSON.stringify([dest,text,model,effort]);
      if (!sends.has(key)) {
        const job = client.startCallWork({to:dest,text,model,effort,isCurrent}).then(row=>{
          const ref = directory().find(item=>item.ref===refs.get(row.id))?.ref;
          return {status:'queued',ref,title:title(row),started:dest.toLowerCase().startsWith('new-bot')?'bot':'task'};
        }).catch(e=>refused(e.message));
        sends.set(key,job);
      }
      return sends.get(key);
    }
    if (/^new-(?:task|bot)(?::|$)/i.test(dest || '')) return refused("New work can't be started by voice on Happy CLI; start a session in the app.");
    const s = byRef(dest);
    if (!s?.active || status(s)==='needsInput') return refused('Conversation cannot take a message now.');
    const key = JSON.stringify([s.id,text,model,effort]);
    if (sends.has(key)) return sends.get(key);
    const deliver = async () => {
      const patch = {};
      if (model) {
        const models = s.metadata?.models || [];
        const code = normalize(model);
        if (!code) return refused('Unknown model.');
        const exact = models.find(m => [m.code,m.value].some(v => v && normalize(v) === code));
        const matches = models.filter(m=>normalize(m.code).includes(code) || normalize(m.value).includes(code));
        const match = exact || (matches.length === 1 && matches[0]);
        if (!match) return refused('Choose a model from the conversation catalog.');
        patch.modelMode = match.code;
      }
      if (effort) {
        const selectedModel = patch.modelMode || s.metadata.modelMode || s.metadata.currentModelCode;
        const catalog = s.metadata.models?.find(m=>m.code===selectedModel);
        const values = catalog?.efforts || catalog?.supportedReasoningEfforts?.map(e=>e.reasoningEffort);
        if (!Array.isArray(values) || !values.includes(effort)) return refused('This model does not advertise that effort.');
        patch.effortLevel = effort;
      }
      if (Object.keys(patch).length) {
        if (client.setCallModes) await client.setCallModes(s,patch);
        else await patchMetadata(client,s,'session',patch);
      }
      if (!isCurrent() || !byRef(dest)?.active || status(byRef(dest))==='needsInput') return refused('Conversation can no longer take a message.');
      const prepared = client.prepareMessage(s.id,text,{...messageOptions(s),source:'voice'});
      try {
        await client.sendPrepared(prepared,isCurrent);
        if (isCurrent()) onSend?.(s.id);
        return {status:'queued',ref:dest,title:title(s),delivery:'accepted by the Happy relay'};
      } catch { return {status:'uncertain',ref:dest}; }
    };
    const pending = deliver().then(result=>{ if (result.ok === false) sends.delete(key); return result; },e=>{sends.delete(key);throw e;});
    sends.set(key,pending);
    let timer;
    try { return await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve({status:'uncertain',ref:dest}),8000);})]); }
    finally { clearTimeout(timer); }
  }
  const tools = Object.fromEntries(Object.entries({listConversations,readConversation,message,navigate}).map(([name,fn]) => [name, async params => {
    if (!isCurrent()) return JSON.stringify(refused('Call ended.'));
    try { return JSON.stringify(await fn(params || {})); } catch (e) { return JSON.stringify(refused(e.message)); }
  }]));
  return {tools,directory,focus,refOf:id=>refs.get(id)};
}
