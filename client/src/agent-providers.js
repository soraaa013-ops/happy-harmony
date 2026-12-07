export function mountAgentProviders(host,client,{node,button,field,newId}) {
  const box=node('details'), list=node('section');
  box.append(node('summary','模型服务商账户'));host.append(box);
  let revision=0;
  async function load() {
    const ticket=++revision;
    const answer=await client.request('/v0/config');
    if (!box.isConnected || ticket!==revision) return;
    list.replaceChildren();
    const config=answer.config || answer;
    for (const [id,provider] of Object.entries(config.providers || {})) {
      const row=node('details'), content=node('section'), path='/v0/providers/'+encodeURIComponent(id);
      row.append(node('summary',(provider.name || id)+(provider.enabled===false?' · 已停用':'')));list.append(row);
      const mutation=(route,method,data={})=>client.request(path+route,{method,body:{...data,mutationId:newId()}});
      let version=0;
      async function draw() {
        const seq=++version;
        const [result,usage]=await Promise.all([
          client.request(path+'/sign-in').catch(e=>{
            if (e.status===404 || (e.status===409 && e.code==='not_supported')) return null;
            throw e;
          }),
          client.request('/v0/usage').catch(()=>null)
        ]);
        if (seq!==version || !row.isConnected) return;
        const info=result?.providerSignIn || result, reading=usage?.providers?.find(p=>p.providerId===id);
        const signIn={signed_in:'已登录',signed_out:'已退出',unknown:'登录状态未知'}[reading?.signIn];
        const source={internal:'服务器托管凭据',system:'系统 CLI 凭据',configured:'服务器配置凭据'}[info?.credential?.source];
        content.replaceChildren(node('p',[source,signIn,info?.account?.email,info?.account?.plan,info?.operation?.status].filter(Boolean).join(' · ') || '尚无账户状态'));
        if (!info) {
          content.append(node('p','此服务商或服务器版本未提供登录操作'));return;
        }
        if (info.installed===false) content.append(node('p','服务器未安装此 CLI'));
        const auth=info.operation?.authorization, waiting=['waiting','running'].includes(info.operation?.status);
        if (waiting && auth?.url) {
          const url=new URL(auth.url);
          if (url.protocol==='https:' && !url.username && !url.password) {
            button(content,'在浏览器完成授权',()=>window.HarmonyRandom?.openExternal ? window.HarmonyRandom.openExternal(url.href) : window.open(url.href,'_blank','noopener,noreferrer'));
          }
          if (auth.userCode) content.append(node('code',auth.userCode));
          if (auth.acceptsCode) {
            const code=field(content,'授权码','input');code.autocomplete='off';
            button(content,'提交授权码',async()=>{const value=code.value.trim();if(!value) return;await mutation('/sign-in/code','POST',{code:value});code.value='';await draw();});
          }
        }
        if (waiting) button(content,'取消此次授权',async()=>{await mutation('/sign-in/cancel','POST');await draw();});
        else if(info.installed!==false && info.credential?.source==='internal') {
          const methods=info.credential.methods || [];
          const method=methods.includes('device')?'device':info.cliId==='claude' && methods.includes('browser')?'browser':null;
          if (method) button(content,'开始服务商登录',async()=>{await mutation('/sign-in','POST',{method});await draw();});
        }
        if(info.credential?.acceptsToken && info.credential.source==='internal') {
          const token=field(content,'服务商提供的 setup token','input');token.type='password';token.autocomplete='new-password';
          button(content,'保存到此服务器',async()=>{if(!token.value || !confirm('将令牌发送给当前连接的服务器，用于此服务商账户？'))return;
            await mutation('/token','PUT',{token:token.value});token.value='';await draw();});
        }
        if(info.operation?.error?.code)content.append(node('p','登录错误 · '+info.operation.error.code));
      }
      button(row,'查看账户与授权状态',draw);
      button(row,provider.enabled===false?'启用服务商':'停用服务商',async()=>{
        if (!confirm('更改此服务器上的 '+(provider.name || id)+' 启用状态？'))return;
        await client.request('/v0/config',{method:'PATCH',body:{providers:{[id]:{enabled:provider.enabled===false}},mutationId:newId()}});await load();
      });
      row.append(content);
    }
  }
  const refresh=button(box,'刷新服务商',load);box.append(list);
  box.ontoggle=()=>{if(box.open && !list.childElementCount)refresh.click();};
}
