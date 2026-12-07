import { t as uiText } from './locale.js';
export function cloudCustom(name,id,url,models,key) {
  name=name.trim();id=id.trim();key=key.trim();
  if(!name || name.length>80 || /[\x00-\x1f\x7f]/.test(name) || !/^[a-z][a-z0-9-]{1,31}$/.test(id))throw Error(uiText('服务商名称或 ID 无效'));
  let base;
  try{base=new URL(url.trim());}catch{throw Error(uiText('模型服务地址必须是 HTTPS 地址'));}
  if(base.protocol!=='https:' || base.username || base.password || base.search || base.hash)throw Error(uiText('模型服务地址必须是 HTTPS 地址'));
  const ids=[...new Set(models.split(/[\s,]+/).filter(Boolean))];
  if(!key || !ids.length)throw Error(uiText('请填写模型 ID 与 API 密钥'));
  return {id,name,baseUrl:url.trim(),protocol:'openai_responses',models:ids.map(id=>({id})),apiKey:key};
}
export function mountCloudProviders(host,client,{node,button,field,newId}) {
  const panel=node('details'),body=node('section'),msg=node('p');
  panel.append(node('summary',uiText('云模型连接')),body,msg);host.append(panel);msg.setAttribute('role','status');
  let revision=0;
  function select(area,label,entries) {
    const s=field(area,label,'select');
    for(const [id,name] of entries){const o=node('option',name);o.value=id;s.append(o);}
    return s;
  }
  function secret(area,label){const f=field(area,label,'input');f.type='password';f.autocomplete='off';f.spellcheck=false;return f;}
  async function load() {
    const ticket=++revision;
    const valid=()=>ticket===revision && panel.open && panel.isConnected && !client.disposed;
    body.replaceChildren();msg.textContent='';
    if(!panel.open)return;
    try{
      const catalog=await client.request('/v0/cloud/providers');
      if(!valid())return;
      const [perms,clis]=await Promise.all([client.request('/v0/permissions'),client.request('/v0/provider-clis').catch(e=>{
        if(e.status===404 || e.status===501)return {providerClis:[]};throw e;
      })]);
      if(!valid())return;
      for(const p of catalog.providers || []) {
        const row=node('details');row.append(node('summary',(p.name || p.id)+' · '+(p.source==='operator'?uiText('平台提供'):p.scope==='private'?uiText('个人'):uiText('团队'))));
        body.append(row);
        row.append(node('p',(p.enabled===false || (p.enabled==null && !p.models?.length)?uiText('未启用'):uiText('已启用'))+' · '+(p.vendors || []).join('、')),
          node('p',uiText('模型：{models}',{models:(p.models || []).join(', ')})),node('p',uiText('凭据数量：{count}',{count:p.credentialCount ?? 0})));
        for(const c of p.credentials || [])row.append(node('p',[c.label || c.id || c.credentialId,c.vendor,c.kind,c.enabled===false?uiText('已停用'):c.state].filter(Boolean).join(' · ')));
      }
      button(body,uiText('刷新云模型连接'),load);
      const scopes=[];
      if(perms?.granted?.includes('providers.own'))scopes.push(['private',uiText('仅我使用')]);
      if(perms?.granted?.includes('providers.manage'))scopes.push(['team',uiText('团队使用')]);
      if(!scopes.length)return;
      const ids=(clis.providerClis || []).map(c=>c.id),caps=catalog.capabilities || {apiKeys:true,codexSignIn:ids.includes('codex')};
      const scope=select(body,uiText('保存云连接到'),scopes);
      const choices=[];
      if(caps.apiKeys)choices.push(['openai','OpenAI API key'],['anthropic','Anthropic API key'],['grok','Grok API key'],['bedrock','Bedrock API key'],['aws','Bedrock AWS access keys']);
      if(caps.claudeSetupToken)choices.push(['setup','Claude setup token']);
      if(choices.length){
        const form=node('details');form.append(node('summary',uiText('添加云服务凭据')));body.append(form);
        const vendor=select(form,uiText('凭据类型'),choices),key=secret(form,uiText('服务商密钥')),keyId=field(form,'AWS Access Key ID','input'),region=field(form,uiText('AWS 区域（可选）'),'input');
        function kind(){
          key.value='';keyId.value='';keyId.parentElement.hidden=vendor.value!=='aws';
          region.parentElement.hidden=!['aws','bedrock'].includes(vendor.value) || (vendor.value==='bedrock' && scope.value==='private');
        }
        vendor.onchange=kind;scope.onchange=kind;kind();
        button(form,uiText('提交到所选云连接'),async()=>{
          const v=vendor.value,token=key.value.trim(),destination=scope.value,aws=v==='aws';
          if(!token || (aws && !keyId.value.trim()))throw Error(uiText('请输入凭据信息'));
          const name=aws?'bedrock':v==='setup'?'claude-code':v;
          if(!confirm(destination==='private'?uiText('将凭据提交给当前服务器的个人模型连接？'):uiText('将凭据提交给当前服务器的团队模型连接？')))return;
          const r=region.value.trim();
          if(v==='bedrock' && r && destination==='team'){
            await client.request('/v0/config',{method:'PATCH',body:{providers:{bedrock:{region:r}},mutationId:newId()}});
            if(!valid())return;
          }
          const payload={vendor:name,kind:aws?'aws_keys':v==='setup'?'oauth_token':'api_key',
            secret:aws?JSON.stringify({accessKeyId:keyId.value.trim(),secretAccessKey:token,...(r?{region:r}:{})}):token};
          key.value='';keyId.value='';
          try{await client.request('/v0/cloud/providers/'+encodeURIComponent(destination==='private'?'private':name)+'/credentials',{method:'POST',body:payload});}
          catch(e){throw Error(uiText('云服务拒绝凭据')+(e.status?' (HTTP '+e.status+')':''));}
          if(valid())await load();
        });
      }
      for(const cli of ['codex','claude']) {
        if(cli==='codex'?!caps.codexSignIn:!caps.claudeSignIn && !ids.includes('claude'))continue;
        const form=node('details');form.append(node('summary',cli==='codex'?uiText('ChatGPT 订阅登录'):uiText('Claude 订阅登录')));body.append(form);
        const opArea=node('section');form.append(opArea);
        const path='/v0/provider-clis/'+cli;
        let run=0,ownOperation=null,poll;
        const operationOf=answer=>(answer?.providerCli || answer)?.operation;
        async function assertOperation(expected) {
          const found=operationOf(await client.request(path))?.id;
          if(!valid() || !form.open || !expected || found!==expected || ownOperation!==expected)throw Error(uiText('本次云授权已结束或变更'));
        }
        async function operation(id,answer){
          if(!valid() || !form.open || id!==run)return;
          clearTimeout(poll);const op=operationOf(answer);
          opArea.replaceChildren();
          const start=async()=>{
            const target=scope.value==='private'?{scope:'private'}:{providerId:cli==='codex'?'codex':'claude-code'};
            const result=await client.request(path+'/sign-in',{method:'POST',body:{method:cli==='codex'?'device':'browser',target,mutationId:newId()}});
            ownOperation=operationOf(result)?.id || null;
            await operation(++run,result);
          };
          if(!op || ['failed','succeeded','cancelled'].includes(op.status)){
            if(op)opArea.append(node('p',op.status));
            button(opArea,uiText('开始云订阅授权'),start);return;
          }
          opArea.append(node('p',op.status));
          if(op.id!==ownOperation){opArea.append(node('p',uiText('服务器已有其他授权流程')));button(opArea,uiText('更新授权状态'),async()=>operation(++run,await client.request(path)));return;}
          const a=op.authorization;
          if(a?.url){
            const u=new URL(a.url);
            if(u.protocol==='https:' && !u.username && !u.password)button(opArea,uiText('在系统浏览器授权'),()=>window.HarmonyRandom?.openExternal?window.HarmonyRandom.openExternal(u.href):window.open(u.href,'_blank','noopener,noreferrer'));
          }
          if(a?.userCode)opArea.append(node('code',a.userCode));
          if(cli==='claude' && a?.acceptsCode){
            const code=secret(opArea,uiText('本次 Claude 授权码'));button(opArea,uiText('提交本次授权码'),async()=>{
              const value=code.value.trim();if(!value)return;await assertOperation(op.id);code.value='';
              const next=await client.request(path+'/sign-in/code',{method:'POST',body:{code:value,mutationId:newId()}});
              await operation(++run,next);
            });
          }
          button(opArea,uiText('更新授权状态'),async()=>operation(++run,await client.request(path)));
          button(opArea,uiText('取消云订阅授权'),async()=>{
            await assertOperation(op.id);await client.request(path+'/cancel',{method:'POST',body:{mutationId:newId()}});
            if(valid())await operation(++run,await client.request(path));
          });
          async function check() {
            if(!valid() || !form.open || id!==run)return;
            if(!document.hidden){
              try{
                const result=await client.request(path),next=operationOf(result);
                if(!valid() || !form.open || id!==run)return;
                if(!next || next.id!==op.id || next.status!==op.status || JSON.stringify(next.authorization)!==JSON.stringify(a)){
                  await operation(id,result);return;
                }
              }catch{if(valid())msg.textContent=uiText('暂时无法更新授权状态');}
            }
            if(valid() && form.open && id===run)poll=setTimeout(check,3000);
          }
          poll=setTimeout(check,3000);
        }
        form.ontoggle=async()=>{clearTimeout(poll);const id=++run;if(!form.open)return;try{await operation(id,await client.request(path));}catch(e){if(valid())msg.textContent=uiText('无法读取服务商授权状态');}};
      }
      if(scopes.some(([s])=>s==='team')){
        const form=node('details');form.append(node('summary',uiText('定义团队自选模型端点')));body.append(form);
        const name=field(form,uiText('端点名称'),'input'),id=field(form,uiText('端点 ID'),'input'),url=field(form,uiText('HTTPS API 地址'),'input');
        const models=field(form,uiText('模型 ID（用空格或逗号分隔）'),'textarea'),key=secret(form,uiText('端点 API 密钥'));
        button(form,uiText('创建团队模型端点'),async()=>{
          const {id:identifier,...data}=cloudCustom(name.value,id.value,url.value,models.value,key.value),path='/v0/providers/'+encodeURIComponent(identifier);
          if(!confirm(uiText('将新模型端点和凭据保存到当前团队？')))return;
          try{await client.request(path);throw Error(uiText('已经存在该端点 ID'));}catch(e){if(e.status!==404)throw e;}
          if(!valid())return;key.value='';
          try{await client.request(path,{method:'PUT',headers:{'If-None-Match':'*'},body:{...data,mutationId:newId()}});}
          catch(e){throw Error(uiText('服务器未接受新端点')+(e.status?' (HTTP '+e.status+')':''));}
          if(valid())await load();
        });
      }
    }catch(e){if(valid())msg.textContent=[404,501].includes(e.status)?uiText('此服务器没有云端模型配置接口'):e.message;}
  }
  panel.ontoggle=load;
}
