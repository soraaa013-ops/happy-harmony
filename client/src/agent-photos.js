import { b64 } from './crypto.js';

const limit=512*1024;
export function readAgentPhoto(response) {
  return readBoundedBytes(response,limit,'头像过大');
}
export async function readBoundedBytes(response,limit,error) {
  if (!response.body || Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel();
    throw Error(error);
  }
  const reader=response.body.getReader(), bytes=new Uint8Array(limit);
  let size=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();if(done)break;
      if(value.length>limit-size) { await reader.cancel();throw Error(error); }
      bytes.set(value,size);size+=value.length;
    }
  } finally { reader.releaseLock(); }
  return bytes.subarray(0,size);
}

function mime(bytes) {
  const starts=(prefix,offset=0)=>prefix.every((n,i)=>bytes[i+offset]===n);
  if(starts([255,216,255]))return 'image/jpeg';
  if(starts([137,80,78,71,13,10,26,10]))return 'image/png';
  if(starts([82,73,70,70]) && starts([87,69,66,80],8))return 'image/webp';
  return '';
}

export function agentFaces(client) {
  const cache=new Map(), lanes=[Promise.resolve(),Promise.resolve()];
  let next=0;
  function photo(id,version) {
    if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return;
    const key=id+'|'+version;
    if(cache.has(key))return cache.get(key);
    if(cache.size>=32)cache.delete(cache.keys().next().value);
    const slot=next++ % lanes.length;
    const result=lanes[slot].then(async ()=>{
      if(client.disposed)return '';
      const bytes=await client.request('/v0/users/'+encodeURIComponent(id)+'/photo',{
        responseType:'bytes',headers:{Range:'bytes=0-'+limit}
      });
      if (!(bytes instanceof Uint8Array) || bytes.length>limit)return '';
      const type=mime(bytes);
      return type ? 'data:'+type+';base64,'+b64(bytes) : '';
    }).catch(()=>'');
    lanes[slot]=result;cache.set(key,result);return result;
  }
  return function render(mark,id,name,image) {
    const thumb=image && typeof image==='object' ? image.thumbhash || 'photo' : '';
    const key=id+'|'+name+'|'+thumb;
    if(mark.dataset.face===key)return;
    mark.dataset.face=key;mark.textContent=Array.from(name.trim())[0] || '·';
    if(!thumb)return;
    Promise.resolve(photo(id,thumb)).then(src=>{
      if(!src || !mark.isConnected || mark.dataset.face!==key)return;
      const img=new Image();img.alt='';img.decoding='async';
      img.onload=()=>{if(mark.isConnected && mark.dataset.face===key)mark.replaceChildren(img);};
      img.src=src;
    });
  };
}
