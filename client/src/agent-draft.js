// Keep the timestamp of the edit across retries and navigation. The Agent uses it to order drafts across devices.
export function watchAgentDraft({input,modeInputs,getMode,write,newId,report,store,initial}) {
  let edit=initial, timer, sending, inactive=false, last=initial?.updatedAt || 0;
  const note=(value,time=Date.now()) => {
    last=Math.max(time,last+1);
    edit={draft:value,updatedAt:last,mutationId:newId()};
    try {store?.update('edit',edit);} catch {report('此设备无法备份未同步的草稿');}
    clearTimeout(timer);timer=setTimeout(background,600);
  };
  function changed() { note(input.value ? {...getMode(),text:input.value} : null); }
  function flush() {
    clearTimeout(timer);
    if (sending) return sending.then(()=>edit ? flush() : undefined);
    if (!edit) return Promise.resolve();
    const current=edit;
    sending=Promise.resolve().then(()=>write(current)).then(result=>{
      if(edit===current) edit=null;
      try {store?.update('edit',null,current.mutationId);} catch { /* Retry on the next open. */ }
      if(!inactive && !edit && result?.draft?.updatedAt>current.updatedAt) report('另一台设备有更新的草稿');
    }).finally(()=>{sending=null;});
    return sending.then(()=>edit && edit!==current ? flush() : undefined);
  }
  function background() { if(edit) void flush().catch(()=>{if(!inactive)report('草稿尚未同步，可点「保存会话草稿」重试');}); }
  const hide=()=>{if(document.hidden)background();};
  if (edit) timer=setTimeout(background,200);
  input.addEventListener('input',changed);
  for(const field of modeInputs)field.addEventListener('change',changed);
  document.addEventListener('visibilitychange',hide);
  window.addEventListener('pagehide',background);
  return {
    save(){if(!edit)changed();return flush();},
    sent(time){
      let newer;
      try {newer=store?.read().edit?.updatedAt>time;} catch {}
      if(newer)return;
      note(null,time);background();
    },
    dispose(){inactive=true;input.removeEventListener('input',changed);for(const field of modeInputs)field.removeEventListener('change',changed);
      document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',background);background();}
  };
}
