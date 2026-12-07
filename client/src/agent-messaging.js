import {renderChannelFiles, uploadChannelFile} from './channel-files.js';
import {messageActions} from './message-actions.js';
import {messageBody} from './rich-message.js';
import { t as uiText } from './locale.js';
import {random} from './crypto.js';
import {agentChatStore} from './agent-chat-store.js';
import {focusHeading,announceReplies,replyStatus} from './accessibility.js';

const root='/v0/messaging';
const channelPath=id=>root+'/channels/'+encodeURIComponent(id);
const validId=id=>typeof id==='string' && id.length>0 && id!=='.' && id!=='..';
const channelValid=c=>validId(c?.id) && (c.kind==='dm' || typeof c.name==='string');
const alphabet='abcdefghijklmnopqrstuvwxyz0123456789';
function mutationId() {
  return [...random(24)].map((byte,i)=>alphabet[byte%(i ? 36 : 26)]).join('');
}
function el(tag,text,css) {
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(css)element.className=css;
  return element;
}
function field(area,label,tag='input') {
  const wrapper=el('label',label), input=el(tag);
  wrapper.append(input);area.append(wrapper);return input;
}
function options(select,pairs,value) {
  for(const [key,label] of pairs) select.add(new Option(label,key));
  select.value=value;
}
function matched(version) {
  return version==null ? {} : {'If-Match':String(version)};
}
function describeError(e) {
  if(e.status===409 || e.status===412)return uiText('内容已在服务器上变更或名称已占用。请刷新查看当前版本后重试。');
  if(e.status===403)return uiText('服务器拒绝此操作，请核对成员权限。');
  if(e.status===404)return uiText('此内容已移除或你已无法访问。');
  return e.message || uiText('请求失败，请重试。');
}

