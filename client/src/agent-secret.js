import { t as uiText } from './locale.js';
export function secretPrompt(host,prompt,{client,node,field,button,newId,answer}) {
  const request=prompt.secretRequest,variables=request.environmentVariables;
  const valid=Array.isArray(variables) && variables.length>0 && variables.length<=64 &&
    variables.every(v=>typeof v?.name==='string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(v.name)) &&
    new Set(variables.map(v=>v.name.toLowerCase())).size===variables.length;
  if(!valid){host.append(node('p',uiText('凭据请求缺少有效的变量名称')));return;}
  host.append(node('h4',prompt.header || uiText('Agent 请求凭据')),node('p',prompt.question || ''));
  if(request.description) host.append(node('p',request.description));
  const catalog=node('section'),create=node('details'),status=node('p');
  create.append(node('summary',uiText('创建新凭据')));host.append(catalog,create,status);
  status.setAttribute('role','status');
  let sending=false, created=null, mutation=newId();
  const inputs=[];
  const name=field(create,uiText('凭据标识（可选）'),'input');name.value=request.suggestedId || '';name.autocomplete='off';
  for(const v of variables) {
    const input=field(create,v.name+(v.description?' · '+v.description:''),'input');
    input.maxLength=65536;input.type='password';input.autocomplete='off';input.spellcheck=false;
    inputs.push(input);
    input.oninput=()=>{mutation=newId();};
  }
  name.oninput=()=>{mutation=newId();};
  function wipe(){for(const input of inputs)input.value='';}
  function here(){return host.isConnected && host.contains(status) && !client.disposed;}
  async function reply(id) {
    if(!here())return;
    try { await answer({[prompt.id]:[id]}); }
    catch { if(here())status.textContent=uiText('回答未获确认，可以使用同一凭据重试'); }
  }
  async function protect(action) {
    if(sending)return;
    sending=true;
    try {await action();}
    finally {sending=false;}
  }
  let cursorButton;
  async function list(cursor) {
    if(!cursor)catalog.replaceChildren();else cursorButton?.remove();
    const hold=node('p',uiText('正在读取可用凭据'));catalog.append(hold);
    try{
      const {secrets,nextCursor}=await client.request('/v0/secrets'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
      if(!here())return;
      const matches=(secrets || []).filter(s=>typeof s.id==='string' && s.id && s.availableToAgents!==false &&
        Array.isArray(s.environmentVariables) && variables.every(v=>s.environmentVariables.some(n=>typeof n==='string' && n.toLowerCase()===v.name.toLowerCase())));
      hold.textContent=matches.length?uiText('选择已有凭据'):uiText('本页没有符合条件的已有凭据');
      if(nextCursor && nextCursor!==cursor) cursorButton=button(catalog,uiText('下一页凭据'),()=>list(nextCursor));
      for(const s of matches) {
        const wrap=node('div');catalog.append(wrap);
        if(s.description)wrap.append(node('p',s.description));
        button(wrap,uiText('使用 {name}',{name:s.id}),()=>protect(async()=>{wipe();await reply(s.id);}));
      }
    }catch{if(here()){hold.textContent='无法读取凭据目录';button(catalog,uiText('重试读取目录'),()=>list(cursor));}}
  }
  const submit=button(create,uiText('创建凭据并回答'),()=>protect(async()=>{
    if(created){await reply(created);return;}
    if(inputs.some(i=>!i.value.trim())){status.textContent=uiText('请填写请求中的每项凭据');return;}
    if(name.value.trim() && !/^[a-z][a-z0-9_-]{1,31}$/.test(name.value.trim())){status.textContent=uiText('凭据标识应为 2–32 个小写字母、数字、下划线或短横线，首字符为字母');return;}
    const record=Object.fromEntries(variables.map((v,i)=>[v.name,inputs[i].value]));
    let result;
    try{
      result=await client.request('/v0/secrets',{method:'POST',body:{...(name.value.trim()?{id:name.value.trim()}:{}),
        ...(request.description?{description:request.description}:{}),availableToAgents:true,environment:record,mutationId:mutation}});
    }catch(e){
      if(here())status.textContent=e.status===409?uiText('凭据标识已被占用'):'创建未获确认，请重试或读取已有凭据';
      return;
    }finally {for(const k of Object.keys(record))delete record[k];}
    if(!here())return;
    if(typeof result?.secret?.id!=='string' || !result.secret.id){status.textContent=uiText('服务器未确认凭据标识');return;}
    created=result.secret.id;wipe();inputs.forEach(i=>i.disabled=true);name.disabled=true;
    submit.textContent=uiText('用已创建的凭据重试回答');catalog.replaceChildren();
    await reply(created);
  }));
  button(create,uiText('清空并取消'),()=>{if(sending)return;wipe();create.open=false;});
  // The question is inserted after this render returns; requests may resolve synchronously in tests.
  queueMicrotask(()=>{if(here())void list();});
}
