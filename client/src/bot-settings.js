export function botPatch(previous,name,instructions) {
  const result={},title=name.trim();
  if(!title || [...title].length>256 || /[\x00-\x1f\x7f]/.test(title))throw Error('Bot 名称无效，最多支持 256 个字符');
  if(title!==previous.name)result.name=title;
  if(instructions!=null && instructions!==(previous.instructions || '')){
    if(new TextEncoder().encode(instructions).length>32768)throw Error('Bot 指令超过 32 KiB');
    result.instructions=instructions;
  }
  return result;
}

export async function updateBot(client,path,bot,route,method,body,valid,headers={}) {
  const send=version=>client.request(path+route,{method,body,headers:{...headers,'If-Match':version}});
  if(!bot.version || !valid())throw Error('Bot 设置已失效');
  try{return (await send(bot.version)).bot;}
  catch(e){
    if(e.status!==409 && e.status!==412)throw e;
    const current=(await client.request(path)).bot;
    if(!current?.version || current.editable===false || !valid())throw Error('无法继续编辑 Bot');
    return (await send(current.version)).bot;
  }
}

async function avatarFile(file) {
  if(!file || !/^image\//.test(file.type) || file.size>32*1024*1024)throw Error('请选择 32 MB 以内的图片');
  const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas');
  try{
    const side=Math.min(bitmap.width,bitmap.height),size=Math.min(512,side);
    canvas.width=size;canvas.height=size;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);
    ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,size,size);
    const jpg=await new Promise((ok,no)=>canvas.toBlob(b=>b?ok(b):no(Error('无法转换头像')),'image/jpeg',.9));
    return new Uint8Array(await jpg.arrayBuffer());
  }finally{bitmap.close();canvas.width=canvas.height=1;}
}

export function mountBotSettings(host,client,summary,{node,button,field,newId,onName}) {
  const initial=summary.editable===true || (!client.credentials.oauth && summary.editable!==false);
  if(!initial)return;
  const box=node('details'),body=node('section'),msg=node('p');
  box.append(node('summary','Bot 设置'),body,msg);host.append(box);
  msg.setAttribute('role','status');
  const path='/v0/bots/'+encodeURIComponent(summary.id);
  let epoch=0;
  box.ontoggle=async()=>{
    const ticket=++epoch,valid=()=>ticket===epoch && box.open && box.isConnected && !client.disposed;
    body.replaceChildren();msg.textContent='';
    if(!box.open)return;
    try {
      const fetched=(await client.request(path)).bot;
      let bot=fetched ? {...summary,...fetched} : null;
      if(!valid())return;
      if(!bot || bot.editable===false || (client.credentials.oauth && bot.editable!==true)){msg.textContent='此 Bot 不允许编辑';return;}
      const image=node('img');image.alt='Bot 头像';image.width=image.height=80;image.hidden=true;body.append(image);
      let imageTicket=0;
      async function showAvatar() {
        const id=++imageTicket;image.hidden=true;
        if(!bot.avatar)return;
        try{
          const bytes=await client.request(path+'/avatar',{responseType:'bytes'});
          if(!valid() || id!==imageTicket)return;
          const url=URL.createObjectURL(new Blob([bytes]));
          const loaded=new Image();
          loaded.onload=()=>{if(valid() && id===imageTicket){image.src=loaded.src;image.hidden=false;image.onload=image.onerror=()=>URL.revokeObjectURL(url);}else URL.revokeObjectURL(url);};
          loaded.onerror=()=>URL.revokeObjectURL(url);loaded.src=url;
        }catch{if(valid())msg.textContent='无法加载头像';}
      }
      const name=field(body,'Bot 名称','input');name.value=bot.name || '';
      const instructions=bot.editable===true || typeof bot.instructions==='string'?field(body,'Bot 指令','textarea'):null;
      if(instructions)instructions.value=bot.instructions || '';
      let busy=false;
      const run=async(route,method,data,headers)=>{
        if(busy || !valid())return;
        busy=true;msg.textContent='';
        try{
          const prev=bot, next=await updateBot(client,path,bot,route,method,data,valid,headers);
          if(!valid())return;
          if(!next?.version)throw Error('服务器未返回修改后的版本');
          if(name.value===prev.name || name.value.trim()===data?.name)name.value=next.name;
          if(instructions && (instructions.value===(prev.instructions || '') || instructions.value===data?.instructions))instructions.value=next.instructions ?? instructions.value;
          bot={...prev,...next};onName?.(bot.name);
          remove.hidden=!bot.avatar;
          if(route)await showAvatar();
          msg.textContent='Bot 设置已保存';
        }catch(e){if(valid())msg.textContent=e.message;}finally{busy=false;}
      };
      button(body,'保存 Bot 设置',async()=>{
        const patch=botPatch(bot,name.value,instructions?.value);
        if(Object.keys(patch).length)await run('','PATCH',{...patch,mutationId:newId()});
      });
      const input=field(body,'新 Bot 头像','input');input.type='file';input.accept='image/*';
      button(body,'更新 Bot 头像',async()=>{
        const bytes=await avatarFile(input.files?.[0]);
        if(valid())await run('/avatar','PUT',bytes,{'Content-Type':'image/jpeg'});input.value='';
      });
      const remove=button(body,'移除 Bot 头像',async()=>{if(confirm('移除这个 Bot 的头像？'))await run('/avatar','DELETE');});
      remove.hidden=!bot.avatar;await showAvatar();
    }catch(e){if(valid())msg.textContent=e.message;}
  };
}