export function mountAgentMessaging(host,client,{isActive=()=>true,onBack,getCatalog}={}) {
  host.classList.add('team-messaging');
  let view, ticket=0, disposed=false, timer, selected, currentCatalog;
  const pendingByChannel=new Map(), picksByChannel=new Map();
  const active=t=>!disposed && t===ticket && isActive();
  const person=id=>currentCatalog?.teammates?.find(u=>u.id===id)?.name || id;
  const self=()=>currentCatalog?.profile?.userId || client.credentials?.memberId;
  const title=c=>c.kind==='dm' ? (c.dmUserIds||[]).filter(id=>id!==self()).map(person).join('、') || uiText('私聊') : '# '+c.name;
  function button(area,label,run) {
    const b=el('button',label);b.type='button';area.append(b);
    const owner=ticket;
    b.onclick=async()=>{
      if(b.disabled || !active(owner))return;
      b.disabled=true;view.status.textContent='';
      try {await run();}
      catch(e){if(active(owner)) view.status.textContent=describeError(e);}
      finally {if(b.isConnected)b.disabled=false;}
    };
    return b;
  }
  function screen(page,label) {
    clearInterval(timer);ticket++;host.dataset.page=page;
    const toolbar=el('div',null,'agent-toolbar'), heading=el('h3',label);
    const status=el('p',null,'agent-status');status.setAttribute('role','status');
    const body=el('section');view={page,status,body};host.replaceChildren(toolbar,status,body);
    const goBack=button(toolbar,'‹',()=>{if(!back())onBack?.();});
    goBack.className='agent-icon-button';goBack.setAttribute('aria-label',uiText('返回上一级'));
    toolbar.append(heading);focusHeading(heading);return ticket;
  }
  function retry(area,fn){return button(area,uiText('重新加载'),fn);}
  async function list() {
    const t=screen('list',uiText('团队消息')), {body,status}=view;
    selected=null;
    const actions=el('div',null,'agent-toolbar'),groups=el('div');
    let signature,loading=false,ready=false;
    async function refresh() {
      if(loading || !active(t))return;
      loading=true;
      try {
        const data=await client.request(root+'/channels');
        if(!active(t))return;
        if(!Array.isArray(data?.channels))throw Error(uiText('频道列表格式无效。'));
        if(!currentCatalog)currentCatalog=getCatalog?.() || await client.request('/v0/bootstrap/desktop').catch(()=>({}));
        if(!active(t))return;
        currentCatalog=getCatalog?.() || currentCatalog;
        status.textContent='';
        if(!ready){
          ready=true;
          body.replaceChildren(actions,groups);
          button(actions,uiText('浏览频道'),browse);button(actions,uiText('创建频道'),()=>composeChannel(false));button(actions,uiText('发起私聊'),()=>composeChannel(true));
          button(actions,uiText('刷新列表'),refresh);
        }
        const joined=data.channels.filter(j=>channelValid(j?.channel) && j.channel.archivedAt==null);
        const next=JSON.stringify([joined,currentCatalog.teammates]);
        if(signature===next)return;
        const focused=groups.contains(document.activeElement) ? document.activeElement.dataset.channel : null;
        signature=next;groups.replaceChildren();
        for(const dm of [false,true]){
          const group=el('section',null,'agent-group');groups.append(group);group.append(el('h4',dm?uiText('私聊'):uiText('频道')));
          const sorted=joined.filter(j=>(j.channel.kind==='dm')===dm);
          sorted.sort((a,b)=>dm ? (b.channel.lastMessageAt??b.channel.createdAt??0)-(a.channel.lastMessageAt??a.channel.createdAt??0) : a.channel.name.localeCompare(b.channel.name));
          for(const entry of sorted){
            const r=entry.read||{}, unread=r.unread ? ' · '+uiText('{count} 条未读',{count:r.unread}) : r.markedUnread ? ' · '+uiText('未读') : '';
            const row=button(group,title(entry.channel)+unread+(r.mentions ? ' · '+uiText('{count} 条提及',{count:r.mentions}) : ''),()=>chat(entry));
            row.className='agent-session-row';row.dataset.channel=entry.channel.id;
            if(focused===entry.channel.id)row.focus({preventScroll:true});
          }
          if(!sorted.length)group.append(el('p',dm?uiText('暂无私聊'):uiText('尚未加入频道')));
        }
      }catch(e){
        if(!active(t))return;
        if(!ready && [404,501].includes(e.status)){
          status.textContent=uiText('此服务器尚未提供团队消息。');return;
        }
        status.textContent=describeError(e);
        if(!ready && !body.childElementCount)retry(body,refresh);
      }finally{loading=false;}
    }
    await refresh();
    if(ready && active(t))timer=setInterval(()=>{if(!document.hidden)void refresh();},8000);
  }
  async function browse() {
    const t=screen('browse',uiText('浏览公开频道')),{body,status}=view;
    try {
      const {channels}=await client.request(root+'/channels/browse');
      if(!active(t))return;
      const found=(channels || []).filter(c=>channelValid(c) && c.kind!=='dm' && !c.archivedAt);
      for(const c of found){
        const group=el('section',null,'agent-group');body.append(group);group.append(el('h4',title(c)),el('p',c.topic));
        button(group,uiText('加入 {name}',{name:c.name}),async()=>{
          const item=await client.request(channelPath(c.id)+'/join',{method:'POST',body:{}});
          if(active(t))await chat(item);
        });
      }
      if(!found.length)body.append(el('p',uiText('没有可加入的公开频道')));
    }catch(e){if(active(t)){status.textContent=describeError(e);retry(body,browse);}}
  }
  function peoplePicker(area,caption,choices,limit=Infinity,preselected=[]) {
    const details=el('details');details.append(el('summary',caption));area.append(details);
    const items=[...new Set(choices)].filter(validId).sort((a,b)=>person(a).localeCompare(person(b)));
    const inputs=items.map(id=>{
      const input=field(details,person(id));input.type='checkbox';input.value=id;input.checked=preselected.includes(id);return input;
    });
    if(!items.length)details.append(el('p',uiText('没有可选成员')));
    return ()=>{
      const ids=inputs.filter(c=>c.checked).map(c=>c.value);
      if(ids.length>limit)throw Error(uiText('最多可选择 {count} 位成员。',{count:limit}));
      return ids;
    };
  }
  const teammates=()=> (currentCatalog?.teammates || []).map(u=>u.id).filter(id=>id!==self());
  function channelFields(body,record={}) {
    const name=field(body,uiText('频道名称'));name.value=record.name || '';name.maxLength=80;
    const topic=field(body,uiText('主题'));topic.value=record.topic || '';topic.maxLength=250;
    const visibility=field(body,uiText('可见范围'),'select');options(visibility,[['public',uiText('公开')],['private',uiText('私有')]],record.visibility || 'public');
    return ()=>{
      const normalized=name.value.trim().toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9_-]/g,'');
      if(!normalized)throw Error(uiText('频道名称需要包含英文字母、数字、短横线或下划线。'));
      return {name:normalized,topic:topic.value.trim(),visibility:visibility.value};
    };
  }
  function composeChannel(dm) {
    const t=screen('create',dm?uiText('发起私聊'):uiText('创建频道')),{body}=view;
    const fields=dm ? null : channelFields(body);
    const people=peoplePicker(body,uiText('选择团队成员'),teammates(),dm?8:Infinity);
    let previous,mutation;
    button(body,dm?uiText('开始私聊'):uiText('确认创建'),async()=>{
      const userIds=people();
      if(dm && !userIds.length)throw Error(uiText('请选择至少一位成员。'));
      const data={...fields?.(),userIds},signature=JSON.stringify(data);
      if(signature!==previous){previous=signature;mutation=mutationId();}
      const item=await client.request(root+(dm?'/dms':'/channels'),{method:'POST',body:dm?{userIds}:{...data,mutationId:mutation}});
      if(active(t))await chat(item);
    });
  }
  function messageValid(m,id) {
    return validId(m?.id) && m.channelId===id && validId(m.authorUserId) && Number.isSafeInteger(m.seq) && m.seq>0;
  }
  async function chat(entry) {
    if(!channelValid(entry?.channel))throw Error(uiText('服务器没有返回有效频道。'));
    selected=entry;
    const c=entry.channel, path=channelPath(c.id), t=screen('chat',title(c)),{body,status}=view;
    const actions=host.querySelector(':scope > .agent-toolbar'),log=el('section'),live=replyStatus();
    function toolbarAction(label,glyph,run){
      const action=button(actions,glyph,run);action.className='agent-icon-button';action.title=label;
      action.setAttribute('aria-label',label);return action;
    }
    log.className='channel-log';log.tabIndex=0;log.setAttribute('aria-label',uiText('团队聊天记录'));
    const outgoing=el('div',null,'channel-post own channel-outgoing');outgoing.hidden=true;
    log.append(outgoing);body.append(log,live);
    toolbarAction(uiText('频道详情'),'ⓘ',()=>details(entry));
    let before, reading=false, readSeq=entry.read?.readSeq || 0;
    const rows=new Map(), nodes=new Map();
    const older=toolbarAction(uiText('更早的消息'),'↑',async()=>{await load('older');});older.hidden=true;
    toolbarAction(uiText('刷新消息'),'↻',async()=>{await load('latest');});
    const memberIds=(c.dmUserIds || []).slice();
    function content(m){
      const box=messageBody(m.text,true);
      const names=new Set((Array.isArray(m.mentions)?m.mentions:[]).map(id=>'@'+person(id)));
      if(!names.size)return box;
      const tokens=[...names].sort((a,b)=>b.length-a.length).map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
      const pattern=new RegExp('(?<![\\p{L}\\p{N}_@])(?:'+tokens.join('|')+')(?![\\p{L}\\p{N}_])','gu');
      const walk=document.createTreeWalker(box,NodeFilter.SHOW_TEXT),texts=[];
      while(walk.nextNode())if(!walk.currentNode.parentElement.closest('a,code,pre'))texts.push(walk.currentNode);
      for(const node of texts){
        const fragment=document.createDocumentFragment();let end=0;
        for(const hit of node.data.matchAll(pattern)){
          fragment.append(node.data.slice(end,hit.index),el('mark',hit[0]));end=hit.index+hit[0].length;
        }
        if(end){fragment.append(node.data.slice(end));node.replaceWith(fragment);}
      }
      return box;
    }
    function render(m) {
      const existing=nodes.get(m.id);
      const article=el('article',null,m.authorUserId===self()?'channel-post own':'channel-post');
      const author=m.authorUserId===self()?uiText('你'):person(m.authorUserId);
      const heading=el('strong',author);
      heading.className='channel-author';article.append(heading);
      if(m.status==='deleted')article.append(el('p',uiText('消息已删除')));
      else if(m.text)article.append(content(m));
      if(m.status!=='deleted'){
        renderChannelFiles(article,m.attachments,client,path,()=>active(t));
        if(m.mentions?.length) article.append(el('small',uiText('提及 {names}',{names:m.mentions.map(person).join('、')})));
        const menu=m.text ? messageActions(m.text,null,null) : el('details');
        if(!menu.firstChild)menu.append(el('summary'));
        menu.firstChild.textContent=uiText('消息操作');article.append(menu);
        button(menu,uiText('从此处标为未读'),async()=>{await client.request(path+'/unread',{method:'POST',body:{seq:m.seq}});if(active(t))await list();});
        if(m.authorUserId===self()) {
          button(menu,uiText('编辑消息'),()=>edit(entry,m,memberIds));
          button(menu,uiText('删除消息'),async()=>{
            if(!confirm(uiText('删除这条消息？')))return;
            const data=await client.request(path+'/messages/'+encodeURIComponent(m.id),{method:'DELETE',headers:matched(m.version)});
            if(active(t))merge([data.message]);
          });
        }
      }
      if(Number.isFinite(m.createdAt)){
        const date=new Date(m.createdAt);
        if(Number.isFinite(date.getTime())){
          const time=el('time',date.toLocaleTimeString(document.documentElement.lang,{hour:'2-digit',minute:'2-digit'}));
          time.dateTime=date.toISOString();article.append(time);
        }
      }
      rows.set(m.id,m);nodes.set(m.id,article);
      article.dataset.seq=String(m.seq);article.dataset.message=m.id;
      if(existing)existing.replaceWith(article);
      else if(!outgoing.previousElementSibling || Number(outgoing.previousElementSibling.dataset.seq)<m.seq)outgoing.before(article);
      else log.insertBefore(article,[...log.children].find(child=>Number(child.dataset.seq)>m.seq) || null);
    }
    const unreadFrom=entry.read?.unread || entry.read?.markedUnread ? readSeq+1 : Infinity;
    function separators() {
      let day='',previous,divided=false;
      const named=c.kind!=='dm' || c.dmUserIds?.filter(id=>id!==self()).length>1;
      for(const article of log.querySelectorAll('article[data-seq]')){
        const m=rows.get(article.dataset.message),date=new Date(m.createdAt);
        const current=Number.isFinite(date.getTime())?date.toLocaleDateString(document.documentElement.lang,{year:'numeric',month:'short',day:'numeric'}):'';
        const showDay=current && current!==day;
        const unread=!divided && m.seq>=unreadFrom && m.authorUserId!==self() && m.status!=='deleted';
        const group=showDay || unread || !previous || previous.authorUserId!==m.authorUserId || m.createdAt-previous.createdAt>300000;
        article.classList.toggle('continued',!group);
        article.querySelector('.channel-author').hidden=!(group && named && m.authorUserId!==self());
        const stamp=JSON.stringify([showDay?current:'',unread]);
        if(article.dataset.stamp!==stamp){
          article.querySelector(':scope > .channel-divider')?.remove();
          if(showDay || unread){
            const div=el('div',null,'channel-divider');div.setAttribute('role','separator');
            if(showDay)div.append(el('span',current));if(unread)div.append(el('span',uiText('未读消息'),'unread'));
            article.prepend(div);
          }
          article.dataset.stamp=stamp;
        }
        divided ||= unread;day=current;previous=m;
      }
    }
    function merge(batch) {
      let changed=false;
      for(const m of batch || []){
        if(!messageValid(m,c.id))continue;
        if(JSON.stringify(rows.get(m.id))!==JSON.stringify(m)){render(m);changed=true;}
        if(m.id===pending?.id && m.authorUserId===self())acknowledge(pending);
      }
      if(changed)separators();
    }
    let readPending=false;
    async function markVisible() {
      if(readPending || !active(t) || document.hidden || document.querySelector('dialog[open]'))return;
      const latest=[...rows.values()].sort((a,b)=>b.seq-a.seq)[0];
      const seq=latest?.seq || 0;
      if(seq<Math.max(c.lastSeq || 0,entry.read?.lastSeq || 0) || (seq<=readSeq && !entry.read?.markedUnread))return;
      if(log.scrollHeight-log.scrollTop-log.clientHeight>16)return;
      readPending=true;
      try {
        const result=await client.request(path+'/read',{method:'POST',body:{seq}});
        if(active(t) && result?.read){readSeq=Math.max(readSeq,result.read.readSeq);entry.read=result.read;}
      }finally{readPending=false;}
    }
    async function load(kind) {
      if(reading)return;
      reading=true;
      try{
        const last=[...rows.values()].reduce((max,m)=>Math.max(max,m.seq),0);
        const follow=log.scrollHeight-log.scrollTop-log.clientHeight<32;
        const top=log.scrollTop,height=log.scrollHeight;
        let cursor=last, data;
        do {
          const suffix=kind==='older'?'&beforeSeq='+before:kind==='recent' && cursor?'&afterSeq='+cursor:'';
          data=await client.request(path+'/messages?limit=50'+suffix);
          if(!active(t))return;
          if(!Array.isArray(data?.messages))throw Error(uiText('聊天记录格式无效。'));
          const replies=kind==='recent' ? data.messages.filter(m=>messageValid(m,c.id) && !rows.has(m.id) && m.authorUserId!==self() && m.status!=='deleted').map(m=>m.text) : [];
          merge(data.messages);announceReplies(live,replies);
          if(kind==='older' || kind==='initial' || kind==='latest' && before===undefined){before=data.nextBeforeSeq;older.hidden=!Number.isSafeInteger(before);}
          if(kind!=='recent' || !Number.isSafeInteger(data.nextAfterSeq) || data.nextAfterSeq<=cursor)break;
          cursor=data.nextAfterSeq;
        }while(active(t));
        if(kind==='older') log.scrollTop=top+(log.scrollHeight-height);
        else if(kind==='initial' && log.querySelector('.unread')){
          const divider=log.querySelector('.unread').getBoundingClientRect();
          log.scrollTop+=divider.top-log.getBoundingClientRect().top-log.clientHeight/3;
        }else if(kind==='initial' || follow) log.scrollTop=log.scrollHeight;
        if(kind!=='older')await markVisible();
      }finally{reading=false;}
    }
    const compose=el('section',null,'channel-composer');body.append(compose);
    const draft=field(compose,uiText('消息内容'),'textarea');draft.rows=1;draft.placeholder=uiText('消息内容');draft.parentElement.className='channel-input';
    const mentionsHost=el('div',null,'channel-mentions');compose.append(mentionsHost);
    let store;
    try {store=agentChatStore(client.credentials,'team-channel:'+c.id,localStorage);}catch{}
    let saved={};
    try {saved=store?.read() || {};}catch{}
    let pending=pendingByChannel.get(c.id) || saved.outgoing;
    const restored=saved.draft || {};
    let selectedMentions=pending?.mentions || restored.mentions || [];
    let mentions=()=>selectedMentions;
    const items=pending ? (pending.attachments || []).map(ready=>({ready})) :
      picksByChannel.get(c.id) || [...(restored.attachments || []).map(ready=>({ready})),...(restored.picks || []).map(pick=>({pick}))];
    let sending=false, revision=restored.id || mutationId();
    draft.value=pending?.text || restored.text || '';
    const fileInput=field(compose,uiText('添加附件'));fileInput.type='file';fileInput.multiple=true;fileInput.parentElement.className='channel-file-picker';
    const fileList=el('div',null,'channel-picks');compose.append(fileList);
    function persist(){
      if(pending)return;
      const attachments=items.filter(item=>item.ready).map(item=>item.ready);
      const picks=items.filter(item=>!item.ready).map(item=>item.pick);
      if(items.length)picksByChannel.set(c.id,items);else picksByChannel.delete(c.id);
      selectedMentions=mentions();
      try {store?.update('draft',draft.value || selectedMentions.length || items.length ?
        {id:revision,text:draft.value,mentions:selectedMentions,attachments,picks}:null);}catch{}
    }
    draft.oninput=persist;mentionsHost.onchange=persist;
    function showFiles(){
      fileList.replaceChildren();
      for(const item of items){
        const row=el('div');row.append(el('span',item.ready?.name || item.pick.name));
        if(!item.file && !item.ready)row.append(el('small',uiText('请重新选择附件')));
        if(!pending && !sending)button(row,uiText('移除附件'),()=>{items.splice(items.indexOf(item),1);showFiles();persist();});
        fileList.append(row);
      }
    }
    fileInput.onchange=()=>{
      const files=Array.from(fileInput.files);fileInput.value='';
      const next=[...items];
      for(const file of files){
        const pick={name:file.name,size:file.size,type:file.type};
        const missing=next.findIndex(i=>!i.ready && !i.file && i.pick.name===file.name && i.pick.size===file.size);
        if(missing>=0)next[missing]={file,pick};else next.push({file,pick});
      }
      if(next.length>10){status.textContent=uiText('附件最多 10 个');return;}
      items.splice(0,items.length,...next);showFiles();persist();
    };
    let transmitting=false;
    function pendingState() {
      outgoing.hidden=!pending;outgoing.replaceChildren();
      if(pending){
        if(pending.text)outgoing.append(messageBody(pending.text,true));
        for(const file of pending.attachments || [])outgoing.append(el('p',file.name));
        outgoing.append(el('small',uiText(transmitting?'正在发送':'等待确认')));
      }
      draft.readOnly=!!pending || sending;
      mentionsHost.inert=draft.readOnly;fileInput.disabled=draft.readOnly;
      send.textContent=pending?uiText('重试发送'):uiText('发送消息');
      showFiles();
    }
    function acknowledge(sent) {
      if(pendingByChannel.get(c.id)?.id===sent.id)pendingByChannel.delete(c.id);
      try {store?.update('outgoing',null,sent.mutationId);}catch{}
      if(active(t) && pending?.id===sent.id){
        pending=null;items.length=0;draft.value='';selectedMentions=[];revision=mutationId();
        mentionsHost.querySelectorAll('input').forEach(input=>{input.checked=false;});
        pendingState();
      }
    }
    const send=button(compose,uiText('发送消息'),async()=>{
      if(!pending){
        const text=draft.value.trim();if(!text && !items.length)throw Error(uiText('请填写消息或添加附件'));
        if(items.some(i=>!i.file && !i.ready))throw Error(uiText('请重新选择附件'));
        sending=true;pendingState();
        try{
          for(const item of items){
            if(item.ready)continue;
            status.textContent=uiText('正在上传')+' '+item.file.name;
            item.ready=await uploadChannelFile(client,path,item.file,()=>active(t),count=>{
              if(active(t))status.textContent=uiText('正在上传')+' '+item.file.name+' '+Math.floor(100*count/Math.max(1,item.file.size))+'%';
            });
            persist();
          }
          if(!active(t))return;
          pending={id:mutationId(),mutationId:mutationId(),text,mentions:mentions()};
          if(items.length)pending.attachments=items.map(item=>item.ready);
          picksByChannel.delete(c.id);pendingByChannel.set(c.id,pending);
          try{store?.update('outgoing',pending);store?.update('draft',null,revision);}catch{}
          status.textContent='';
        }finally{sending=false;if(active(t))pendingState();}
      }
      const snapshot=pending;
      transmitting=true;pendingState();
      let data;
      try {
        data=await client.request(path+'/messages',{method:'POST',body:snapshot});
        if(!messageValid(data?.message,c.id) || data.message.id!==snapshot.id)throw Error(uiText('尚未收到有效的消息确认。'));
      } catch(e) {
        if(pending?.id!==snapshot.id)return;
        throw e;
      } finally {transmitting=false;if(active(t))pendingState();}
      acknowledge(snapshot);
      if(!active(t))return;
      merge([data.message]);
      if(document.activeElement===document.body)draft.focus();
      await load('recent');
    });
    send.className='channel-send';
    send.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');draft.onkeydown=e=>{
      if(e.key==='Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)){e.preventDefault();send.click();}
    };
    pendingState();
    const members=async()=>{
      if(c.kind!=='dm'){
        const data=await client.request(path+'/members');
        if(!active(t))return;
        memberIds.push(...(data?.members || []).map(m=>m.userId));
      }
      if(active(t))mentions=peoplePicker(mentionsHost,uiText('提及成员'),memberIds.filter(id=>id!==self()),50,selectedMentions);
    };
    await Promise.all([load('initial').catch(e=>{if(active(t)){status.textContent=describeError(e);retry(actions,()=>load('initial'));}}),
      members().catch(e=>{if(active(t)){status.textContent=describeError(e);retry(mentionsHost,members);}})]);
    if(!active(t))return;
    log.onscroll=()=>{if(!reading)markVisible().catch(e=>{if(active(t))status.textContent=describeError(e);});};
    let tick=0;
    timer=setInterval(()=>{
      if(!active(t) || document.hidden || reading)return;
      // Also re-read the latest page for edits and deletions at existing sequence numbers.
      load(++tick%3===0?'latest':'recent').catch(e=>{if(active(t))status.textContent=describeError(e);});
    },5000);
  }
  function edit(entry,m,memberIds) {
    const t=screen('edit',uiText('编辑消息')),{body}=view;
    const draft=field(body,uiText('消息内容'),'textarea');draft.value=m.text;
    const mentions=peoplePicker(body,uiText('提及成员'),[...memberIds,...(m.mentions||[])].filter(id=>id!==self()),50,m.mentions||[]);
    let previous,mutation;
    button(body,uiText('保存修改'),async()=>{
      const text=draft.value.trim();if(!text && !m.attachments?.length)throw Error(uiText('请输入消息。'));
      const data={text,mentions:mentions()},signature=JSON.stringify(data);
      if(previous!==signature){previous=signature;mutation=mutationId();}
      await client.request(channelPath(entry.channel.id)+'/messages/'+encodeURIComponent(m.id),{method:'PATCH',body:{...data,mutationId:mutation},headers:matched(m.version)});
      if(active(t))await chat(entry);
    });
    button(body,uiText('查看最新消息'),()=>chat(entry));
  }
  async function details(entry) {
    const c=entry.channel, path=channelPath(c.id), t=screen('details',title(c)+' · '+uiText('详情')),{body,status}=view;
    try {
      const [data,members]=await Promise.all([client.request(path),client.request(path+'/members')]);
      if(!active(t))return;
      if(!channelValid(data?.channel) || data.channel.id!==c.id || !Array.isArray(members?.members))throw Error(uiText('频道详情格式无效。'));
      entry=data;selected=entry;
      const dm=c.kind==='dm',admin=!dm && entry.membership?.role==='admin';
      if(entry.channel.topic)body.append(el('p',entry.channel.topic));
      const notify=field(body,uiText('通知'),'select');options(notify,[['all',uiText('所有消息')],['mentions',uiText('仅提及')],['none',uiText('静音')]],entry.membership?.notify || (dm?'all':'mentions'));
      button(body,uiText('保存通知'),async()=>{
        const result=await client.request(path+'/membership',{method:'PATCH',body:{notify:notify.value}});
        if(active(t)){entry.membership=result.membership;status.textContent=uiText('已更新通知');}
      });
      button(body,uiText('标为未读'),async()=>{await client.request(path+'/unread',{method:'POST',body:{}});if(active(t))await list();});
      if(admin){
        const fields=channelFields(body,entry.channel);
        const change=async patch=>{
          await client.request(path,{method:'PATCH',body:{...patch,mutationId:mutationId()},headers:matched(entry.channel.version)});
          if(active(t))await (patch.archived ? list() : details(entry));
        };
        button(body,uiText('保存频道'),()=>change(fields()));
        button(body,uiText('归档频道'),async()=>{if(confirm(uiText('归档这个频道？')))await change({archived:true});});
      }
      const group=el('section',null,'agent-group');body.append(group);group.append(el('h4',uiText('频道成员')));
      const ids=members.members.map(m=>m.userId);
      for(const m of members.members.filter(m=>validId(m.userId))){
        group.append(el('p',person(m.userId)+(m.role==='admin'?' · '+uiText('管理员'):'')));
        if(admin && m.userId!==self())button(group,uiText('移除 {name}',{name:person(m.userId)}),async()=>{
          if(!confirm(uiText('从频道移除 {name}？',{name:person(m.userId)})))return;
          await client.request(path+'/members/'+encodeURIComponent(m.userId),{method:'DELETE'});
          if(active(t))await details(entry);
        });
      }
      if(!dm){
        const people=peoplePicker(body,uiText('添加成员'),teammates().filter(id=>!ids.includes(id)));
        button(body,uiText('确认添加'),async()=>{
          const userIds=people();if(!userIds.length)throw Error(uiText('请选择成员。'));
          await client.request(path+'/members',{method:'POST',body:{userIds,mutationId:mutationId()}});
          if(active(t))await details(entry);
        });
        button(body,uiText('离开频道'),async()=>{
          if(!confirm(uiText('离开 {name}？',{name:title(c)})))return;
          await client.request(path+'/leave',{method:'POST',body:{}});
          if(active(t))await list();
        });
      }
      button(body,uiText('刷新详情'),()=>details(entry));
    }catch(e){if(active(t)){status.textContent=describeError(e);retry(body,()=>details(entry));}}
  }
  function back() {
    if(!view || view.page==='list')return false;
    if(['edit','details'].includes(view.page) && selected)void chat(selected);
    else void list();
    return true;
  }
  return {open:list,back,dispose(){disposed=true;ticket++;clearInterval(timer);pendingByChannel.clear();picksByChannel.clear();host.replaceChildren();}};
}
