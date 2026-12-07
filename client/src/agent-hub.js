import { agentFaces } from './agent-photos.js';
import { mountHomeDrawer } from './home-drawer.js';
import { mountAgentMessaging } from './agent-messaging.js';
import { archivedAgents, isArchived } from './agent-catalog.js';
import { configurationChanges } from './run-configuration.js';
import { announceReplies, focusHeading, replyStatus, restoreLostFocus } from './accessibility.js';
import { agentChatStore } from './agent-chat-store.js';
import { watchAgentDraft } from './agent-draft.js';
import { mountBotSettings } from './bot-settings.js';
import { mountCloudProviders } from './cloud-providers.js';
import { mountPhotoEditor } from './photo-editor.js';
import { mountAgentDiscovery } from './agent-discovery.js';
import { mountAgentProviders } from './agent-providers.js';
import { mountGuestOwner } from './guest-owner.js';
import { t } from './locale.js';
import { secretPrompt } from './agent-secret.js';
import { streamMedia } from './stream-media.js';
import { toolPresentation } from './tool-presentation.js';
import { shareTarget } from './incoming-share.js';
import { revokeCloudCredential } from './cloud-account.js';
import { AgentDirectory } from './agent-directory.js';
import { mountCloudHub } from './cloud-hub.js';
import { generatedLabel, messageActions, shareBody } from './message-actions.js';
import { genUi, messageBody } from './rich-message.js';
import { uploadAgentFile, mediaButton } from './agent-media.js';
import { unb64 } from './crypto.js';
import { TeamClient, beginOAuth, callbackCode, teamMethods, serverInvite, teamExchange } from './team-auth.js';
import { agentTransport } from './agent-connection.js';
import { mountTeamTools } from './team-tools.js';
import { mountAgentCall } from './agent-call.js';
import { mountChatWorkspace } from './agent-chat-files.js';
import { AgentClient, AgentPair, parseAgentLink } from './agent-connection.js';
import { random } from './crypto.js';

function node(tag, text) {
  const item = document.createElement(tag);
  if (text != null) item.textContent = text;
  return item;
}
function styled(tag, name, text) {
  const el = node(tag, text);
  el.className = name;
  return el;
}
function icon(name) {
  const paths = {
    back:'M15 18l-6-6 6-6', down:'m6 9 6 6 6-6', plus:'M12 5v14M5 12h14', compose:'M19 12v8H4V5h9m1 5-3 1 1-3 6-6 2 2z',
    voice:'M5 10v4m4-7v10m4-13v16m4-14v12m4-9v6',
    send:'M12 19V5m-6 6 6-6 6 6',
    settings:'M4 7h8m4 0h4M4 17h2m4 0h10M14 4v6M8 14v6',
    workspace:'M3 7V5h6l2 2h10v12H3z', more:'M5 12h.01M12 12h.01M19 12h.01',
    feed:'M5 20v-8m7 8V4m7 16V9', search:'M16.5 16.5 21 21M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    chat:'M4 4h16v12H9l-5 4z',
    server:'M4 4h16v7H4zM4 14h16v6H4zM7 8h1M7 17h1'
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path = document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); svg.classList.add('agent-icon');
  path.setAttribute('d',paths[name]); svg.append(path);
  return svg;
}
function iconButton(button, name, label) {
  button.setAttribute('aria-label',label); button.title=label;
  button.classList.add('agent-icon-button'); button.replaceChildren(icon(name));
  return button;
}
function field(area, text, tag) {
  const label = node('label', text), input = node(tag);
  label.append(input); area.append(label); return input;
}
function option(input, value, label) {
  const item = node('option', label); item.value = value; input.append(item);
}
function newMessageId() {
  return 'm' + Array.from(random(12), n => n.toString(16).padStart(2,'0')).join('');
}
function agentModes(raw) {
  const config = raw?.config || raw || {}, modes = [];
  for (const [providerId, provider] of Object.entries(config.providers || {})) {
    if (provider.hidden || provider.enabled === false) continue;
    for (const ref of provider.models || []) {
      if (!ref.id || ref.hidden || ref.enabled === false) continue;
      const model = {...config.models?.[ref.id], ...ref};
      modes.push({providerId, providerName:provider.name || providerId, modelId:ref.id, modelName:model.name || ref.id, name:(provider.name || providerId)+' · '+(model.name || ref.id),
        efforts:model.efforts || [], defaultEffort:model.defaultEffort || 'medium',
        tiers:model.serviceTierOptions || (model.serviceTiers || []).map(id=>({id,label:id}))});
    }
  }
  return {modes,defaults:config.defaults || {}};
}
function displayMessage(m, client, path, compose, authorLabel) {
  const article = node('article');
  article.className = 'message ' + (authorLabel ? 'teammate' : m.role === 'user' ? 'user' : 'agent');
  const roleName=authorLabel || {user:t('你'),agent:t('助手'),assistant:t('助手'),system:t('系统')}[m.role] || m.role || t('助手');
  article.append(node('small',roleName+(m.status==='pending'?' · '+t('等待处理'):'')));
  const parts = [];
  for (const b of m.content || []) {
    const part = {text: b.text || b.presentation?.command || b.type, generated: false};
    parts.push(part);
    if (b.type === 'configuration') {
      for (const line of b.configurationLines || []) article.append(styled('p','agent-config-notice',line));
      continue;
    }
    const p = b.presentation;
    if (p?.type === 'gen_ui' || b.type === 'gen_ui') {
      article.append(genUi(p?.document || b.document, compose)); continue;
    }
    const media = (item, route) => {
      const read = headers => client.request(route, {responseType:'bytes', headers});
      return streamMedia(item.name, item.mimeType, item.size, read) || mediaButton(item.name, item.mimeType, () => read({}));
    };
    const callId = b.id || b.toolCallId;
    if (p?.type === 'media' && Array.isArray(p.items) && callId) {
      p.items.forEach((item,index) => article.append(media(item,path+'/tool-calls/'+encodeURIComponent(callId)+'/media/'+index)));
      continue;
    }
    if (b.type === 'file' && b.attachment) {
      article.append(media(b,path+'/attachments/'+encodeURIComponent(b.attachment))); continue;
    }
    if (b.type === 'tool_call' && p) {
      const view = toolPresentation(b);
      if (view) { article.append(view); continue; }
    }
    if (b.type === 'image' && b.data) {
      article.append(mediaButton(t('查看图片'),b.mimeType,()=>unb64(b.data))); continue;
    }
    if (typeof b.text === 'string') {
      part.generated = !authorLabel && ['agent', 'assistant'].includes(m.role) && b.type === 'text' && !!b.text.trim();
      if (part.generated) article.append(generatedLabel());
      article.append(messageBody(b.text,m.role!=='user')); continue;
    }
    article.append(node('pre', b.text ?? (p?.command ? [p.command,p.output].filter(Boolean).join('\n') : null)
      ?? (b.type === 'image' ? '[图片]' : JSON.stringify(b,null,2))));
  }
  if (m.content?.length && m.content.every(b=>b.type === 'configuration')) {
    article.firstChild.remove();
    article.className='agent-config-record';
    article.hidden=!article.childElementCount;
    return article;
  }
  const actions=messageActions(parts.map(part=>part.text).join('\n'),m,m.createdAt,shareBody(parts));
  const summary=actions.querySelector('summary');summary.setAttribute('aria-label',t('消息详情'));summary.title=t('消息详情');
  summary.replaceChildren(icon('more'));
  article.append(actions);
  return article;
}

