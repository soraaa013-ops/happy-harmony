import { dialogKeyboard, focusHeading, restoreLostFocus } from './accessibility.js';
import { mountHomeDrawer } from './home-drawer.js';
import { t } from './locale.js';

const slides = {
  computer: [
    ["tv", "在你的电脑上使用 Happy", "你的智能体在你自己的电脑上运行，使用你的文件和设置。"],
    ["llama", "一个应用。所有代理。", "让 Claude 规划、Codex 构建、Grok 审查——或者让它们并排运行。"],
    ["alien-monster", "尽在掌中", "配对这部手机，随时随地查看和操控你的智能体。"],
    ["wand", "由你运行。由你改变。", "开源，使用你已付费的订阅。"]
  ],
  cloud: [
    ["cloud", "Happy Cloud", "由 Happy 托管、为你的智能体打造的加固型高性能控制平面。"],
    ["robot", "为大量智能体而生", "Happy Cloud 让你无人值守地运行任意数量的智能体。"],
    ["closed-lock", "可编程权限", "决定每个智能体能看到什么、做什么，并让它们彼此隔离。"],
    ["sparkles", "无锁定", "不被他人的算力绑定。用我们的或你自己的，令牌和内存可以来自任何地方。"],
    ["open-hands", "私有开源", "我们向特定客户和安全公司开放 Happy Cloud 的每一行代码供审查。"]
  ]
};
const labels = { privacy:'隐私、数据与支持', connection:'连接选项', computer:'配对我的电脑', agent:'Happy Agent', cloud:'Happy Cloud', guest:'访客聊天', migration:'迁移与恢复', subscription:'订阅', device:'设备设置', official:'Happy 官方网页版', account:'账户与工具', pairing:'关联设备', backup:'备份账户恢复密钥' };
const tabs = new Set(['sessions','settings','inbox']);
const requiresLogin = new Set(['sessions','inbox','account','pairing','backup']);
const requiresAccount = new Set(['account','backup','pairing']);
const byId = id => document.getElementById(id);

function startGallery(go) {
  let way = 'computer', index = 0, timer, initialX, initialY;
  const screen = byId('welcome-screen'), dots = byId('slide-dots'), media = matchMedia('(prefers-reduced-motion: reduce)');
  function schedule() {
    clearTimeout(timer);
    if (!screen.hidden && !document.hidden && !media.matches && !byId('help-sheet').open && !dots.contains(document.activeElement))
      timer = setTimeout(() => {
        if (!media.matches && !document.hidden && !screen.hidden && !byId('help-sheet').open) draw((index + 1) % slides[way].length);
      }, 8000);
  }
  function draw(value) {
    index = value;
    const [art,title,body] = slides[way][index];
    const animated=['alien-monster','wand','robot','sparkles'].includes(art) && !media.matches;
    byId('start-art').src = 'assets/start/' + art + (animated ? '.webp' : '.png');
    byId('slide-title').textContent = t(title);
    byId('slide-body').textContent = t(body);
    for (let i = 0; i < dots.children.length; i++) dots.children[i].setAttribute('aria-current', String(index === i));
    schedule();
  }
  function choose(mode) {
    way = mode;
    for (const key of Object.keys(slides)) byId('start-' + key).setAttribute('aria-pressed', String(key === way));
    byId('start-continue').textContent = t(way === 'computer' ? '配对我的电脑' : '登录 Happy Cloud');
    dots.replaceChildren(...slides[way].map(([,title], i) => {
      const button = document.createElement('button');
      button.setAttribute('aria-label', (i + 1) + ' / ' + slides[way].length + ' · ' + t(title));
      button.onclick = () => draw(i);
      return button;
    }));
    draw(0);
  }
  const stage = screen.querySelector('.start-stage');
  stage.addEventListener('pointerdown', e => { initialX=e.clientX; initialY=e.clientY; });
  stage.addEventListener('pointerup', e => {
    if (initialX == null) return;
    const dx=e.clientX-initialX, dy=e.clientY-initialY;
    initialX=null;
    if (Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)) draw((index+(dx<0?1:-1)+slides[way].length)%slides[way].length);
  });
  stage.addEventListener('pointercancel', () => { initialX=null; });
  for (const mode of Object.keys(slides)) byId('start-' + mode).onclick = () => choose(mode);
  byId('start-continue').onclick = () => go(way);
  document.addEventListener('visibilitychange',schedule);
  media.addEventListener('change',()=>draw(index));
  dots.addEventListener('focusin',schedule);
  dots.addEventListener('focusout',() => queueMicrotask(schedule));
  byId('help-sheet').addEventListener('close',schedule);
  choose(way);
  return schedule;
}

