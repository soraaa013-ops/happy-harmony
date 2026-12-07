import {t} from './locale.js';
import {sha256} from '@noble/hashes/sha256';
import {bytesToHex} from '@noble/hashes/utils';
import {b64, b64url, random} from './crypto.js';
import {mediaButton} from './agent-media.js';
import {streamMedia} from './stream-media.js';

const chunk = 1024 * 1024;
const limit = 1024 * chunk;
const digestPattern = /^[a-f0-9]{64}$/;
const kinds = new Set(['document','photo','video']);

export function validChannelFile(file) {
  return file && digestPattern.test(file.digest) && typeof file.name === 'string' && file.name.length > 0 && file.name.length<=1024 &&
    typeof file.mime === 'string' && kinds.has(file.kind) && Number.isSafeInteger(file.size) && file.size >= 0 && file.size <= limit;
}

function checkActive(active) {
  if (!active()) throw Error(t('已离开当前频道'));
}

function missingRange(received, total) {
  let offset = 0;
  if (!Array.isArray(received)) throw Error('上传进度格式无效');
  for (const pair of received) {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isSafeInteger) ||
        pair[0] < 0 || pair[1] < pair[0] || pair[1] >= total) throw Error('服务器返回了无效的上传区间');
  }
  for (const [start,end] of [...received].sort((a,b)=>a[0]-b[0])) {
    if (start > offset) return [offset, Math.min(start, offset + chunk)];
    offset = Math.max(offset, end+1);
  }
  return [offset, Math.min(total, offset + chunk)];
}

export async function uploadChannelFile(client, path, file, active, progress = ()=>{}) {
  if (file.size > limit || (file.type.startsWith('image/') && file.size > 50*chunk)) throw Error('图片最大 50 MiB，其他附件最大 1 GiB');
  const hash = sha256.create();
  for(let start=0; start<file.size; start+=chunk) {
    checkActive(active);
    hash.update(new Uint8Array(await file.slice(start, start+chunk).arrayBuffer()));
  }
  const digest = bytesToHex(hash.digest());
  const route = path+'/uploads/'+digest+'?name='+encodeURIComponent(file.name);
  let next,failures=0;
  for (;;) {
    checkActive(active);
    const headers = {'Content-Type':file.type || 'application/octet-stream'};
    let bytes = new Uint8Array(0);
    if (next) {
      bytes = new Uint8Array(await file.slice(...next).arrayBuffer());
      headers['Content-Range'] = 'bytes '+next[0]+'-'+(next[1]-1)+'/'+file.size;
    } else if(file.size) headers['Content-Range'] = 'bytes */'+file.size;
    checkActive(active);
    let result;
    try {
      result = await client.request(route,{method:'PUT',headers,body:bytes});
    } catch(e) {
      checkActive(active);
      if((e.status && ![408,429,502,503,504].includes(e.status)) || ++failures>=3)throw e;
      await new Promise(resolve=>setTimeout(resolve,250*failures));
      next=undefined;continue;
    }
    checkActive(active);
    // A processed photo may have a different digest than the selected source.
    if (validChannelFile(result?.file)) {
      progress(file.size);
      return {digest:result.file.digest, name:file.name};
    }
    const upload = result?.upload;
    if (upload?.digest !== digest || upload.total !== file.size) throw Error('服务器未确认上传');
    const range = missingRange(upload.received, file.size);
    if (range[1] <= range[0] || (next && range[0] < next[1])) throw Error('服务器未保存本段附件');
    if(next)failures=0;
    next = range;
    progress(next[0]);
  }
}

export async function writeChannelFile(client, path, file, sink, active) {
  const hash=sha256.create();
  const route=path+'/files/'+file.digest;
  try {
    for(let start=0;start<file.size;start+=chunk) {
      checkActive(active);
      const end=Math.min(file.size,start+chunk)-1;
      const bytes=await client.request(route,{headers:{Range:'bytes='+start+'-'+end},responseType:'bytes'});
      checkActive(active);
      if(!(bytes instanceof Uint8Array) || bytes.length!==end-start+1) throw Error('附件分段不完整');
      hash.update(bytes);
      await sink.write(bytes,start);
    }
    if(bytesToHex(hash.digest())!==file.digest) throw Error(t('附件校验失败，请重试'));
    checkActive(active);
    await sink.close();
  } catch(err) {await sink.abort().catch(()=>{});throw err;}
}