function questionForm(area, q, button, answer, client) {
  area.replaceChildren();
  if (!q || q.status !== 'pending' || !q.questions?.length) return;
  if(q.questions.some(p=>p.secretRequest)){
    if(q.questions.length!==1){area.append(node('p',t('此凭据请求格式不受支持')));return;}
    secretPrompt(area,q.questions[0],{client,node,field,button,newId:newMessageId,answer});return;
  }
  const sender = q.permissionRequest?.serverTitle || q.permissionRequest?.server;
  area.append(node('h4', sender ? t('权限请求 · {sender}',{sender}) : t('等待你的答复')));
  if (q.context) area.append(node('pre',q.context));
  const readers = [];
  for (const prompt of q.questions) {
    const group = node('fieldset'); area.append(group);
    group.append(node('legend',[prompt.header,prompt.question].filter(Boolean).join(' · ')));
    const choices = [];
    for (const choice of prompt.options || []) {
      const label=node('label'), input=node('input');
      input.type = prompt.multiSelect ? 'checkbox' : 'radio';
      input.style.width='auto'; input.name=q.id+':'+prompt.id;
      input.value=choice.label;
      label.append(input,document.createTextNode(' '+[choice.label,choice.description].filter(Boolean).join(' · ')));
      group.append(label); choices.push(input);
    }
    const free = prompt.options?.length && (sender || q.permissionRequest) ? null : field(group,t('自定义回答'),'input');
    readers.push([prompt.id,()=>{
      const selected=choices.filter(input=>input.checked).map(input=>input.value);
      if (free?.value.trim()) return prompt.multiSelect ? [...selected,free.value.trim()] : [free.value.trim()];
      return selected;
    }]);
  }
  button(area,t('提交答复'),async ()=>{
    const answers={};
    for (const [id,read] of readers) {
      const result=read();
      if (!result.length) throw Error(t('请回答所有问题后提交'));
      answers[id]=result;
    }
    await answer(answers);
  });
}