export function mountShell({ openAccountTab, clearBackup }) {
  const app=document.querySelector('.app'), bar=byId('shell-bar'), nav=byId('tab-bar'), help=byId('help-sheet');
  const pages=new Map([...document.querySelectorAll('[data-screen]')].map(el=>[el.dataset.screen,el]));
  const home=()=>signed?'sessions':'welcome';
  let signed=false, demo=false, route, depth=0;
  let browserHistory=true;
  const trail=[];
  const returnFocus=new Map();
  const nested=()=>!!document.querySelector('dialog[open]') ||
    (route==='sessions' && byId('workspace').classList.contains('chat-open') && matchMedia('(max-width:700px)').matches) ||
    (route==='cloud' && ['form','invite'].includes(byId('cloud-screen').firstElementChild?.dataset.cloudPage)) ||
    (route==='agent' && ['chat','settings','workspace','feed','messaging'].includes(byId('agent-hub').dataset.agentPage));
  let retreating=false;
  function backState() {
    const inner=nested();
    window.HarmonyRandom?.setBackAvailable?.(route!==home() || inner);
    if (!route || history.state?.happyRoute!==route || retreating) return;
    // Keep browser back inside the app while a chat or a modal covers the page.
    if (inner && !history.state.inner) record(route,false,true);
    if (!inner && history.state.inner) {
      retreating=true;
      history.back();
    }
  }
  mountHomeDrawer(byId('classic-home'),byId('classic-home').querySelector('.toolbar'),{
    id:'classic-home-drawer',title:'Happy CLI',available:()=>route==='sessions' && !byId('workspace').classList.contains('chat-open'),
    places:[{icon:'home',label:'会话',current:true,run:()=>{}},{icon:'inbox',label:'收件箱',run:()=>go('inbox')}],
    connections:()=>[{label:'Happy Agent',run:()=>go('agent')},{label:'Happy Cloud',run:()=>go('cloud')}],
    settings:{icon:'settings',label:'设置',run:()=>go('settings')}
  });
  const schedule=startGallery(go);
  const hashRoute=()=>location.hash.slice(1);
  const permit=id=>pages.has(id) && (!requiresLogin.has(id) || signed) && (!requiresAccount.has(id) || !demo) && !(signed && ['computer','connection','welcome'].includes(id)) && !(demo && id==='migration');
  function record(id,replace=false,inner=false) {
    const state={happyRoute:id,depth,inner};
    try { history[replace?'replaceState':'pushState'](state,'','#'+id); }
    catch { browserHistory=false; }
  }
  function show(id,returning=false) {
    const previous=route;
    if(previous==='backup' && id!=='backup') clearBackup();
    if(previous==='migration' && previous!==id) {
      for(const field of byId('migration').querySelectorAll('input[type=password],input[type=file]')) field.value='';
    }
    if(help.open) help.close();
    if(previous!==id) document.querySelector('.home-drawer[open]')?.close();
    if(previous && previous!==id && document.activeElement!==document.body) returnFocus.set(previous,document.activeElement);
    route=id;
    app.dataset.route=id;
    app.dataset.signed=String(signed);
    for (const [name,page] of pages) page.hidden=name!==id;
    for (const button of document.querySelectorAll('.settings-row[data-go]')) button.hidden=!permit(button.dataset.go);
    bar.hidden=id==='welcome'||id==='sessions'||(signed && tabs.has(id));
    byId('shell-title').textContent=t(labels[id]||({settings:'设置',inbox:'收件箱'})[id]||'');
    byId('setup-more').hidden=id!=='computer';
    nav.hidden=!signed||!tabs.has(id);
    for(const button of nav.querySelectorAll('button')) button.setAttribute('aria-current',button.dataset.go===id?'page':'false');
    byId('logout-slot').hidden=!signed;
    const hub=byId('account-hub');
    if(id==='inbox'||id==='account') {
      (id==='inbox'?byId('inbox-account'):pages.get('account')).append(hub);
      hub.hidden=!signed||demo;
      byId('inbox-empty').hidden=!demo;
      if(signed&&!demo) openAccountTab(id==='inbox'?'收件箱':'个人资料');
    }
    if(!['welcome','computer','connection','privacy'].includes(id)&&!tabs.has(id)) {
      const target=pages.get(id).querySelector(':scope > details, :scope > div > details, :scope > #guest-hub > details, :scope > #agent-hub > details');
      if(target) target.open=true;
    }
    if(id==='agent') byId('agent-hub').dispatchEvent(new Event('happy-agent-open'));
    schedule(); backState();
    if(previous!==id) {
      window.scrollTo(0,0);
      if(previous) {
        const saved=returning && returnFocus.get(id);
        if(saved?.isConnected && saved.getClientRects().length) saved.focus({preventScroll:true});
        else focusHeading(!bar.hidden && bar.getClientRects().length ? byId('shell-title') :
          [...pages.get(id).querySelectorAll('h1,h2,h3')].find(el=>el.getClientRects().length));
      }
    }
  }
  function go(name,{replace=false,returning=false}={}) {
    const id=permit(name)?name:home();
    if(id!==route) {
      const covered=history.state?.inner===true;
      if(!replace) {trail.push(route); depth++;}
      record(id,replace||covered);
    }
    show(id,returning);
  }
  function innerBack() {
    const dialogs=[...document.querySelectorAll('dialog[open]')];
    if(dialogs.length) { dialogs.at(-1).close(); return true; }
    return !window.dispatchEvent(new Event('happy-back',{cancelable:true}));
  }
  function back() {
    if(innerBack()) return true;
    if(route===home()) return false;
    if(browserHistory && depth>0 && history.state?.happyRoute===route) history.back();
    else {
      const previous=trail.pop();
      depth=Math.max(0,depth-1);
      go(permit(previous)?previous:home(),{replace:true,returning:true});
    }
    return true;
  }
  window.happyGoBack=back;
  window.addEventListener('popstate',event=>{
    retreating=false;
    if(event.state?.happyRoute===route && !event.state.inner && nested()) {
      innerBack();
      queueMicrotask(backState);
      return;
    }
    if(event.state?.happyRoute===route && !event.state.inner) {
      // History traversal can clear the focus that the close action just restored.
      const control=document.activeElement;
      setTimeout(()=>restoreLostFocus(control),0);
      return;
    }
    const requested=hashRoute();
    const id=permit(requested)?requested:home();
    depth=event.state?.depth??0;
    trail.length=Math.min(depth,trail.length);
    show(id,true);
    if(event.state?.inner && !nested()) record(id,true);
    if(id!==requested) record(id,true);
  });
  window.addEventListener('happy-route',e=>{if(pages.has(e.detail))go(e.detail);});
  let restoringAgent=!location.hash || location.hash==='#welcome';
  window.addEventListener('pointerdown',()=>{restoringAgent=false;},{once:true});
  window.addEventListener('keydown',()=>{restoringAgent=false;},{once:true});
  window.addEventListener('happy-agent-page',event=>{
    if(restoringAgent && event.detail?.connected && event.detail.page==='home' && route==='welcome') {
      restoringAgent=false;
      try { if(!window.HarmonyRandom?.loadServer?.()) go('agent',{replace:true}); }
      catch { /* The user can still open a saved server through Help. */ }
    }
    backState();
  });
  document.addEventListener('keydown',dialogKeyboard);
  document.addEventListener('keydown',e=>{
    if(!e.defaultPrevented && !e.isComposing && e.key==='Escape' && !document.querySelector('dialog[open]') && back()) e.preventDefault();
  });
  document.addEventListener('click',e=>{const target=e.target.closest('[data-go]'); if(target) go(target.dataset.go);});
  byId('start-help').onclick=()=>{help.showModal(); schedule(); backState();};
  byId('help-close').onclick=()=>help.close();
  help.addEventListener('click',e=>{ if(e.target===help) {const r=help.getBoundingClientRect(); if(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right) help.close();} });
  byId('shell-back').onclick=back;
  new MutationObserver(backState).observe(app,{subtree:true,attributes:true,attributeFilter:['class','open','data-agent-page','aria-expanded','data-cloud-page']});
  for(const [name,node] of [['pairing','classic-link-devices'],['backup','account-panel'],['account','account-hub']]) pages.get(name).append(byId(node));
  byId('logout-slot').append(byId('classic-account-actions'));
  const start=hashRoute();
  show(permit(start)?start:'welcome');
  record(route,true);
  return {
    go,
    signedIn(offline) { signed=true; demo=offline; depth=0; trail.length=0; go('sessions',{replace:true}); },
    signedOut() { signed=false; demo=false; depth=0; trail.length=0; go('welcome',{replace:true}); }
  };
}
