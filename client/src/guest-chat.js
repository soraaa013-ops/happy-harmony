import { b64url, random } from './crypto.js';

const origin = 'https://app.happy.engineering';
export function guestInvite(url) {
  const match = /^https:\/\/app\.happy\.engineering\/bot\/invite\/([A-Za-z0-9_-]{16,512})$/.exec(url.trim());
  if (!match) throw Error('访客邀请地址无效');
  return match[1];
}
export function mountGuestChat(host, transport, vault) {
  host.innerHTML=`
    <details class="secondary-panel guest-page">
      <summary>加入访客聊天</summary>
      <form class="secondary-group guest-join">
        <label>邀请链接<input type="password" autocomplete="off" required></label>
        <label>访客名称<input autocomplete="nickname" required maxlength="80"></label>
        <button type="submit">加入</button>
      </form>
      <section class="guest-conversation" hidden>
        <div class="guest-heading">
          <h3></h3>
          <details class="guest-actions">
            <summary aria-label="会话操作"><span aria-hidden="true">•••</span></summary>
            <div class="secondary-group"><button data-report>举报</button><button data-leave>退出访客会话</button></div>
          </details>
        </div>
        <div role="log" aria-label="访客聊天记录" tabindex="0"></div>
        <div class="guest-composer">
          <label><span class="sr-only">消息</span><textarea rows="1" placeholder="消息" maxlength="4000"></textarea></label>
          <button data-send>发送</button>
        </div>
      </section>
      <p role="status"></p>
    </details>`;
  const panel=host.firstChild, form=host.querySelector('form'), section=host.querySelector('section');
  const [invite,name]=form.querySelectorAll('input'), log=section.querySelector('[role=log]');
  const actions=section.querySelector('.guest-actions');
  actions.addEventListener('keydown',e=>{
    if(e.key==='Escape' && actions.open){e.preventDefault();actions.open=false;actions.querySelector('summary').focus();}
  });
  const info=host.querySelector('[role=status]'), draft=section.querySelector('textarea'), send=section.querySelector('[data-send]');
  let session, pending, cursor, timer, running, ticket=0, joining, redeeming=false;
  const seen=new Set();
  const say=text=>{info.textContent=text;};
  function request(action,method,body) {
    return transport({origin,path:'/v1/bot-guest/sessions/'+encodeURIComponent(session.sessionId)+'/'+action,
      bearer:session.sessionToken,method,body});
  }
  function persist() { try { if(vault.save({session,pending,joining})===false)say('访客会话仅保留至关闭应用'); } catch {say('访客会话仅保留至关闭应用');} }
  function close() {
    ++ticket; clearTimeout(timer); actions.open=false; session=null; pending=null; joining=null; invite.readOnly=false;name.readOnly=false; cursor=null; seen.clear();
    form.hidden=false; section.hidden=true; log.replaceChildren(); draft.value=''; draft.disabled=false; invite.value='';
    vault.clear();
  }
  async function poll() {
    if (!session || !panel.open || document.hidden || running===ticket) return;
    const version=ticket; running=version;
    try {
      const data=await request('messages?wait=25'+(cursor?'&after='+encodeURIComponent(cursor):''),'GET');
      if (version!==ticket) return;
      const follow=log.scrollHeight-log.clientHeight-log.scrollTop<48;
      for (const m of data.messages || []) {
        if (seen.has(m.id)) continue;
        seen.add(m.id); const row=document.createElement('article');
        row.className='guest-message';
        if(m.role!=='assistant' && m.isMine!==false)row.classList.add('guest-mine');
        const who=document.createElement('strong'), text=document.createElement('pre');
        who.textContent=m.role==='assistant'?session.botName:m.isMine===false?m.senderName || '成员':'你'; text.textContent=m.text;
        row.append(who,text); log.append(row);
      }
      if(follow)log.scrollTop=log.scrollHeight;
      cursor=data.cursor || cursor; say(session.readOnly?'只读会话':data.status==='offline'?'Bot 离线':'已连接');
    } catch(e) {
      if(version!==ticket)return;
      if ([401,404,410].includes(e.status)) {close(); say('访客会话已失效');return;}
      say('读取失败，稍后重试');
    } finally {
      if (version===ticket) {running=null; clearTimeout(timer);timer=setTimeout(poll,2000);}
    }
  }
  function connected(s, saved) {
    if (!s?.sessionToken || !/^[A-Za-z0-9_-]{1,128}$/.test(s.sessionId) || !Number.isFinite(s.expiresAt) || s.expiresAt<=Date.now()) throw Error('访客会话无效或已过期');
    ++ticket; session=s; pending=saved; cursor=null; seen.clear(); log.replaceChildren();
    form.hidden=true; section.hidden=false; section.querySelector('h3').textContent=s.botName;
    draft.value=pending?.text || ''; draft.disabled=!!pending || !!s.readOnly;
    send.disabled=!!s.readOnly; send.textContent=pending?'重试发送':'发送'; invite.value=''; void poll();
  }
  async function redeem() {
    if(redeeming || session)return;
    const btn=form.querySelector('button'),version=ticket;
    btn.disabled=true;redeeming=true;
    try {
      if(!joining) {
        const token=guestInvite(invite.value), displayName=name.value.normalize('NFC').trim().replace(/\s+/g,' ');
        if(!displayName || [...displayName].length>40 || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} .'’_-]*$/u.test(displayName))throw Error('请输入有效的访客名称');
        joining={token,displayName,redeemNonce:b64url(random(32))};persist();
      }
      invite.readOnly=true;name.readOnly=true;
      const result=await transport({origin,path:'/v1/bot-invites/redeem',method:'POST',body:joining});
      if(ticket!==version)return;
      connected(result,null);joining=null;persist();
    } catch(err){
      if(ticket!==version)return;
      if([400,401,404,405,409,410].includes(err.status)){const oldName=name.value;close();name.value=oldName;}
      say(err.status===405?'当前访客服务未提供兑换接口':err.message);
    } finally{redeeming=false;btn.disabled=false;cancel.hidden=!joining;}
  }
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消待恢复的加入请求';cancel.hidden=true;form.append(cancel);
  cancel.onclick=()=>{if(!redeeming && joining && confirm('放弃恢复刚才的加入请求？')){close();cancel.hidden=true;say('已取消');}};
  form.onsubmit=e=>{e.preventDefault();void redeem();};
  send.onclick=async ()=>{
    if (!draft.value.trim() || !session || session.readOnly) return;
    const version=ticket; pending ||= {text:draft.value,localId:b64url(random(18))};
    draft.disabled=true; send.disabled=true; persist();
    try {await request('messages','POST',pending);if(version!==ticket)return;pending=null;draft.value='';draft.disabled=false;persist();send.textContent='发送';}
    catch(e){if(version===ticket){
      if([401,404,410].includes(e.status)){close();say('访客会话已失效');return;}
      if(e.status===403){session={...session,readOnly:true};pending=null;draft.value='';draft.disabled=true;persist();say('此访客会话现为只读');}
      else if(e.status===400){pending=null;draft.disabled=false;send.textContent='发送';persist();say('请修改消息后重发');}
      else {send.textContent='重试发送';say(e.message);}
    }}
    finally{if(version===ticket)send.disabled=!!session?.readOnly;}
  };
  section.querySelector('[data-report]').onclick=async()=>{if(!confirm('向访客服务举报此会话？'))return;const v=ticket;try{await request('report','POST',{});if(v===ticket)say('举报已提交');}catch(e){if(v===ticket)say(e.message);}};
  section.querySelector('[data-leave]').onclick=async()=>{if(!confirm('退出并撤销你在此聊天中的访客身份？'))return;const v=ticket;try{await request('block','POST',{});if(v===ticket){close();say('已退出');}}catch(e){if(v===ticket)say(e.message);}};
  panel.ontoggle=()=>{if(panel.open)void poll();else clearTimeout(timer);};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
  try{
    const old=vault.load();
    if(old?.session)connected(old.session,old.pending);
    else if(old?.joining && /^[a-zA-Z0-9_-]{43}$/.test(old.joining.redeemNonce)){
      joining=old.joining;invite.value=origin+'/bot/invite/'+joining.token;name.value=joining.displayName;
      invite.readOnly=true;name.readOnly=true;
      cancel.hidden=false;if(!document.hidden)void redeem();
    }
  }catch{close();say('请重新打开访客邀请');}
  return { open(link) {const token=guestInvite(link); if(joining && token!==joining.token)throw Error('请先完成正在进行的访客加入请求'); if(session)throw Error('请先退出当前访客会话');panel.open=true;invite.value=link;name.focus();} };
}
