import { t } from './locale.js';

function element(tag, text) {
  const el=document.createElement(tag);
  if (text) el.textContent=t(text);
  return el;
}

export function mountHomeDrawer(root, bar, {id,title,available,places,connections,settings}) {
  const phone=matchMedia('(max-width:700px)');
  const button=element('button'), panel=element('dialog'), nav=element('nav');
  button.type='button';button.className='home-drawer-trigger';button.setAttribute('aria-label',t('打开侧边菜单'));
  button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls',id);button.setAttribute('aria-haspopup','dialog');
  const glyph=element('span');glyph.className='drawer-lines';glyph.setAttribute('aria-hidden','true');button.append(glyph);
  panel.id=id;panel.className='home-drawer';panel.setAttribute('aria-label',t('侧边菜单'));
  const head=element('div');head.className='drawer-head';
  const account=element('button'), close=element('button','×'), choices=element('section');
  for (const el of [account,close]) el.type='button';
  account.className='drawer-identity';account.setAttribute('aria-label',t('切换连接')+' · '+title);
  const badge=element('span');badge.textContent=Array.from(title)[0];badge.className='drawer-badge';badge.setAttribute('aria-hidden','true');
  const name=element('strong');name.textContent=title;
  const chevron=element('span','⌄');chevron.setAttribute('aria-hidden','true');
  account.append(badge,name,chevron);account.setAttribute('aria-controls',id+'-choices');
  close.className='drawer-close';close.setAttribute('aria-label',t('关闭侧边菜单'));close.onclick=()=>panel.close();
  choices.id=id+'-choices';choices.className='drawer-choices';nav.setAttribute('aria-label',t('导航'));
  function setChoices(open) {
    choices.hidden=!open;account.setAttribute('aria-expanded',String(open));
    if (open) choices.replaceChildren(...connections().map(action));
  }
  function action(item) {
    const el=element('button');el.type='button';el.textContent=item.raw ? item.label : t(item.label);
    const paths={home:'M3 10 12 3l9 7v10H6V10M9 20v-6h6v6',inbox:'m3 14 3-9h12l3 9v5H3z M3 14h6l1 2h4l1-2h6',
      folder:'M3 7V5h6l2 2h10v12H3z',activity:'M5 19v-7m7 7V5m7 14V9',settings:'M3 7h6m5 0h7M3 17h10m4 0h4M10 4v6m5 4v6'};
    if(paths[item.icon]) {
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'), path=document.createElementNS(svg.namespaceURI,'path');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      path.setAttribute('d',paths[item.icon]);svg.append(path);el.prepend(svg);
    }
    if(item.current) el.setAttribute('aria-current','page');
    el.onclick=()=>{panel.close();item.run();};
    return el;
  }
  account.onclick=()=>setChoices(choices.hidden);
  head.append(account,close);nav.append(...places.map(action));
  const foot=element('footer');foot.append(action(settings));
  panel.append(head,choices,nav,foot);root.append(panel);bar.prepend(button);
  const allowed=()=>phone.matches && root.getClientRects().length && available() && !document.querySelector('dialog[open]');
  function open() {
    if (!allowed()) return;
    button.focus({preventScroll:true});setChoices(false);
    panel.showModal();button.setAttribute('aria-expanded','true');account.focus({preventScroll:true});
  }
  button.onclick=open;
  panel.onclose=()=>button.setAttribute('aria-expanded','false');
  panel.addEventListener('click',event=>{
    if(event.target!==panel)return;
    const box=panel.getBoundingClientRect();
    if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) panel.close();
  });
  let start, blockClick=false;
  const events=new AbortController(), capture={capture:true,signal:events.signal};
  document.addEventListener('pointerdown',event=>{
    blockClick=false;start=null;
    if(!event.isPrimary || !['touch','pen'].includes(event.pointerType))return;
    if(!panel.open && (!allowed() || event.clientX>32 || event.target.closest('input,textarea,select,[contenteditable=true]')))return;
    start={id:event.pointerId,x:event.clientX,y:event.clientY,close:panel.open};
  },capture);
  document.addEventListener('pointercancel',()=>{start=null;},capture);
  document.addEventListener('pointerup',event=>{
    const from=start;start=null;
    if(!from || event.pointerId!==from.id)return;
    const dx=(event.clientX-from.x)*(from.close?-1:1), dy=Math.abs(event.clientY-from.y);
    if(dx<64 || dx<2*dy || (!from.close&&!allowed()))return;
    blockClick=true;event.preventDefault();event.stopPropagation();
    if(from.close)panel.close();else open();
  },capture);
  document.addEventListener('click',event=>{
    if(blockClick && event.detail) {blockClick=false;event.preventDefault();event.stopPropagation();}
  },capture);
  const resize=()=>{if(!phone.matches && panel.open)panel.close();};
  phone.addEventListener('change',resize);
  return ()=>{events.abort();phone.removeEventListener('change',resize);if(panel.open)panel.close();};
}
