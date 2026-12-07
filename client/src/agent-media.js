import { sha256 } from '@noble/hashes/sha256';
import { b64 } from './crypto.js';

export async function uploadAgentFile(client, agentPath, file, active) {
  if (file.size > 1024 ** 3) throw Error('Agent 附件最大为 1 GiB');
  const chunk = 1024 * 1024, hash = sha256.create();
  const read = async (start,end) => {
    if (!active()) throw Error('已切换会话');
    return new Uint8Array(await file.slice(start,end).arrayBuffer());
  };
  for (let i=0; i<file.size; i+=chunk) hash.update(await read(i,i+chunk));
  const id = Array.from(hash.digest(),x=>x.toString(16).padStart(2,'0')).join('');
  const name = '?name=' + encodeURIComponent(file.name);
  const route = agentPath + '/attachments/' + id + name;
  const mime = file.type || 'application/octet-stream';
  const put = (url, body, headers) => client.request(url,{method:'PUT',headers:{'Content-Type':mime,...headers},body});
  let response;
  try {
    if (file.size <= chunk) response = await put(route, await read(0,file.size));
    else {
      response = await put(route,new Uint8Array(),{'Content-Range':'bytes */'+file.size});
      while (!response.attachment) {
        const ranges = response.upload?.received;
        if (!Array.isArray(ranges)) throw Error('Agent 未返回上传进度');
        let offset=0, end=file.size;
        for (const range of [...ranges].sort((a,b)=>a.start-b.start)) {
          if (range.start>offset) {end=range.start; break;}
          offset=Math.max(offset,range.end+1);
        }
        end=Math.min(end,offset+chunk);
        if (end<=offset) throw Error('Agent 未确认完整附件');
        response=await put(route,await read(offset,end),{'Content-Range':`bytes ${offset}-${end-1}/${file.size}`});
        if (!response.attachment && !response.upload?.received?.some(r=>r.start<=offset && r.end>=end-1)) throw Error('Agent 未保存本段附件');
      }
    }
  } catch(e) {
    if (![404,405,501].includes(e.status) || file.size>15*chunk) throw e;
    const bytes=await read(0,file.size);
    try { response=await put(agentPath+'/attachments'+name,bytes); }
    catch(err) {
      if (mime.startsWith('image/') && [404,405,501].includes(err.status)) return {type:'image',mimeType:mime,data:b64(bytes)};
      throw err;
    }
  }
  if (response.attachment?.id !== id) throw Error('Agent 返回的附件校验值不匹配');
  return {type:'file',attachment:id,name:file.name};
}

export function mediaButton(label, mime, getBytes) {
  const button=document.createElement('button'); button.type='button'; button.textContent=label || '查看媒体';
  button.onclick=async () => {
    button.disabled=true;
    try {
      const bytes=await getBytes();
      if (!button.isConnected) return;
      if (/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm)|audio\/(mpeg|ogg|wav|mp4))$/.test(mime)) {
        const tag=mime.startsWith('image/')?'img':mime.split('/')[0];
        const el=document.createElement(tag);
        el.controls=true; el.alt=label; el.style.maxWidth='100%';
        const objectUrl=URL.createObjectURL(new Blob([bytes],{type:mime})); el.src=objectUrl;
        const observer=new MutationObserver(()=>{ if (!el.isConnected) {URL.revokeObjectURL(objectUrl); observer.disconnect();} });
        observer.observe(document.body,{childList:true,subtree:true}); button.replaceWith(el);
      } else if(window.HarmonyRandom?.saveFile) {
        window.HarmonyRandom.saveFile(label.split(/[\\/]/).pop() || 'file', b64(bytes));
      } else {
        const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([bytes])); a.download=label; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }
    } catch(e) { button.textContent='重试 · '+e.message; }
    finally { button.disabled=false; }
  };
  return button;
}