function nativeFileCall(method,transfer,fields={}) {
  const requestId=b64url(random(12));
  return new Promise((resolve,reject)=>{
    const finish=(error)=>{
      clearTimeout(timeout);window.removeEventListener('harmony-file-export',receive);
      if(error)reject(Error(error));else resolve();
    };
    const receive=({detail})=>{if(detail?.id===requestId)finish(detail.error);};
    const timeout=setTimeout(()=>finish('保存操作超时'),method==='finish'?300000:30000);
    window.addEventListener('harmony-file-export',receive);
    try {window.HarmonyRandom.fileExport(requestId,JSON.stringify({method,transfer,...fields}));}
    catch(e){finish(e.message || '无法保存文件');}
  });
}
async function sinkFor(file) {
  const name=file.name.split(/[\\/]/).pop()?.replace(/[\x00-\x1F\x7F]/g,'').slice(0,220) || 'attachment';
  if(window.HarmonyRandom?.fileExport) {
    const id=b64url(random(12));
    await nativeFileCall('begin',id,{name,size:file.size});
    return {write:(bytes,offset)=>nativeFileCall('write',id,{offset,content:b64(bytes)}),
      close:()=>nativeFileCall('finish',id),abort:()=>nativeFileCall('cancel',id)};
  }
  if(window.showSaveFilePicker) {
    const handle=await window.showSaveFilePicker({suggestedName:name});
    return await handle.createWritable();
  }
  if(file.size>16*chunk) throw Error('请在鸿蒙应用或支持文件选择器的浏览器保存此附件');
  const parts=[];
  return {async write(bytes){parts.push(bytes);},async close(){
    const url=URL.createObjectURL(new Blob(parts,{type:'application/octet-stream'}));
    const a=document.createElement('a');a.download=name;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  },async abort(){parts.length=0;}};
}

export function renderChannelFiles(host,files,client,path,active) {
  for(const file of (Array.isArray(files)?files:[]).filter(validChannelFile).slice(0,10)) {
    const group=document.createElement('div');
    group.className='channel-file';
    const route=path+'/files/'+file.digest;
    const read=headers=>client.request(route,{headers,responseType:'bytes'});
    const stream=streamMedia(file.name,file.mime,file.size,read);
    if(stream)group.append(stream);
    const variant=file.kind==='video'?'poster':'preview';
    const preview=file.kind==='video'?file.video?.poster:file.photo?.preview;
    if(file.kind==='photo' || (file.kind==='video' && preview)) {
      const display=preview && digestPattern.test(preview.digest) ? preview : file;
      if (/^image\/(?:jpeg|png|webp|gif)$/i.test(display.mime) && Number.isSafeInteger(display.size) && display.size>0 && display.size<=8*chunk)
        group.append(mediaButton(file.name,display.mime,async()=>{
          const bytes=await client.request(route+(display===preview?'?variant='+variant:''),{responseType:'bytes'});
          checkActive(active);
          if(bytes?.length!==display.size || bytesToHex(sha256(bytes))!==display.digest) throw Error(t('附件校验失败，请重试'));
          return bytes;
        }));
    }
    const save=document.createElement('button');save.type='button'; save.textContent=t('保存')+' '+file.name;
    const status=document.createElement('span');status.setAttribute('role','status');
    save.onclick=async()=>{
      save.disabled=true;
      try {await writeChannelFile(client,path,file,await sinkFor(file),active);status.textContent=t('已保存');}
      catch(e){status.textContent=e.name==='AbortError'?t('已取消保存'):e.message;}
      finally{save.disabled=false;}
    };
    group.append(save,status);host.append(group);
  }
}
