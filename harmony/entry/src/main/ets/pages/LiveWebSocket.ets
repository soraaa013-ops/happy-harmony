import { webSocket } from '@kit.NetworkKit';
import { url, util } from '@kit.ArkTS';

export interface LiveSite {
  origin: string;
  artifact: string;
  bearer: string;
  site: string;
}
export interface LiveBody { code: number; mime: string; bytes: Uint8Array; }
const limit: number = 8 * 1024 * 1024;

function lineEnd(bytes: Uint8Array, pos: number, bound: number): number {
  for (let i=pos; i+1<Math.min(bytes.length,bound); i++) if (bytes[i] === 13 && bytes[i+1] === 10) return i;
  return -1;
}
function decode(bytes: Uint8Array): LiveBody {
  const decoder = util.TextDecoder.create('utf-8');
  let pos = 0, line = lineEnd(bytes,0,8192);
  if (line < 0) throw new Error('Invalid response');
  const status = /^HTTP\/1\.[01] (\d{3})\b/.exec(decoder.decodeToString(bytes.subarray(0,line)));
  if (!status) throw new Error('Invalid status');
  const code = Number(status[1]);
  let mime='application/octet-stream', chunked=false, length=-1;
  pos=line+2;
  while(true) {
    line=lineEnd(bytes,pos,65536);
    if (line<0) throw new Error('Invalid headers');
    if (line===pos) { pos+=2; break; }
    const header = decoder.decodeToString(bytes.subarray(pos,line));
    const colon = header.indexOf(':'); if(colon<1)throw new Error('Invalid header');
    const value = header.substring(colon+1).trim(), name = header.substring(0,colon).toLowerCase();
    if(name==='content-type')mime=value.split(';')[0].trim().toLowerCase();
    if(name==='content-length'){ if(!/^\d+$/.test(value))throw new Error('Invalid length');length=Number(value); }
    if(name==='transfer-encoding'){if(value.toLowerCase()!=='chunked')throw new Error('Unsupported transfer');chunked=true;}
    if(name==='content-encoding' && value.toLowerCase()!=='identity')throw new Error('Unsupported encoding');
    pos=line+2;
  }
  if (code<200 || code>=300) return {code:code>=400 && code<600?code:502,mime:'text/plain',bytes:new Uint8Array(0)};
  if (!chunked) {
    if ((length>=0 && bytes.length-pos!==length) || bytes.length-pos>limit)throw new Error('Incomplete body');
    return {code,mime,bytes:bytes.subarray(pos)};
  }
  const parts: Uint8Array[] = []; let size=0;
  while(true){
    line=lineEnd(bytes,pos,pos+256);if(line<0)throw new Error('Invalid chunk');
    const text=decoder.decodeToString(bytes.subarray(pos,line)).split(';')[0];
    if(!/^[a-f0-9]{1,8}$/i.test(text))throw new Error('Invalid chunk size');
    const count=parseInt(text,16);pos=line+2;
    if(count===0)break;
    if(pos+count+2>bytes.length || size+count>limit || bytes[pos+count]!==13 || bytes[pos+count+1]!==10 || parts.length>65536)throw new Error('Invalid chunk');
    parts.push(bytes.subarray(pos,pos+count));size+=count;pos+=count+2;
  }
  const result=new Uint8Array(size);pos=0;for(const p of parts){result.set(p,pos);pos+=p.length;}
  return {code,mime,bytes:result};
}

export function readLiveWebSocket(cfg: LiveSite, relative: string, reserve: (size: number) => boolean, register: (cancel: () => void) => void): Promise<LiveBody> {
  const base=new url.URL(cfg.origin), site=new url.URL(cfg.site);
  if(base.origin!==cfg.origin || base.protocol!=='https:' || base.username || base.password ||
    site.origin!==cfg.site || site.protocol!=='http:' || site.username || site.password ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(cfg.artifact) || !cfg.bearer || cfg.bearer.length>16384 || /[\s\r\n]/.test(cfg.bearer) ||
    !relative.startsWith('/') || relative.startsWith('//') || relative.length>8192 || /[\\\s]/.test(relative)) throw new Error('Invalid artifact');
  const target=new url.URL(relative,cfg.site);
  if(target.origin!==cfg.site)throw new Error('Invalid resource');
  return new Promise<LiveBody>((resolve,reject)=>{
    const socket=webSocket.createWebSocket();
    const parts: Uint8Array[]=[];let size=0,done=false;
    const stop=(success:boolean):void=>{
      if(done)return;done=true;reserve(-size);clearTimeout(timer);socket.close().catch(()=>{});
      if(!success){reject(new Error('Artifact WebSocket closed'));return;}
      const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}
      try{resolve(decode(bytes));}catch{reject(new Error('Invalid preview reply'));}
    };
    const timer=setTimeout(()=>stop(false),50000);
    register(() => stop(false));
    socket.on('open',()=>{
      const request='GET '+target.href+' HTTP/1.1\r\nHost: '+site.host+'\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n';
      socket.send(new util.TextEncoder().encodeInto(request).buffer).catch(()=>stop(false));
    });
    socket.on('message',(err,data)=>{
      if(done)return;
      if(err || typeof data==='string'){stop(false);return;}
      const buf=new Uint8Array(data);if(buf.length===0){stop(true);return;}
      if(size+buf.length>limit+256*1024 || parts.length>65536 || !reserve(buf.length)){stop(false);return;}size+=buf.length;parts.push(buf);
    });
    socket.on('error',()=>stop(false));
    socket.on('close',(_err,closed)=>stop(closed?.code===1000 && size>0));
    socket.connect(cfg.origin.replace(/^https:/,'wss:')+'/v0/artifacts/'+cfg.artifact+'/proxy/websocket',
      {header:{Authorization:'Bearer '+cfg.bearer}}).catch(()=>stop(false));
  });
}
