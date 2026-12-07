import { b64url, random } from './crypto.js';

const makeId = () => b64url(random(18));
const hasCredentials = c => !!(c && (c.oauth || c.deviceToken) && (c.origin || c.address));

function voiceCredentials(c, previous) {
  if (!c.oauth || c.historyKey) return c;
  return {...c,historyKey:previous?.historyKey || b64url(random(32))};
}
function sameServer(a,b) {
  return a.origin===b.origin && a.address===b.address && (a.origin || a.port===b.port) &&
    !!a.oauth===!!b.oauth && !!a.cloud===!!b.cloud && (a.memberId || '')===(b.memberId || '');
}

export class AgentDirectory {
  constructor({load,save,clear}={}) {
    this.save=save;this.clear=clear;
    this.state={version:1,active:null,entries:[]};
    this.durable=new Set();
    this.ready=Promise.resolve().then(()=>load?.()).then(raw=>{
      if (!raw) return;
      if (hasCredentials(raw)) {
        const id=makeId();
        this.state={version:1,active:id,entries:[{id,credentials:voiceCredentials(raw)}]};
      } else {
        if(raw.version!==1 || !Array.isArray(raw.entries) ||
            raw.entries.some(e=>!e?.id || typeof e.id!=='string' || !hasCredentials(e.credentials))) throw Error('已保存的服务器列表格式错误');
        this.state={version:1,active:raw.active,entries:raw.entries.map(e=>({...e,credentials:voiceCredentials(e.credentials)}))};
      }
      this.durable=new Set(this.state.entries.map(e=>e.id));
      if (!this.durable.has(this.state.active)) this.state.active=null;
      if (raw.version!==1 || raw.entries?.some(e=>e.credentials.oauth && !e.credentials.historyKey)) {
        return Promise.resolve(this.save?.(this.state)).catch(()=>{});
      }
    });
    this.queue=this.ready;
  }
  entry(id=this.state.active) { return this.state.entries.find(e=>e.id===id); }
  change(edit) {
    const work=this.queue.then(async()=>{
      const next={...this.state,entries:[...this.state.entries]};
      const value=edit(next);
      if(value===false) return {persisted:false};
      const removed=this.state.entries.filter(e=>!next.entries.some(n=>n.id===e.id));
      let persisted=false;
      try { persisted=!!(next.entries.length ? await this.save?.(next) : await this.clear?.()); } catch {}
      if(!persisted && removed.some(e=>this.durable.has(e.id))) throw Error('未能移除设备中保存的连接');
      if(persisted) this.durable=new Set(next.entries.map(e=>e.id));
      this.state=next;
      return {entry:this.entry(),persisted};
    });
    this.queue=work.catch(()=>this.ready);
    return work;
  }
  add(credentials) {
    return this.change(next=>{
      const i=next.entries.findIndex(e=>sameServer(e.credentials,credentials));
      const previous=next.entries[i],entry={id:previous?.id || makeId(),credentials:voiceCredentials(credentials,previous?.credentials)};
      if(previous) next.entries[i]=entry; else next.entries.push(entry);
      next.active=entry.id;
    });
  }
  select(id) {
    return this.change(next=>{
      if(id!==null && !next.entries.some(e=>e.id===id)) throw Error('找不到所选服务器');
      next.active=id;
    });
  }
  update(id,credentials) {
    return this.change(next=>{
      const i=next.entries.findIndex(e=>e.id===id);
      if(i===-1 || next.active!==id) return false;
      next.entries[i]={id,credentials:voiceCredentials(credentials,next.entries[i].credentials)};
    });
  }
  remove(matches) {
    return this.change(next=>{
      next.entries=next.entries.filter(e=>!matches(e));
      if(!next.entries.some(e=>e.id===next.active)) next.active=null;
    });
  }
}
