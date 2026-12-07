import { t as uiText } from './locale.js';
const enc=encodeURIComponent;

export function mountTeamTools(host,client,{button,field,node,newId,leave}) {
  const root=node('details'), content=node('section');
  root.append(node('summary',uiText('团队成员与邀请')),content); host.append(root);
  let version=0;
  async function render() {
    const ticket=++version; content.replaceChildren();
    const message=node('p',uiText('正在读取团队权限…')); content.append(message);
    try {
      const perms=await client.request('/v0/permissions');
      if (!root.isConnected || ticket!==version) return;
      message.textContent='';
      const can=name=>perms.owner===true || perms.granted?.includes(name);
      async function members() {
        const area=node('section');
        content.replaceChildren(area);
        const {members}=await client.request('/v0/members');
        area.append(node('h4',uiText('成员')));
        for (const m of members || []) {
          area.append(node('p',[m.name || m.accountId, m.owner ? uiText('所有者') : m.role, m.teams?.join('、')].filter(Boolean).join(' · ')));
        }
        const {teams}=await client.request('/v0/teams').catch(e=>{
          if(e.status===404) return client.request('/v0/roles').then(r=>({teams:r.roles.map(role=>({...role,kind:'role'}))}));
          throw e;
        });
        area.append(node('h4',uiText('团队与角色')));
        if (can('teams.manage')) {
          const name=field(area,uiText('新团队名称'),'input');
          button(area,uiText('创建团队'),async()=>{
            if (!name.value.trim()) throw Error(uiText('请输入团队名称'));
            await client.request('/v0/teams',{method:'POST',body:{name:name.value.trim(),mutationId:newId()}});
            await members();
          });
        }
        for (const team of teams || []) {
          const group=node('details'); group.append(node('summary',team.name || team.id));
          area.append(group);
          if(team.description) group.append(node('p',team.description));
          group.append(node('p',uiText('权限：{permissions}',{permissions:team.permissions?.join(', ') || '—'})));
          const teamInfo=node('section');group.append(teamInfo);
          if(team.kind!=='role') button(group,uiText('查看团队成员'),async()=>{
            const page=await client.request('/v0/teams/'+enc(team.id));
            teamInfo.replaceChildren();
            for(const m of page.members || [])teamInfo.append(node('p',[m.name || m.accountId,(m.via || []).join('、')].filter(Boolean).join(' · ')));
            if(!teamInfo.childElementCount)teamInfo.append(node('p',uiText('暂无成员')));
          });
          if ((team.kind || 'custom')!=='custom') continue;
          const path='/v0/teams/'+enc(team.id);
          if(can('members.manage') || can('teams.manage')) {
            const who=field(group,uiText('成员'),'select');
            for (const member of members) {
              const opt=node('option',member.name || member.accountId); opt.value=member.accountId; who.append(opt);
            }
            for (const [label,method] of [[uiText('加入团队'),'PUT'],[uiText('从团队移除'),'DELETE']]) {
              button(group,label,async()=>{
                if(!who.value || !window.confirm(uiText('{action}：{name}？',{action:label,name:who.selectedOptions[0].textContent}))) return;
                await client.request(path+'/people/'+enc(who.value),{method});
                await members();
              });
            }
          }
          if(can('teams.manage') && team.version) {
            const title=field(group,uiText('团队名称'),'input'); title.value=team.name;
            button(group,uiText('保存团队名称'),async()=>{
              if(!title.value.trim()) throw Error(uiText('请输入团队名称'));
              await client.request(path,{method:'PATCH',headers:{'If-Match':team.version},body:{name:title.value.trim(),mutationId:newId()}});
              await members();
            });
            button(group,uiText('删除团队'),async()=>{
              if(!window.confirm(uiText('删除团队「{name}」？',{name:team.name}))) return;
              await client.request(path,{method:'DELETE',headers:{'If-Match':team.version}});
              await members();
            });
          }
        }
      }
      async function invites() {
        const area=node('section'); content.replaceChildren(area);
        const list=await client.request('/v0/invites');
        area.append(node('h4',uiText('邀请成员')));
        const email=field(area,uiText('收件人邮箱（留空生成邀请链接）'),'input');
        email.type='email';
        const teams=await client.request('/v0/teams').then(r=>r.teams || []).catch(()=>[]);
        const choices=[];
        for(const t of teams.filter(t=>(t.kind || 'custom')==='custom')){
          const box=field(area,uiText('加入 {name}',{name:t.name}),'input');box.type='checkbox';choices.push([box,t.id]);
        }
        const result=node('div');
        button(area,uiText('创建邀请'),async()=>{
          if(!email.reportValidity()) return;
          const target=email.value.trim();
          if(!window.confirm(target?uiText('向 {email} 发送团队邀请？',{email:target}):uiText('创建可加入此服务器的邀请链接？'))) return;
          const teams=choices.filter(([box])=>box.checked).map(([,id])=>id);
          const {invite}=await client.request('/v0/invites',{method:'POST',body:{mutationId:newId(),...(target?{email:target}:{}),...(teams.length?{teams}:{})}});
          result.replaceChildren();
          if(invite.link) {const box=field(result,uiText('邀请链接'),'input');box.value=invite.link;box.readOnly=true;}
          else result.append(node('p', invite.deliveryStatus==='failed'?uiText('邀请已创建，邮件投递失败'):uiText('邀请已创建')));
        });
        area.append(result);
        for(const item of list.invites || []) {
          const row=node('div'); area.append(row);
          row.append(node('p',(item.email || uiText('链接邀请'))+' · '+item.status));
          if(item.status!=='pending') continue;
          const path='/v0/invites/'+enc(item.id);
          if(item.email) button(row,uiText('重新发送'),async()=>{
            if(!window.confirm(uiText('向 {email} 重新发送邀请？',{email:item.email}))) return;
            await client.request(path+'/resend',{method:'POST',body:{}}); await invites();
          });
          button(row,uiText('撤销邀请'),async()=>{
            if(!window.confirm(uiText('使这份邀请失效？'))) return;
            await client.request(path,{method:'DELETE'}); await invites();
          });
        }
      }
      const nav=node('nav'); root.querySelector('nav')?.remove(); root.insertBefore(nav,content);
      button(nav,uiText('查看成员与团队'),members);
      if(can('members.manage')) button(nav,uiText('邀请管理'),invites);
      if(client.credentials.oauth) button(nav,uiText('退出此团队服务器'),async()=>{
        if(!window.confirm(uiText('退出此服务器的团队成员身份，并从此设备移除连接？'))) return;
        try { await client.request('/v0/members/leave',{method:'POST',body:{}}); }
        catch(e) { if(e.status===409 && e.code==='last_owner')throw Error(uiText('请先指定另一位所有者')); throw e; }
        await leave();
      });
      await members();
    } catch(e) {
      if (root.isConnected && ticket===version) {
        content.replaceChildren(node('p',e.status===404 || e.status===501 ? uiText('此服务器未启用团队功能') : e.message));
      }
    }
  }
  root.ontoggle=()=>{if(root.open) void render();else {version++;root.querySelector('nav')?.remove();content.replaceChildren();}};
}