export function mountAgentHub(host, {scan,load,save,clear,transport=agentTransport,mountWorkspace,authForm,openExternal,takeOAuthCallback,cloudStore} = {}) {
  const panel = styled('details','agent-panel'), main = styled('section','agent-content'), status = styled('p','agent-status');
  const directory=new AgentDirectory({load,save,clear}), servers=node('section');
  panel.append(node('summary',t('Happy Agent 直连')),status,servers,main); host.replaceChildren(panel);
  status.setAttribute('role','status');
  let agent, pendingPair, stopWorkspace, timer, generation = 0, stopped = false;
  function valid(id) { return !stopped && generation === id; }
  let agentCall, oauthHandler, messaging;
  let chatDraft, goBack, releaseDrawer;
  function setPage(page, title) {
    host.dataset.agentPage=page;
    host.dataset.agentConnected=String(!!agent);
    host.dispatchEvent(new CustomEvent('happy-agent-page',{bubbles:true,detail:{page,title,connected:!!agent}}));
  }
  const routeTo = route => window.dispatchEvent(new CustomEvent('happy-route',{detail:route}));
  function backEvent(e) {
    if (e.type==='happy-back' && !document.querySelector('.app[data-route="agent"]')) return;
    if (goBack?.()) e.preventDefault();
  }
  const openPanel = () => {panel.open=true;};
  host.addEventListener('happy-agent-open',openPanel);
  host.addEventListener('happy-agent-back',backEvent);
  window.addEventListener('happy-back',backEvent);
  function closeDraft() {chatDraft?.dispose();chatDraft=null;}
  function resetView() {
    messaging?.dispose(); messaging=null;
    goBack=null; panel.insertBefore(status,main);
    closeDraft();releaseDrawer?.();releaseDrawer=null;
    oauthHandler=null; agentCall?.dispose(); agentCall=null;
    generation++;
    clearInterval(timer); stopWorkspace?.(); stopWorkspace=null;
    main.replaceChildren(); status.textContent='';
    return generation;
  }
  function button(area, label, run, focusAfter) {
    const b = node('button',label); area.append(b); b.type='button';
    b.onclick = async () => {
      const source=document.activeElement;
      b.disabled = true;
      try { await run(); }
      catch (e) { if (!stopped && panel.contains(b)) status.textContent=e.message; }
      finally {
        b.disabled = b.dataset.unavailable==='true';
        if(focusAfter)restoreLostFocus(focusAfter(source));
      }
    };
    return b;
  }
  function detach() {
    if(agent) agent.disposed=true;
    agent=null;
    void pendingPair?.reject(); pendingPair=null;
    resetView();
  }
  async function selectServer(id) {
    const result=await directory.select(id);
    if(stopped || directory.state.active!==id) return;
    detach();
    if(result.entry) await connected(result.entry,result.persisted?'':t('本次选择仅保留至关闭应用'));
    else {login(); if(!result.persisted) status.textContent=t('本次选择仅保留至关闭应用');}
  }
  async function removeServers(matches) {
    const removed=directory.state.entries.filter(matches), active=removed.some(e=>e.id===directory.state.active);
    await directory.remove(matches);
    if(stopped)return;
    if(active){detach();login();} else drawServers();
    await Promise.all(removed.filter(e=>e.credentials.cloud).map(async e=>{
      try { await revokeCloudCredential(e.credentials.oauth,authForm); }
      catch { if(!stopped) status.textContent=t('本机已移除连接，云端未确认撤销登录'); }
    }));
  }
  function drawServers() {
    servers.replaceChildren();
    if(!directory.state.entries.length) return;
    const details=node('details');details.append(node('summary',t('已保存的服务器')));servers.append(details);
    for(const {id,credentials:c} of directory.state.entries) {
      const row=node('div');details.append(row);
      row.append(node('p',[c.name || 'Agent',c.origin || t('Tailcat 私有连接'),c.memberId].filter(Boolean).join(' · ')));
      button(row,id===directory.state.active && agent?t('重新连接'):t('打开服务器'),()=>selectServer(id));
      button(row,t('从本机移除'),async()=>{
        if(!window.confirm(t('移除 {name} 的已保存连接？',{name:c.name || t('服务器')})))return;
        await removeServers(e=>e.id===id);
      });
    }
  }
  async function addServer(credentials,ticket) {
    const result=await directory.add(credentials);
    if(!valid(ticket) || result.entry.id!==directory.state.active)return;
    detach();
    await connected(result.entry,result.persisted?'':t('当前连接仅保留至关闭应用'));
  }
  function login() {
    resetView(); setPage('connect',t('连接服务器')); panel.insertBefore(servers,main); drawServers();
    const intro=styled('div','agent-login-intro');
    intro.append(icon('server'),node('h2',t('连接服务器')));
    main.append(intro);
    const code = field(main,t('桌面 Agent 的配对链接'),'input');
    code.autocomplete='off'; code.spellcheck=false; code.type='password';
    const input = () => { const raw=code.value; code.value=''; return pair(raw); };
    button(main,t('连接 Agent'),input);
    if (scan) button(main,t('扫描 Agent 二维码'),async () => pair(await scan()));
  }
  async function pair(raw) {
    if (/^(?:happy:\/\/cloud|https:\/\/happybases\.com)\/join[?#]/.test(raw.trim())) { routeTo('cloud'); return cloud.openInvite(raw); }
    const invite=/^happy:\/\/[a-z][a-z0-9]{23}\/server[?]/.test(raw.trim()) ? serverInvite(raw) : null;
    // Invalid scans leave an existing connection usable.
    const parsed = invite ? null : parseAgentLink(raw);
    routeTo('agent');
    if(agent) {
      if(!window.confirm(t('暂时断开当前服务器并添加新连接？')))return;
      await selectServer(null);
    }
    if(invite) return teamLogin(invite);
    void pendingPair?.reject();
    const ticket = resetView(), flow = new AgentPair(parsed,transport);
    setPage('connect',parsed.name);
    pendingPair=flow; panel.open=true;
    status.textContent=t('正在连接 {name}',{name:parsed.name});
    goBack=()=>{void flow.reject();pendingPair=null;login();return true;};
    button(main,t('取消配对'),goBack);
    try {
      const emoji = await flow.start();
      if (!valid(ticket)) return;
      status.textContent=t('与桌面核对四枚表情');
      main.prepend(node('h3',parsed.name),node('p',emoji.join('　')));
      button(main,t('表情一致，确认配对'),async () => {
        try {
          status.textContent=t('等待桌面确认');
          const credentials=await flow.confirm();
          if (!valid(ticket)) return;
          pendingPair=null;
          await addServer(credentials,ticket);
        } catch(e) {
          if (valid(ticket)) { void flow.reject(); pendingPair=null; login(); status.textContent=e.message; }
        }
      });
    } catch(e) {
      if (valid(ticket)) { void flow.reject(); pendingPair=null; login(); status.textContent=e.message; }
    }
  }
  async function teamLogin(invite) {
    void pendingPair?.reject(); pendingPair=null;
    const ticket=resetView(); panel.open=true; setPage('connect',t('团队登录'));
    goBack=()=>{login();return true;};
    button(main,t('取消团队登录'),login);
    status.textContent=t('读取 {origin} 的登录方式',{origin:invite.origin});
    try {
      const methods=await teamMethods(invite,transport);
      if (!valid(ticket)) return;
      main.append(node('p',invite.origin));
      const providers=field(main,t('团队登录方式'),'select');
      for(const m of methods) option(providers,m.id,m.name+' · '+new URL(m.authorizationUrl).host);
      button(main,t('启动浏览器登录'),async ()=>{
        const pending=beginOAuth(methods.find(m=>m.id===providers.value));
        main.replaceChildren(); button(main,t('取消团队登录'),login);
        status.textContent=t('在系统浏览器完成授权，然后返回 Happy Harmony');
        const authLink=field(main,t('系统浏览器授权地址'),'input');
        authLink.readOnly=true; authLink.value=pending.url;
        const callback=field(main,t('手动粘贴本次 happy://oauth/callback 回调'),'input'); callback.type='password'; callback.autocomplete='off';
        let used=false;
        const exchange=async raw=>{
          if (!valid(ticket) || used) return;
          callbackCode(pending,raw);
          used=true; callback.value=''; oauthHandler=null;
          const credentials=await teamExchange(invite,pending,raw,authForm);
          if (!valid(ticket)) return;
          const check=new TeamClient(credentials,{transport,authForm});
          const auth=await check.verify();
          if (!valid(ticket)) return;
          async function finish() {
            const result=await check.verify();
            if (!result.userId) throw Error(t('团队资料仍需补全'));
            if (!valid(ticket)) return;
            await addServer({...check.credentials,memberId:result.userId},ticket);
          }
          if (auth.userId) return finish();
          main.replaceChildren(); button(main,t('取消团队登录'),login);
          const name=field(main,t('新团队成员的显示名称'),'input');
          button(main,t('保存资料并加入'),async ()=>{
            if (!name.value.trim()) throw Error(t('请输入显示名称'));
            await check.request('/v0/profile',{method:'PATCH',body:{name:name.value.trim()}});
            await finish();
          });
        };
        oauthHandler=raw=>exchange(raw).catch(e=>{if(valid(ticket)) status.textContent=e.message;});
        button(main,t('使用回调登录'),()=>exchange(callback.value.trim()));
        if(openExternal) await openExternal(pending.url);
        const stored=takeOAuthCallback?.();
        if(stored && oauthHandler) await oauthHandler(stored);
      });
    } catch(e) {
      if(valid(ticket)) status.textContent=e.status===404?t('此服务器未启用团队 SSO'):e.status===401||e.status===403?t('边缘认证阻止了团队登录发现'):e.message;
    }
  }
  function receiveOAuth(event) {
    const stored=takeOAuthCallback?.();
    const raw=event.detail?.url || stored;
    if(raw) void cloud.callback(raw).then(handled=>{if(!handled && oauthHandler) return oauthHandler(raw);});
  }
  window.addEventListener('harmony-oauth',receiveOAuth);
  async function connected(entry, note='') {
    const {credentials,id}=entry;
    agent=credentials.oauth ? new TeamClient(credentials,{transport,authForm,save:c=>directory.update(id,c)}) : new AgentClient(credentials,transport);
    drawServers();
    const ticket=resetView(), active=agent;
    let archivedIds=new Set(), archivedTasks=new Set(), viewerId, names=new Map();
    const requestedNames=new Set(), renderFace=agentFaces(active);
    let memberPhotos=new Map();
    function peerAuthor(message) {
      const author=message.metadata?.userId;
      return message.role==='user' && typeof author==='string' && author && author!==viewerId ? author : null;
    }
    status.textContent=note;
    const serverName=credentials.name || credentials.origin || 'Agent';
    const home=styled('section','agent-home'), chat=styled('section','agent-chat');
    const settings=styled('section','agent-server-settings'), extras=styled('section','agent-workspaces');
    const feed=styled('section','agent-activity');
    const messageView=styled('section','agent-messaging');
    const views={home,chat,settings,workspace:extras,feed,messaging:messageView};
    let latestBootstrap;
    const list=styled('section','agent-session-list'), top=styled('div','agent-toolbar');
    const calls=styled('div','agent-calls');
    const menu=styled('div','agent-server-menu');menu.hidden=true;
    const ancestors=[];
    let activated;
    for(const view of Object.values(views)) view.addEventListener('click',e=>{
      const control=e.target.closest('button,summary');if(control)activated=control;
    },true);
    let catalog, currentChat=0, destinations=[], pendingWork, currentComposer;
    function show(page,title,remember=true) {
      const previous=host.dataset.agentPage;
      if(previous==='messaging' && page!==previous) {messaging?.dispose(); messaging=null;}
      if(page==='home')ancestors.length=0;
      else if(remember && previous!==page && views[previous]){
        const view=views[previous];
        const focus=view.contains(document.activeElement)?document.activeElement:view.contains(activated)?activated:null;
        ancestors.push({page:previous,focus});
      }
      setMenu(false);
      if(page!=='chat') panel.insertBefore(status,main);
      for (const [key,view] of Object.entries(views)) view.hidden=key!==page;
      setPage(page,title || serverName);
    }
    function backHome() {
      if(host.dataset.agentPage==='messaging' && messaging?.back()) return true;
      if(host.dataset.agentPage==='home'){
        if(!menu.hidden){setMenu(false);identity.focus();return true;}
        if(create.open){create.open=false;return true;}
        const search=discovery.querySelector('details');
        if(search?.open){search.open=false;find.focus();return true;}
        return false;
      }
      const openTools=chat.querySelector('.agent-composer-tools:not([hidden])');
      if(!chat.hidden && openTools){
        const opener=openTools.dataset.pane==='model'?'.agent-mode-chip':'.agent-tools-toggle';
        chat.querySelector(opener).click();return true;
      }
      return previousView();
    }
    function previousView() {
      const prior=ancestors.pop();
      show(prior?.page || 'home',prior?.page==='feed'?t('活动动态'):undefined,false);
      agentCall?.focus(null);
      if(prior?.focus?.isConnected)prior.focus.focus({preventScroll:true});
      return true;
    }
    goBack=backHome;
    function heading(view, title) {
      const bar=styled('div','agent-toolbar');
      iconButton(button(bar,t('返回'),previousView),'back',t('返回上一级'));
      bar.append(node('h3',title));view.prepend(bar);return bar;
    }
    heading(settings,t('服务器设置'));heading(extras,t('工作区'));heading(feed,t('活动动态'));
    const botTools=node('section');
    settings.append(node('p',credentials.origin || t('Tailcat 私有连接')),servers,botTools);
    if(document.getElementById('shell-bar')) {
      iconButton(button(top,t('返回'),()=>window.happyGoBack?.()),'back',t('返回')).classList.add('agent-home-return');
    }
    const identity=button(top,serverName,()=>setMenu(menu.hidden));
    identity.className='agent-server-identity';
    identity.setAttribute('aria-label',t('切换服务器'));identity.setAttribute('aria-expanded','false');
    identity.replaceChildren(styled('span','agent-avatar',Array.from(serverName)[0].toUpperCase()),node('span',serverName),icon('down'));
    const serverHeading=node('h3');serverHeading.setAttribute('aria-label',serverName);identity.before(serverHeading);serverHeading.append(identity);
    top.append(menu);
    function setMenu(open) {
      menu.hidden=!open; identity.setAttribute('aria-expanded',String(open));
      if(!open)return;
      menu.replaceChildren();
      for(const entry of directory.state.entries){
        const name=entry.credentials.name || entry.credentials.origin || 'Agent';
        const item=button(menu,name,()=>selectServer(entry.id));
        if(entry.id===directory.state.active){item.setAttribute('aria-current','true');item.append(node('span','✓'));}
      }
      button(menu,t('添加服务器'),()=>selectServer(null)).prepend(icon('plus'));
      button(menu,t('已保存的服务器'),()=>{
        show('settings',t('服务器设置'));servers.querySelector('details').open=true;
      }).prepend(icon('server'));
    }
    top.addEventListener('focusout',e=>{if(!menu.hidden && e.relatedTarget && !top.contains(e.relatedTarget))setMenu(false);});
    home.addEventListener('click',e=>{if(!menu.hidden && !identity.contains(e.target) && !menu.contains(e.target))setMenu(false);});
    const navigation=styled('div','agent-home-actions');
    top.append(navigation);
    const discovery=styled('div','agent-discovery');
    const find=button(navigation,t('全局搜索'),()=>{
      const search=discovery.querySelector('details');search.open=!search.open;
      if(search.open)search.querySelector('input').focus();
    });
    iconButton(find,'search',t('全局搜索'));
    iconButton(button(navigation,t('服务器设置'),()=>show('settings',t('服务器设置'))),'settings',t('服务器设置'));
    const shortcuts=styled('div','agent-shortcuts');
    if(mountWorkspace){
      button(shortcuts,t('工作区'),()=>show('workspace',t('工作区'))).prepend(icon('workspace'));
      button(shortcuts,t('文稿与清单'),()=>{
        show('workspace',t('工作区'));return stopWorkspace?.openCatalog?.();
      }).prepend(icon('chat'));
    }
    button(shortcuts,t('活动动态'),()=>{
      show('feed',t('活动动态'));feed.querySelector('details').open=true;
    }).prepend(icon('feed'));
    if(credentials.cloud) {
      button(shortcuts,t('频道与私聊'),()=>{
        show('messaging',t('频道与私聊'));
        messaging=mountAgentMessaging(messageView,active,{
          isActive:()=>valid(ticket) && host.dataset.agentPage==='messaging' && !host.closest('[data-screen]')?.hidden,
          getCatalog:()=>latestBootstrap, onBack:previousView
        });
        return messaging.open();
      }).prepend(icon('chat'));
    }
    home.append(top,discovery,shortcuts);
    const place=(page,title)=>{
      show(page,title);
      focusHeading(views[page].querySelector('h3'));
      if(page==='feed')feed.querySelector('details').open=true;
    };
    releaseDrawer=mountHomeDrawer(home,top,{
      id:'agent-home-drawer',title:serverName,available:()=>host.dataset.agentPage==='home' && menu.hidden,
      places:[{icon:'home',label:'首页',current:true,run:()=>{}},
        ...(mountWorkspace?[{icon:'folder',label:'工作区',run:()=>place('workspace',t('工作区'))}]:[]),
        {icon:'activity',label:'活动动态',run:()=>place('feed',t('活动动态'))}],
      connections:()=>[...directory.state.entries.map(entry=>({raw:true,label:entry.credentials.name || entry.credentials.origin || 'Agent',
        current:entry.id===directory.state.active,run:()=>selectServer(entry.id)})),
        {label:'添加服务器',run:()=>selectServer(null)},
        {label:'Happy CLI',run:()=>routeTo(document.querySelector('.app')?.dataset.signed==='true'?'sessions':'computer')},
        {label:'Happy Cloud',run:()=>routeTo('cloud')}],
      settings:{icon:'settings',label:'服务器设置',run:()=>place('settings',t('服务器设置'))}
    });
    main.append(home,chat,settings,extras,feed,messageView); show('home');
    agentCall=mountAgentCall(calls,active,openChat,()=>{show('home');agentCall.focus(null);});
    button(settings,t('断开 Agent'),()=>selectServer(null));
    const refresh=async () => {
      let result;
      try { result=await active.request('/v0/bootstrap/desktop'); }
      catch(e) {
        if(valid(ticket) && (e.status===401 || (!credentials.oauth && e.status===403))){
          await selectServer(null);
          if(!agent)status.textContent=t('服务器拒绝了该设备的连接，请重新配对或登录');
          return;
        }
        throw e;
      }
      if (!valid(ticket)) return;
      latestBootstrap=result;
      catalog=agentModes(result.config || await active.request('/v0/config'));
      if (!valid(ticket)) return;
      archivedIds=archivedAgents(result);
      archivedTasks=new Set((result.tasks || []).filter(isArchived).map(task=>task.id));
      viewerId=result.profile?.userId;
      names=new Map((result.teammates || []).filter(p=>p?.id && typeof p.name==='string' && p.name.trim()).map(p=>[p.id,p.name.trim()]));
      memberPhotos=new Map((result.teammates || []).filter(p=>p?.id && p.photo).map(p=>[p.id,p.photo]));
      requestedNames.clear();
      destinations = [...new Map([...(result.projects || []),...(result.workspaces || [])].filter(w=>!isArchived(w) && !w.taskId && !w.botId && !w.subtaskAgentId).map(w=>[w.id,w])).values()];
      agentCall.update(result,catalog,archivedIds);
      list.replaceChildren();botTools.replaceChildren();
      const seen=new Set();
      function draw(parent, item, depth=0) {
        if (!item?.id || archivedIds.has(item.id) || seen.has(item.id)) return;
        seen.add(item.id);
        const name=item.title || item.id, row=button(parent,name,()=>openChat(item));
        row.className='agent-session-row';row.setAttribute('aria-label',name);
        row.style.setProperty('--depth',String(Math.min(depth,3)));
        const mark=styled('span','agent-row-icon');
        mark.dataset.tone=String([...item.id].reduce((n,ch)=>(n+ch.codePointAt(0))%5,0));
        mark.append(icon('chat'));row.replaceChildren(mark,styled('span','agent-session-title',name));
        const state=item.pendingQuestionId || ['needsInput','needs_input'].includes(item.status) ? t('等待答复')
          : item.wait ? t('等待中') : item.retrying ? t('正在重试')
          : item.working || ['running','thinking','working','generating_tools','running_tools'].includes(item.status) ? t('运行中') : '';
        if(state)row.append(styled('small','agent-row-state',state));
        if(item.unreadCount || item.unread || item.hasUnread) {
          const count=styled('small','agent-unread',item.unreadCount || '•');count.setAttribute('aria-label',t('未读'));row.append(count);
        }
        for (const sub of item.subtasks || []) draw(parent,sub,depth+1);
      }
      for (const grouping of ['bots','tasks','projects','workspaces']) {
        const group=styled('section','agent-group');
        for (const owner of result[grouping] || []) {
          if (isArchived(owner)) continue;
          const row=styled('div','agent-owner');
          for (const item of owner.agents || []) draw(row,item);
          if (owner.agent) draw(row,owner.agent);
          if (!row.childElementCount && grouping!=='projects') continue;
          const heading=node('h4',owner.name || owner.title || owner.id);if(heading.textContent===row.querySelector('.agent-session-title')?.textContent)heading.className='sr-only';
          row.prepend(heading);group.append(row);
          if(grouping==='bots'){
            const botSection=node('section'),botName=node('h4',owner.name || owner.id);
            mountBotSettings(botSection,active,owner,{node,button,field,newId:newMessageId,onName:text=>{heading.textContent=text;botName.textContent=text;}});
            if(botSection.childElementCount){botSection.prepend(botName);botTools.append(botSection);}
          }
        }
        if(group.childElementCount)list.append(group);
      }
      mountGuestOwner(botTools,(result.bots || []).filter(b=>!isArchived(b) && !archivedIds.has(b.agent?.id || b.agentId)),active,openChat,()=>valid(ticket));
      if (!seen.size) list.append(node('p',t('暂无可访问的会话')));
    };
    button(settings,t('刷新项目与会话'),refresh);
    const dock=styled('div','agent-home-dock');
    const voiceBtn=iconButton(button(dock,t('语音通话'),()=>{
      const voice=calls.querySelector('details'); voice.open=!voice.open;
      if(voice.open)voice.scrollIntoView({block:'nearest'});
    }),'voice',t('语音通话'));
    const create=node('details'); create.append(node('summary',t('创建任务或会话')));
    const createBtn=iconButton(button(dock,t('创建任务或会话'),()=>{
      create.open=!create.open;
      if(create.open)title.focus();
    }),'compose',t('创建任务或会话'));
    create.ontoggle=()=>createBtn.setAttribute('aria-expanded',String(create.open));
    calls.querySelector('details').addEventListener('toggle',e=>voiceBtn.setAttribute('aria-expanded',String(e.target.open)));
    const kind=field(create,t('创建类型'),'select'), title=field(create,t('名称'),'input');
    option(kind,'task',t('任务')); option(kind,'bot','Bot'); option(kind,'agent',t('项目或工作区会话'));
    const workspace=field(create,t('目标项目或工作区'),'select');
    workspace.parentElement.hidden=true;
    kind.onchange=()=>{
      workspace.replaceChildren();
      for (const dest of destinations) option(workspace,dest.id,dest.name || dest.id);
      workspace.parentElement.hidden=kind.value!=='agent';
    };
    button(create,t('创建并打开'),async ()=>{
      const type=kind.value;
      if (type==='agent' && !workspace.value) throw Error(t('请选择一个活动的项目或工作区'));
      const signature=JSON.stringify([type,title.value,workspace.value]);
      if (!pendingWork || pendingWork.signature !== signature) {
        const id=newMessageId();
        const body=type==='agent' ? {id,workspaceId:workspace.value,...(title.value.trim()?{title:title.value.trim()}:{})}
          : {id,workspaceId:newMessageId(),agentId:newMessageId(),mutationId:newMessageId(),...(title.value.trim()?{name:title.value.trim()}:{})};
        pendingWork={signature,body};
      }
      const result=await active.request('/v0/'+type+'s',{method:'POST',body:pendingWork.body});
      const target=type==='agent' ? result.agent : result[type]?.agent || {id:pendingWork.body.agentId};
      pendingWork=null; if (!valid(ticket)) return;
      title.value=''; create.open=false; await refresh();
      if (valid(ticket) && target?.id) await openChat(target);
    });
    home.append(list,create,calls,dock);create.className='agent-create';
    if (mountWorkspace) {
      stopWorkspace=mountWorkspace(extras,active);
      const root=extras.querySelector('details');if(root){root.open=true;root.classList.add('agent-workspace-root');}
    }
    const discoveryPanels=mountAgentDiscovery(discovery,active,{node,button,field,newId:newMessageId,openChat,hiddenAgent:id=>archivedIds.has(id),hiddenTask:id=>archivedTasks.has(id),openResource:hit=>{
      show('workspace',t('工作区'));return stopWorkspace?.openResource(hit);
    }});
    feed.append(discoveryPanels.feed);
    if(credentials.oauth)mountCloudProviders(settings,active,{node,button,field,newId:newMessageId});
    mountAgentProviders(settings,active,{node,button,field,newId:newMessageId});
    mountTeamTools(settings,active,{button,field,node,newId:newMessageId,leave:()=>removeServers(e=>e.id===id)});
    try { await refresh(); } catch(e) { if (valid(ticket)) status.textContent=e.message; }

    async function openChat(item,ownerPrompt) {
      if(!valid(ticket) || active.disposed)return;
      if(typeof ownerPrompt!=='string')ownerPrompt='';
      const append=(input,text)=>{input.value+=(input.value.trim()?'\n\n':'')+text;input.focus();};
      const name=item.title || item.id;
      show('chat',name);
      agentCall.focus(item.id);
      if(currentComposer?.id===item.id && currentComposer.input.isConnected){
        chatHeaderStatus();
        if(!ownerPrompt){await currentComposer.refresh?.();return;}
        if(currentComposer.input.disabled)throw Error(t('请先处理正在投递的消息'));
        append(currentComposer.input,ownerPrompt);currentComposer.updateSend?.();return;
      }
      currentComposer=null;
      closeDraft();
      const selection=++currentChat;
      const stillHere=()=>valid(ticket) && currentChat===selection;
      clearInterval(timer);
      const path='/v0/agents/'+encodeURIComponent(item.id);
      chat.replaceChildren();
      const chatHeader=heading(chat,name);
      const chatTitle=styled('div','agent-chat-title');chatTitle.append(chatHeader.querySelector('h3'),node('small',serverName));
      chatHeader.append(chatTitle);
      focusHeading(chatTitle.querySelector('h3'));
      function chatHeaderStatus(){const bar=chat.querySelector('.agent-toolbar');bar?.after(status);}
      chatHeaderStatus();
      const scroll=styled('section','agent-transcript');
      scroll.setAttribute('aria-label',t('会话消息'));chat.append(scroll);
      const newReplies=replyStatus(); scroll.after(newReplies);
      const loading=node('p',t('正在加载会话…')); scroll.append(loading);
      let details,initial;
      try {
        [details,initial]=await Promise.all([active.request(path+'/bootstrap'),active.request(path+'/messages?limit=100&omitToolData=true')]);
      } catch(err) {
        if(stillHere()){
          loading.textContent=err.message;
          button(scroll,t('重新加载会话'),()=>openChat(item,ownerPrompt));
        }
        return;
      }
      if (!stillHere()) return;
      loading.remove();
      chatHeader.querySelector('h3').textContent=details.agent?.title || name;
      const messages=styled('div','agent-messages'), rows=new Map(), controls=styled('div','agent-composer'), questions=styled('section','agent-questions');
      const tools=styled('section','agent-composer-tools'); tools.hidden=true;
      tools.id='agent-composer-tools';
      const attachments=styled('div','agent-attachments');
      const preferences=styled('div','agent-preferences');
      tools.append(preferences,attachments);
      function toggleTools(pane) {
        const open=tools.hidden || tools.dataset.pane!==pane;
        tools.dataset.pane=pane;tools.hidden=!open;
        toggle.setAttribute('aria-expanded',String(open && pane==='attachments'));
        modeButton.setAttribute('aria-expanded',String(open && pane==='model'));
        if(open && pane==='model')(tools.querySelector('[aria-pressed="true"]') || model).focus();
        if(!open)(pane==='model'?modeButton:toggle).focus();
      }
      const toggle=iconButton(button(controls,t('会话工具'),()=>toggleTools('attachments')),'plus',t('会话工具'));
      toggle.classList.add('agent-tools-toggle');toggle.setAttribute('aria-controls',tools.id);toggle.setAttribute('aria-expanded','false');
      let displayedQuestion;
      async function refreshQuestion() {
        const response=await active.request(path+'/question');
        if (!stillHere()) return;
        const q=response.question;
        const id=q && q.status==='pending' ? q.id : null;
        if (id===displayedQuestion) return;
        displayedQuestion=id;
        questionForm(questions,q,button,async answers=>{
          await active.request(path+'/question/'+encodeURIComponent(q.id)+'/answer',{method:'POST',body:{answers,mutationId:newMessageId()}});
          if (stillHere()) await refreshQuestion();
        },active);
      }
      const history=button(scroll,t('更早的消息'),()=>updateHistory(true));
      scroll.append(messages); chat.append(questions,tools,controls);
      let older, reading=false; const displayed = new Map();
      function updateAuthor(entry) {
        if(!entry.author)return;
        const name=names.get(entry.author);
        if (name && entry.el.firstChild.textContent!==name+entry.suffix) entry.el.firstChild.textContent=name+entry.suffix;
        let mark=entry.el.querySelector('.agent-person-face');
        if (!mark) { mark=styled('span','agent-person-face');mark.setAttribute('aria-hidden','true');entry.el.append(mark); }
        renderFace(mark,entry.author,name || '·',memberPhotos.get(entry.author));
      }
      async function readAuthors(ids) {
        for (const id of ids) requestedNames.add(id);
        for (let offset=0; offset<ids.length; offset+=100) {
          if (!valid(ticket)) return;
          const batch=ids.slice(offset,offset+100);
          try {
            const result=await active.request('/v0/users?ids='+batch.map(encodeURIComponent).join(','));
            if (!valid(ticket)) return;
            for (const person of result.users || []) {
              if (!batch.includes(person.id)) continue;
              if (person.photo) memberPhotos.set(person.id,person.photo);
              if (typeof person.name==='string' && person.name.trim()) names.set(person.id,person.name.trim());
            }
            if (stillHere()) for (const entry of displayed.values()) updateAuthor(entry);
          } catch {}
        }
      }
      function merge(page, kind, pending=[]) {
        const oldHeight=scroll.scrollHeight;
        const follow=kind==='initial' || scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<70;
        for (const run of page.runs) for (const m of run.messages || []) {
          if (m.id) rows.set(m.id,m);
        }
        for (const m of pending) if (!rows.has(m.id)) rows.set(m.id,m);
        if (kind!=='recent') {
          const cursor=page.runs[0]?.id;
          history.hidden=!page.hasMore || !cursor || cursor===older;
          older=cursor;
        }
        const order=Array.from(rows.values()).sort((a,b)=>a.createdAt-b.createdAt);
        const replies=[], unknownAuthors=new Set();
        let previous=null;
        for (const m of order) {
          const author=peerAuthor(m);
          if (author && !names.has(author) && !requestedNames.has(author) && author.length<=128) unknownAuthors.add(author);
          const key=JSON.stringify(m); let entry=displayed.get(m.id);
          if (!entry || key!==entry.key || entry.author!==author) {
            const text=['agent','assistant'].includes(m.role) && m.content?.filter(b=>b.type==='text' && typeof b.text==='string').map(b=>b.text).join(' ');
            if(kind==='recent' && text && !entry?.hasText) replies.push(text);
            const record=m.content?.some(b=>b.type==='configuration') ? {...m,content:m.content.map(b=>
              b.type==='configuration' ? {...b,configurationLines:configurationChanges(b,catalog?.modes)} : b)} : m;
            const el=displayMessage(record,active,path,value=>{draft.value=value;draft.dispatchEvent(new Event('input',{bubbles:true}));draft.focus();},author ? names.get(author) || (viewerId ? t('团队成员') : t('发言人')) : null);
            if (m.failure && !m.failure.resolution) {
              el.append(node('p',m.failure.message || m.failure.detail || m.failure.kind));
              if (m.failure.kind!=='context_too_long') button(el,t('重新运行失败的回合'),async()=>{
                const result=await active.request(path+'/messages/'+encodeURIComponent(m.id)+'/retry',{method:'POST',body:{mutationId:newMessageId()}});
                if(stillHere() && result?.message) {rows.set(result.message.id,result.message);await updateHistory(false);}
              });
            }
            entry?.el.replaceWith(el); entry={key,el,author,suffix:m.status==='pending'?' · '+t('等待处理'):'',hasText:!!text || !!entry?.hasText}; displayed.set(m.id,entry);
          }
          updateAuthor(entry);
          const next=previous ? previous.nextSibling : messages.firstChild;
          if (next!==entry.el) messages.insertBefore(entry.el,next);
          previous=entry.el;
        }
        if (unknownAuthors.size) void readAuthors([...unknownAuthors]);
        announceReplies(newReplies,replies);
        if(kind==='older')scroll.scrollTop+=scroll.scrollHeight-oldHeight;
        else if(follow)scroll.scrollTop=scroll.scrollHeight;
      }
      async function updateHistory(before) {
        if (reading) return;
        reading=true;
        try {
          const p=await active.request(path+'/messages?limit=100&omitToolData=true'+(before?'&before='+encodeURIComponent(older):''));
          if (stillHere()) merge(p,before?'older':'recent');
        } finally { reading=false; }
      }
      merge(initial,'initial',details.pending);
      if (item.unread || item.unreadCount || item.hasUnread) void active.request(path+'/read',{method:'POST',body:{}}).catch(()=>{});
      let localStore, recovered={};
      try {localStore=agentChatStore(active.credentials,item.id,window.localStorage); recovered=localStore.read();}
      catch {if(stillHere())status.textContent=t('无法读取此设备的草稿备份');}
      if(recovered.edit && recovered.edit.updatedAt<(details.draft?.updatedAt || 0)){
        try {localStore?.update('edit',null,recovered.edit.mutationId);} catch {}
        delete recovered.edit;
      }
      const draftState=recovered.edit ? recovered.edit.draft : details.draft?.value;
      const mode=recovered.message?.mode || draftState || details.mode || catalog.defaults;
      const model=field(preferences,t('模型'),'select'), effort=field(preferences,t('推理强度'),'select');
      const tier=field(preferences,t('服务速度'),'select'), access=field(preferences,t('权限模式'),'select');
      const options=[...catalog.modes];
      if (!options.length) preferences.append(node('p',t('此 Agent 未启用可用模型，请在桌面端配置服务商。')));
      options.forEach((choice,i)=>option(model,i,choice.name));
      const chosen=options.findIndex(m=>m.providerId===mode.providerId && m.modelId===mode.modelId);
      if (chosen>=0) model.value=String(chosen);
      function pick(previous) {
        const m=options[Number(model.value)]; effort.replaceChildren(); tier.replaceChildren();
        if (!m) return;
        const values=m.efforts.length?m.efforts:[m.defaultEffort || 'medium'];
        values.forEach(e=>option(effort,e,e));
        effort.value=values.includes(previous?.effort)?previous.effort:(m.defaultEffort || values[0]);
        if (!effort.value) effort.selectedIndex=0;
        option(tier,'',t('默认'));
        m.tiers.filter(t=>t.id).forEach(t=>option(tier,t.id,t.label || t.id));
        if (previous?.serviceTier && m.tiers.some(t=>t.id===previous.serviceTier)) tier.value=previous.serviceTier;
      }
      pick(mode); model.onchange=()=>pick(null);
      const modeButton=button(controls,t('模型与权限'),()=>toggleTools('model'));
      modeButton.setAttribute('aria-controls',tools.id);modeButton.setAttribute('aria-expanded','false');
      modeButton.className='agent-mode-chip';
      function showModel(){
        const active=options[Number(model.value)];
        modeButton.textContent=active?.modelName || t('模型');modeButton.title=model.selectedOptions[0]?.text || t('模型与权限');
        modeButton.setAttribute('aria-label',t('模型与权限'));
      }
      const modelList=styled('div','agent-model-list');
      const groups=new Map(), modelChoices=[];
      for(const [index,choice] of options.entries()){
        let group=groups.get(choice.providerId);
        if(!group){group=node('section');group.append(node('h4',choice.providerName));groups.set(choice.providerId,group);modelList.append(group);}
        const select=button(group,choice.modelName,()=>{
          model.value=String(index);model.dispatchEvent(new Event('change',{bubbles:true}));
          toggleTools('model');
        });
        modelChoices.push(select);
      }
      function markModel(){
        showModel();modelChoices.forEach((button,i)=>button.setAttribute('aria-pressed',String(model.selectedIndex===i)));
      }
      if(options.length)model.parentElement.hidden=true;
      preferences.prepend(modelList);
      markModel();model.addEventListener('change',markModel);
      for (const [id,name] of [['read_only',t('只读')],['workspace_write',t('工作区写入')],['auto',t('自动')],['full_access',t('完全访问')]]) option(access,id,name);
      access.value=mode.permissionMode || 'auto';
      const draft=field(controls,t('消息'),'textarea');
      draft.parentElement.className='agent-input-label';controls.insertBefore(draft.parentElement,modeButton);
      draft.rows=1;draft.placeholder=t('发送消息…');
      draft.value=recovered.message?.text || draftState?.text || '';
      currentComposer={id:item.id,input:draft};
      if(ownerPrompt)append(draft,ownerPrompt);
      mountChatWorkspace(tools,active,details.agent?.workspaceId || item.workspaceId,draft,stillHere);
      const attached=field(attachments,t('附加文件'),'input'); attached.type='file'; attached.multiple=true;
      const gallery=field(attachments,t('从相册添加图片或视频'),'input');
      gallery.type='file'; gallery.multiple=true; gallery.accept='image/*,video/*';
      const editArea=node('div');attachments.append(editArea);
      const photos=mountPhotoEditor(gallery,editArea,text=>{if(stillHere())status.textContent=text;});
      shareTarget(attachments, draft, attached);
      let pending=recovered.message, sentAt=recovered.sentAt || Date.now();
      const composeMode=()=>{
        const selected=options[Number(model.value)];
        if (!selected) throw Error(t('没有可用的模型'));
        return {providerId:selected.providerId,modelId:selected.modelId,effort:effort.value,serviceTier:tier.value || null,permissionMode:access.value};
      };
      const persisted=watchAgentDraft({input:draft,modeInputs:[model,effort,tier,access],getMode:()=>options.length?composeMode():{},newId:newMessageId,store:localStore,initial:recovered.edit,
        write:body=>active.request(path+'/draft',{method:'PUT',body}),report:text=>{if(stillHere())status.textContent=text;}});
      chatDraft=persisted;
      const send=button(controls,t('发送给 Agent'),async () => {
        const selected=options[Number(model.value)];
        if (!selected || (!draft.value.trim() && !attached.files.length && !gallery.files.length)) throw Error(t('请先选择模型并输入消息'));
        attached.disabled=true; gallery.disabled=true; draft.disabled=true; editArea.inert=true;
        try {
          if (!pending) {
            const message={id:newMessageId(),text:draft.value || '请查看附件。',delivery:'steer',clientMetadata:{composer:'mobile'},mode:composeMode()};
            const files=[...attached.files,...photos.files()];
            if (files.length) {
              message.content=[];
              for (const file of files) message.content.push(await uploadAgentFile(active,path,file,stillHere));
            }
            if (!stillHere()) return;
            pending=message;sentAt=Date.now();
            try {localStore?.update('message',message,null,sentAt);} catch {status.textContent=t('设备存储不足，投递确认前请保持会话打开');}
          }
          const r=await active.request(path+'/send',{method:'POST',body:pending});
          if (!r?.message?.id) throw Error(t('Agent 返回了无效的消息确认'));
          try {localStore?.update('message',null,pending.id);} catch {}
          pending=null;
          persisted.sent(sentAt);
          if (!stillHere()) return;
          attached.value=''; attached.disabled=false; gallery.value=''; photos.reset(); gallery.disabled=false; draft.value=''; draft.disabled=false; fitDraft();sendLabel(false);syncSend();
          rows.set(r.message.id,r.message); await updateHistory(false);
        } catch(e) { if (pending) sendLabel(true); throw e; }
        finally {
          if(stillHere() && !pending){
            attached.disabled=false;gallery.disabled=false;draft.disabled=false;editArea.inert=false;
          }
        }
      },source=>stillHere() && (source===draft || source===send) ? (pending ? send : draft) : null);
      function sendLabel(retry) {
        iconButton(send,'send',retry?t('重试同一条消息'):t('发送给 Agent'));
        send.classList.toggle('agent-retry',retry);
        if (retry) send.append(node('span',t('重试')));
      }
      sendLabel(false);send.classList.add('agent-send');
      send.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
      draft.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) {e.preventDefault();send.click();}};
      function fitDraft(){draft.style.height='auto';draft.style.height=Math.min(110,draft.scrollHeight)+'px';}
      draft.addEventListener('input',fitDraft);fitDraft();
      if(pending){draft.disabled=true;attached.disabled=true;gallery.disabled=true;editArea.inert=true;sendLabel(true);}
      const agentState=details.agent || item;
      const sendable=agentState.canSendMessages ?? item.canSendMessages ?? !(agentState.parentAgentId || item.parentAgentId);
      const readOnly=!sendable || (isArchived(agentState) || isArchived(item) || archivedIds.has(item.id));
      function syncSend() {
        const empty=!pending && !draft.value.trim() && !attached.files.length && !gallery.files.length;
        const unavailable=readOnly || !options.length || empty;
        send.dataset.unavailable=String(unavailable);
        send.disabled=unavailable;
      }
      for(const control of [draft,attached,gallery])control.addEventListener('input',syncSend);
      for(const control of [attached,gallery])control.addEventListener('change',syncSend);
      currentComposer.updateSend=syncSend;syncSend();
      if(readOnly){draft.readOnly=true;draft.placeholder=t('只读会话');}
      button(tools,t('保存会话草稿'),async ()=>{
        await persisted.save();
        if (stillHere()) status.textContent=t('草稿已保存');
      });
      button(tools,t('停止当前任务'),async ()=>{
        if (!window.confirm(t('停止这个 Agent 的任务和相关进程？'))) return;
        await active.request(path+'/abort',{method:'POST',body:{}});
        if (stillHere()) await updateHistory(false);
      });
      if (details.slashCommands?.length) {
        const commands=node('details'); tools.append(commands); commands.append(node('summary',t('斜杠命令')));
        const cmd=field(commands,t('命令'),'select'), args=field(commands,t('参数'),'input');
        for (const c of details.slashCommands) if (c.name) option(cmd,c.name,'/'+c.name);
        button(commands,t('执行命令'),async ()=>{
          await active.request(path+'/slash-commands/'+encodeURIComponent(cmd.value),{method:'POST',body:{arguments:args.value || null,mode:composeMode(),mutationId:newMessageId()}});
          if (stillHere()) await updateHistory(false);
        });
      }
      async function poll() {
        if (!document.hidden && panel.open && !chat.hidden && !host.closest('[hidden]')) await Promise.all([updateHistory(false),refreshQuestion()]);
      }
      currentComposer.refresh=poll;
      timer=setInterval(()=>{poll().catch(e=>{if(stillHere())status.textContent=e.message;});},4000);
      scroll.scrollTop=scroll.scrollHeight;
      const initialTop=scroll.scrollTop;
      await refreshQuestion();
      if(stillHere() && scroll.scrollTop===initialTop)scroll.scrollTop=scroll.scrollHeight;
    }
  }
  const cloud = mountCloudHub(document.getElementById('cloud-screen') || host,{transport,authForm,openExternal,cloudStore,activeView:()=>generation,join:async credentials=>{
    if(agent && !window.confirm(t('切换到所选云服务器？'))) return;
    routeTo('agent');panel.open=true;
    await addServer(credentials,generation);
  },leave:()=>removeServers(e=>!!e.credentials.cloud)});
  login();
  const initial=generation;
  directory.ready.then(()=>{
    if(!valid(initial))return;
    const entry=directory.entry();
    if(entry)return connected(entry);
    drawServers();
  }).catch(e=>{ if (!stopped) status.textContent=e.message; });
  return {pair,open:openPanel,back:()=>goBack?.() || false,dispose() {
    host.removeEventListener('happy-agent-open',openPanel);host.removeEventListener('happy-agent-back',backEvent);
    window.removeEventListener('happy-back',backEvent);
    cloud.dispose();window.removeEventListener('harmony-oauth',receiveOAuth);
    stopped=true; if (agent) agent.disposed=true; void pendingPair?.reject(); agent=null; resetView(); host.replaceChildren();
  }};
}
