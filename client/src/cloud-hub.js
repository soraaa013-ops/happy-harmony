import { t as uiText } from './locale.js';
import { CloudAccount,cloudInvite } from './cloud-account.js';
import { callbackCode } from './team-auth.js';

export function mountCloudHub(host,{transport,authForm,openExternal,cloudStore={},activeView,join,leave}) {
  const api=new CloudAccount({transport,authForm,save:cloudStore.save,clear:cloudStore.clear});
  const root=document.createElement('details'),count=document.createElement('summary'),msg=document.createElement('p'),panel=document.createElement('section');
  count.textContent=uiText('Happy Cloud');root.append(count,msg,panel);host.append(root);msg.setAttribute('role','status');
  let disposed=false,pending,serial=0;
  const valid=id=>!disposed && serial===id;
  function begin(view='form') { root.dataset.cloudPage=view; serial++;pending=null;panel.replaceChildren();msg.textContent='';return serial; }
  function el(tag,text) {const x=document.createElement(tag);if(text!=null)x.textContent=text;return x;}
  function input(area,label,type='text'){
    const wrap=el('label',label),i=el('input');i.type=type;i.autocomplete='off';wrap.append(i);area.append(wrap);return i;
  }
  function btn(area,label,callback) {
    const b=el('button',label);b.type='button';area.append(b);
    b.onclick=async()=>{b.disabled=true;msg.textContent='';try{await callback();}catch(e){if(!disposed)msg.textContent=e.message;}finally{b.disabled=false;}};
    return b;
  }
  async function callback(raw) {
    if(!pending) return false;
    try{callbackCode(pending,raw);}catch{return false;}
    const attempt=pending; pending=null;const id=serial;
    try{await api.complete(attempt,raw);if(valid(id))await dashboard();}
    catch(e){if(valid(id))msg.textContent=e.message;}
    return true;
  }
  function login() {
    if(!api.session)api.epoch++;
    begin('welcome');
    const hero=el('div'), image=el('img');
    hero.className='cloud-hero'; image.src='assets/start/cloud.png'; image.alt='';
    hero.append(image,el('h2',uiText('登录 Happy Cloud')),el('p',uiText('选择登录方式。')));
    const methods=el('div');
    methods.className='cloud-methods'; panel.append(hero,methods);
    for (const [provider,label] of [['google','Google'],['apple','Apple'],['github','GitHub']]) {
      btn(methods,uiText('用 {provider} 登录',{provider:label}),async()=>{
        begin();pending=api.signIn(provider);
        const link=input(panel,uiText('在系统浏览器完成授权'));link.value=pending.url;link.readOnly=true;
        const result=input(panel,uiText('粘贴本次授权回调'),'password');
        btn(panel,uiText('使用授权回调'),async()=>{const uri=result.value;result.value='';if(!await callback(uri))throw Error(uiText('授权回调与当前登录不匹配'));});
        btn(panel,uiText('返回'),login);
        if(openExternal)await openExternal(pending.url);
      });
    }
    btn(methods,uiText('使用邮箱继续'),emailForm);
    btn(methods,uiText('使用邀请链接'),()=>{begin();inviteForm(panel);btn(panel,uiText('返回'),login);}).className='cloud-invite-link';
  }
  function emailForm() {
    begin(); panel.append(el('h2',uiText('使用邮箱登录')));
    const mail=input(panel,uiText('邮箱'),'email');
    mail.autocomplete='email';
    btn(panel,uiText('发送登录验证码'),async()=>{
      if(!mail.value.trim() || !mail.reportValidity()) throw Error(uiText('请输入邮箱'));
      const address=mail.value.trim(),previous=serial;await api.sendCode(address);if(!valid(previous))return;const id=begin();
      panel.append(el('p',uiText('输入发送至 {address} 的验证码',{address})));
      const code=input(panel,uiText('一次性验证码'));
      btn(panel,uiText('验证并登录'),async()=>{
        const value=code.value.trim(); code.value='';
        await api.verifyCode(address,value); if(valid(id))await dashboard();
      });
      btn(panel,uiText('返回'),login);
    });
    btn(panel,uiText('返回'),login); mail.focus();
  }
  function inviteForm(area,seed='') {
    const link=input(area,uiText('云服务器邀请链接'),'password');link.value=seed;
    const preview=el('div');area.append(preview);
    btn(area,uiText('预览邀请'),async()=>{
      const token=cloudInvite(link.value);
      const result=await api.previewInvite(token);
      const title=result.server?.displayName || result.server?.name;
      if(!title)throw Error(uiText('无效的邀请预览'));
      preview.replaceChildren(el('p',[title,result.inviter?.name,result.roleName].filter(Boolean).join(' · ')));
      if(api.session)btn(preview,uiText('接受邀请并加入'),async()=>{
        if(!window.confirm(uiText('加入 {name}？',{name:title})))return;
        await api.request('/v1/invites/accept','POST',{token});
        await dashboard();
      });else preview.append(el('p',uiText('登录后可接受邀请')));
    });
  }
  async function dashboard() {
    const id=begin('servers'),nav=el('div'),body=el('section');
    panel.append(nav,body);
    btn(nav,uiText('刷新云服务器'),dashboard);
    btn(nav,uiText('退出云账户'),async()=>{
      if(!window.confirm(uiText('退出此设备上的 Happy Cloud？')))return;
      await leave?.();
      try{await api.logout();}finally{if(!api.session)login();}
    });
    const [profile,list]=await Promise.all([api.request('/v1/me'),api.request('/v1/servers')]);
    if(!valid(id))return;
    body.append(el('p',[profile.account?.name,profile.account?.email].filter(Boolean).join(' · ')));
    for(const server of list.servers || [])btn(body,server.displayName || server.name,async()=>{
      const snapshot=activeView?.(),cred=await api.connection(server); if(valid(id) && snapshot===activeView?.())await join({...cred,memberId:profile.account?.id});
    });
    const creation=el('details');creation.append(el('summary',uiText('创建云服务器')));body.append(creation);
    const name=input(creation,uiText('服务器名称'));
    btn(creation,uiText('创建服务器'),async()=>{
      const value=name.value.trim();if(!value)throw Error(uiText('请输入名称'));
      const {available}=await api.request('/v1/servers/availability?name='+encodeURIComponent(value));
      if(!available)throw Error(uiText('此服务器名不可用'));
      if(!window.confirm(uiText('创建云服务器 {name}？',{name:value})))return;
      await api.request('/v1/servers','POST',{name:value});await dashboard();
    });
    inviteForm(body);
  }
  login();
  const loading=serial;
  Promise.resolve().then(()=>cloudStore.load?.()).then(session=>{
    if(session && valid(loading)){api.session=session;begin('servers');btn(panel,uiText('打开云账户'),dashboard);}
  }).catch(()=>{if(!disposed)msg.textContent=uiText('无法读取云账户');});
  function back(event) {
    if(document.querySelector('.app')?.dataset.route!=='cloud' || !['form','invite'].includes(root.dataset.cloudPage)) return;
    event.preventDefault();
    if(api.session) void dashboard().catch(e=>{msg.textContent=e.message;});
    else login();
  }
  window.addEventListener('happy-back',back);
  return {callback,openInvite(raw){
    cloudInvite(raw);root.open=true; begin('invite');
    const area=el('div'); panel.append(area);inviteForm(area,raw);btn(area,uiText('返回'),()=>api.session?dashboard():login());
  },dispose(){window.removeEventListener('happy-back',back);disposed=true;api.epoch++;api.session=null;pending=null;root.remove();}};
}
