import { t as uiText } from './locale.js';
import { readAgentPhoto,readBoundedBytes } from './agent-photos.js';
import nacl from 'tweetnacl';
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import { hkdf } from '@noble/hashes/hkdf';
import { concat, random, b64url, unb64 } from './crypto.js';
import { pairingEmoji } from './pairing-emoji.js';

const utf8 = s => new TextEncoder().encode(s);
const protocol = 'happy-mobile-pair-v1';
const handshake = '/v0/mobile-connector/handshake';

function decode(value, length) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error(uiText('Agent 配对数据编码无效'));
  const bytes = unb64(value);
  if (b64url(bytes) !== value || (length && bytes.length !== length)) throw Error(uiText('Agent 配对数据长度或编码错误'));
  return bytes;
}
export function agentOrigin(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.origin !== value) throw Error(uiText('Agent 地址必须是规范的 HTTPS 源地址'));
  return u;
}
export function parseAgentLink(input) {
  const raw = String(input).trim(), prefix = 'happy://direct?';
  if (!raw.startsWith(prefix) || raw.length > 16384) throw Error(uiText('请扫描 Happy Agent 手机配对码'));
  const qr = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(raw.slice(prefix.length))));
  if (![1,2].includes(qr?.v)) throw Error(uiText('不支持此 Agent 配对码版本'));
  if (typeof qr.n !== 'string' || !qr.n.length || [...qr.n].length > 128 || /[\x00-\x1f\x7f-\x9f]/.test(qr.n))
    throw Error(uiText('Agent 配对码格式错误'));
  if (!Number.isFinite(qr.e) || qr.e <= Date.now()) throw Error(uiText('Agent 配对码已过期'));
  const base = {name:qr.n,expires:qr.e,token:decode(qr.t,32)};
  if (qr.v === 1) {
    if ('u' in qr) throw Error(uiText('Tailcat 配对码不应包含公网地址'));
    return {...base,...tailcatEndpoint(qr.a,qr.p)};
  }
  if ('a' in qr || 'p' in qr) throw Error(uiText('HTTPS 配对码不应包含 Tailcat 地址'));
  const origin = agentOrigin(qr.u);
  return {...base,origin:origin.origin,port:Number(origin.port || 443)};
}
function tailcatEndpoint(address,port) {
  if (typeof address !== 'string' || !address || address.length > 8192 || /[\x00-\x1f\x7f-\x9f]/.test(address) ||
      !Number.isInteger(port) || port < 1 || port > 65535) throw Error('Tailcat 连接信息无效');
  return {address,port};
}
function prefixed(field) {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0,field.length);
  return concat(len,field);
}
export class AgentPairCrypto {
  constructor(privateKey=random(32),nonce=random(32)) {
    this.privateKey=privateKey; this.nonce=nonce;
    this.publicKey=nacl.scalarMult.base(privateKey);
    this.commitment=sha256(concat(utf8(protocol+'/commit'),this.publicKey,nonce));
  }
  derive(serverKey,serverNonce,link) {
    const shared=nacl.scalarMult(this.privateKey,serverKey);
    if (!shared.some(Boolean)) throw Error(uiText('Agent 公钥无效'));
    const port=Uint8Array.of(link.port>>8,link.port&255);
    const fields=[link.token,this.commitment,this.publicKey,serverKey,this.nonce,serverNonce,utf8(link.origin ?? link.address),port];
    const hash=sha256(concat(utf8(protocol),...fields.map(prefixed)));
    const purpose=label=>hkdf(sha256,shared,hash,utf8(protocol+' '+label),32);
    const emojiHash=sha256(purpose('emoji')), confirm=purpose('confirm');
    const mac=role=>hmac(sha256,confirm,concat(utf8(role),hash));
    const emoji=Array.from({length:4},(_,i)=>{
      let index=emojiHash[i*8]&127;
      for (let j=1;j<8;j++) index=(index*256+emojiHash[i*8+j])%pairingEmoji.length;
      return pairingEmoji[index];
    });
    const proofs={ hash,emoji,deviceToken:purpose('device-token'),mobileMac:mac('mobile'),daemonMac:mac('daemon') };
    shared.fill(0); confirm.fill(0);
    return proofs;
  }
}
export async function agentTransport({origin,path,method='GET',body,bearer,headers={},responseType='json'}) {
  if (!origin) throw Error('此版本尚未加载 Tailcat 传输，请使用公网 HTTPS 配对码');
  const controller = new AbortController(), timer = setTimeout(()=>controller.abort(), 35000);
  try {
    const binary = body instanceof Uint8Array;
    const response = await fetch(origin+path, {method, signal:controller.signal, redirect:'error', credentials:'omit',
      headers:{...(body!=null && !binary ? {'Content-Type':'application/json'} : {}), ...headers, ...(bearer?{Authorization:'Bearer '+bearer}:{})},
      ...(body!=null ? {body:binary?body:JSON.stringify(body)}:{})});
    if (!response.ok) {
      let detail;
      try {
        const bytes=await readBoundedBytes(response,65536,'Agent 错误响应过大');
        detail=JSON.parse(new TextDecoder().decode(bytes));
      } catch {}
      const code = typeof detail?.code === 'string' && /^[a-z_]{1,48}$/.test(detail.code) ? detail.code : '';
      const failure = Error(uiText('Agent 请求失败 (HTTP {status})',{status:response.status}) + (code ? ' · ' + code : ''));
      failure.status = response.status; failure.code = code;
      throw failure;
    }
    if (responseType === 'bytes' && /^\/v0\/users\/[a-zA-Z0-9_-]+\/photo$/.test(path)) return await readAgentPhoto(response);
    if (responseType==='bytes' && /^\/v0\/messaging\/channels\/[^/]+\/files\/[a-f0-9]{64}(?:\?|$)/.test(path)) {
      const range=/^bytes=(\d+)-(\d+)$/.exec(headers.Range || '');
      const max=range ? Math.min(1048576,Math.max(0,Number(range[2])-Number(range[1])+1)) : 8388608;
      return await readBoundedBytes(response,max,'附件大小超出范围');
    }
    if (responseType === 'bytes') return new Uint8Array(await response.arrayBuffer());
    const text=await response.text();
    return text ? JSON.parse(text) : null;
  } finally { clearTimeout(timer); }
}
export class AgentPair {
  constructor(link,transport=agentTransport) {
    this.link=link; this.transport=transport; this.crypto=new AgentPairCrypto(); this.cancelled=false;
  }
  active() {
    if (this.cancelled) throw Error(uiText('Agent 配对已取消'));
    if (this.link.expires <= Date.now()) throw Error(uiText('Agent 配对码已过期'));
  }
  send(path,bearer,method,body) {
    return this.transport({origin:this.link.origin,address:this.link.address,port:this.link.port,path:handshake+path,bearer,method,body});
  }
  async start() {
    this.active();
    try {
      const r=await this.send('',b64url(this.link.token),'POST',{commitment:b64url(this.crypto.commitment),device:{name:'Happy Harmony',platform:'other'}});
      decode(r.handshakeId,32); this.id=r.handshakeId;
      if (this.cancelled) { await this.reject(); throw Error(uiText('配对已取消')); }
      if (!Number.isFinite(r.expiresAt)) throw Error(uiText('Agent 返回了无效的截止时间'));
      this.link.expires=Math.min(this.link.expires,r.expiresAt);
      this.active();
      this.proof=this.crypto.derive(decode(r.publicKey,32),decode(r.nonce,32),this.link);
      const result=await this.send('/reveal',this.id,'POST',{publicKey:b64url(this.crypto.publicKey),nonce:b64url(this.crypto.nonce)});
      this.active();
      if (result?.status!=='verifying') throw Error(uiText('Agent 未进入表情核对步骤'));
      return this.proof.emoji;
    } finally { this.crypto.privateKey.fill(0); this.link.token.fill(0); }
  }
  async confirm() {
    this.active();
    const proof=this.proof;
    if (!proof) throw Error(uiText('请先完成表情核对'));
    let result=await this.send('/confirm',this.id,'POST',{mac:b64url(proof.mobileMac)});
    while (true) {
      this.active();
      if (result?.status==='completed') {
        if (typeof result.deviceId !== 'string' || !result.deviceId || result.deviceId.length>128 ||
            !nacl.verify(proof.daemonMac,decode(result.mac,32))) throw Error(uiText('Agent 身份校验失败'));
        const endpoint=this.link.origin ? {origin:this.link.origin} : {address:this.link.address,port:this.link.port};
        const credentials={...endpoint,name:this.link.name,deviceId:result.deviceId,deviceToken:b64url(proof.deviceToken)};
        this.id=null; this.destroy();
        return credentials;
      }
      if (result?.status!=='verifying') throw Error(result?.status==='expired'?uiText('配对已过期'):uiText('配对已拒绝'));
      result=await this.send('?wait=25',this.id,'GET');
    }
  }
  destroy() {
    this.cancelled=true;
    if (this.proof) for (const key of ['deviceToken','mobileMac','daemonMac']) this.proof[key].fill(0);
    this.proof=null;
  }
  async reject() {
    this.destroy();
    const id=this.id; this.id=null;
    if (id) await this.send('/reject',id,'POST').catch(()=>{});
  }
}
export class AgentClient {
  constructor(credentials,transport=agentTransport) {
    this.endpoint=credentials.origin ? {origin:agentOrigin(credentials.origin).origin} : tailcatEndpoint(credentials.address,credentials.port);
    this.origin=this.endpoint.origin;
    decode(credentials.deviceToken,32);
    this.credentials=credentials; this.transport=transport;
  }
  request(path,options={}) {
    if(this.disposed) throw Error(uiText('连接已断开'));
    const base=this.origin ?? 'https://server.tailcat';
    if (typeof path!=='string' || !path.startsWith('/v0/') || new URL(path,base).origin!==base || !new URL(path,base).pathname.startsWith('/v0/')) throw Error('Agent API 路径无效');
    const {method='GET',body,headers,responseType}=options;
    const response=this.transport({...this.endpoint,path,method,body,headers,responseType,bearer:this.credentials.deviceToken});
    if(!response?.then)return response;
    return response.then(result=>{
      if(this.disposed)throw Error(uiText('连接已断开'));
      return result;
    });
  }
}
