function tag(name,text) {
  const el=document.createElement(name);
  if(text!=null)el.textContent=text;
  return el;
}
function select(area,title,choices) {
  const label=tag('label',title),s=tag('select');
  for(const [value,name] of choices){const opt=tag('option',name);opt.value=value;s.append(opt);}
  label.append(s);area.append(label);return s;
}
export function mountGuestOwner(host,bots,client,openChat,isCurrent){
  const active=(bots || []).filter(b=>!b.archivedAt && b.status!=='archived');
  const agentOf=b=>b.agent || b.agents?.find(a=>a.id===b.agentId) || b.agents?.[0];
  const admins=active.filter(b=>b.isAdmin===true && agentOf(b)?.id && agentOf(b)?.canSendMessages!==false);
  const targets=active.filter(b=>b.id && !b.isAdmin && b.systemKey!=='chief_of_staff');
  if(!admins.length || !targets.length)return;
  const panel=tag('details'),area=tag('section'),status=tag('p');
  panel.append(tag('summary','管理 Bot 的访客邀请'),area,status);host.append(panel);status.setAttribute('role','status');
  let seq=0;
  panel.ontoggle=async()=>{
    const n=++seq,valid=()=>isCurrent() && n===seq && panel.isConnected && panel.open;
    area.replaceChildren();status.textContent='';
    if(!panel.open)return;
    let permitted=false;
    try {
      const p=await client.request('/v0/permissions');
      permitted=Array.isArray(p?.granted) && (p.owner===true || p.role==='owner') && p.granted.includes('content.write');
    } catch(e) { permitted=!client.credentials.oauth && (e.status===404 || e.status===501); }
    if(!valid())return;
    if(!permitted){status.textContent='当前账户没有所有者管理权限';return;}
    area.append(tag('p','在管理员 Bot 的对话中管理访客。签发邀请需要服务器已连接 Happy 访客桥；访客权限和可用操作由该桥决定。'));
    const admin=select(area,'管理员 Bot',admins.map(b=>[b.id,b.name || b.id]));
    const target=select(area,'对访客开放的 Bot',targets.map(b=>[b.id,b.name || b.id]));
    const action=select(area,'访客操作',[['create','创建邀请'],['status','查看邀请与访问状态'],['revoke','撤销指定邀请']]);
    const settings=tag('section');area.append(settings);
    const role=select(settings,'访客权限',[['readonly','只读'],['chat','可发消息']]);
    function input(parent,title,type,value){const label=tag('label',title),i=tag('input');i.type=type;i.value=value;label.append(i);parent.append(label);return i;}
    const seats=input(settings,'最多参与人数','number','1');seats.min='1';seats.step='1';
    const hours=input(settings,'有效小时数','number','24');hours.min='1';hours.step='1';
    const ref=input(area,'待撤销邀请的管理编号','text','');ref.parentElement.hidden=true;ref.autocomplete='off';
    action.onchange=()=>{settings.hidden=action.value!=='create';ref.parentElement.hidden=action.value!=='revoke';};
    const btn=tag('button','在管理员会话中准备请求');btn.type='button';area.append(btn);
    btn.onclick=async()=>{
      if(!valid())return;
      const bot=targets.find(b=>b.id===target.value),manager=admins.find(b=>b.id===admin.value);
      if(!bot || !manager)return;
      const intro='请使用本服务器已配置的 Happy 访客邀请桥，处理 Bot ID '+JSON.stringify(bot.id)+'。';
      let prompt;
      if(action.value==='create'){
        const count=Number(seats.value),ttl=Number(hours.value);
        if(!Number.isSafeInteger(count) || count<1 || !Number.isSafeInteger(ttl) || ttl<1){status.textContent='人数和有效期均须为正整数';return;}
        prompt='创建一条'+(role.value==='chat'?'允许访客发消息':'只读')+'的邀请，最多 '+count+' 人，有效 '+ttl+' 小时。仅在本对话中返回签发的邀请地址，不要投递给其他人。';
      }else if(action.value==='status'){
        prompt='读取此 Bot 的访客桥状态、现有邀请的管理编号和有效状态；不显示访问令牌或可兑换链接。';
      }else{
        const id=ref.value.trim();
        if(!/^[A-Za-z0-9_.:-]{1,128}$/.test(id)){status.textContent='请输入管理编号，勿粘贴邀请链接';return;}
        prompt='只撤销管理编号 '+JSON.stringify(id)+' 的邀请，并核对其状态。';
      }
      btn.disabled=true;
      try {await openChat(agentOf(manager),intro+prompt+' 若当前桥不支持该操作，请告知原因；不要新建桥或变更其他访问权限。');}
      catch{if(valid())status.textContent='无法打开本服务器的管理员会话';}
      finally{btn.disabled=false;}
    };
  };
}
