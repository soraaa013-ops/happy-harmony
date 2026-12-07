import { t as uiText } from './locale.js';
import { sha256 } from '@noble/hashes/sha256';
import { b64url, random, unb64 } from './crypto.js';
import { agentOrigin } from './agent-connection.js';

const redirectUri='happy://oauth/callback';
const utf8=value=>new TextEncoder().encode(value);

export function serverInvite(raw) {
  const match=/^happy:\/\/([a-z][a-z0-9]{23})\/server\?url=([A-Za-z0-9%~!.*'()_-]+)$/.exec(raw.trim());
  if (!match || raw.length>4096) throw Error(uiText('团队服务器二维码格式错误'));
  const url=decodeURIComponent(match[2]);
  const origin=agentOrigin(new URL(url).origin).origin;
  if (url!==origin+'/') throw Error(uiText('仅支持以 HTTPS 根地址提供的团队服务器'));
  return {origin,instanceId:match[1]};
}
function trustedEndpoint(value) {
  if (typeof value!=='string') throw Error(uiText('缺少 OAuth 端点'));
  const u=new URL(value);
  if (u.protocol!=='https:' || u.username || u.password || u.hash) throw Error(uiText('OAuth 端点须使用 HTTPS'));
  return u;
}
export function validateMethod(value) {
  if (!value || value.type!=='oauth' || !value.clientId || !value.id) throw Error(uiText('服务器未提供 OAuth 登录'));
  const auth=trustedEndpoint(value.authorizationUrl), token=trustedEndpoint(value.tokenUrl);
  const refresh=value.refreshUrl ? trustedEndpoint(value.refreshUrl) : null;
  if (auth.origin!==token.origin || (refresh && refresh.origin!==auth.origin)) throw Error(uiText('授权服务与令牌端点来源不同'));
  return {id:value.id,name:value.name || value.id,authorizationUrl:auth.href,tokenUrl:token.href,
    refreshUrl:refresh?.href,clientId:value.clientId,scope:value.scope,resource:value.resource};
}
export async function teamMethods(invite,transport) {
  const result=await transport({origin:invite.origin,path:'/v0/authentication',method:'GET'});
  const methods=[];
  for(const data of result?.methods || []) {
    try {
      const method=validateMethod(data);
      if(!methods.some(m=>m.id===method.id)) methods.push(method);
    } catch { /* Discovery may include providers this client cannot use. */ }
  }
  if(!methods.length) throw Error(uiText('服务器未提供可用的 OAuth 登录'));
  return methods;
}
export async function discoverTeam(invite,transport,id) {
  const methods=await teamMethods(invite,transport);
  const method=id ? methods.find(m=>m.id===id) : methods[0];
  if(!method) throw Error(uiText('团队登录配置已改变，请重新登录'));
  return method;
}
export function beginOAuth(method) {
  const verifier=b64url(random(48)),state=b64url(random(24)),url=new URL(method.authorizationUrl);
  const params={client_id:method.clientId,response_type:'code',state,redirect_uri:redirectUri,
    code_challenge:b64url(sha256(utf8(verifier))),code_challenge_method:'S256'};
  if (method.scope) params.scope=method.scope;
  if (method.resource) params.resource=method.resource;
  for (const [name,value] of Object.entries(params)) url.searchParams.set(name,value);
  return {method,verifier,state,url:url.href,expires:Date.now()+10*60*1000};
}
export function callbackCode(pending,callback) {
  const url=new URL(callback);
  if (pending.expires<Date.now() || callback.split('?')[0]!==redirectUri || url.hash ||
      url.searchParams.getAll('state').length!==1 || url.searchParams.get('state')!==pending.state) throw Error(uiText('授权回调已过期或不属于这次登录'));
  const codes=url.searchParams.getAll('code');
  if (codes.length!==1 || !codes[0] || url.searchParams.has('error')) throw Error(uiText('授权未完成'));
  return codes[0];
}
export async function webAuthForm(origin,url,fields) {
  const r=await fetch(url,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams(fields),redirect:'error',credentials:'omit'});
  if (!r.ok) throw Error(uiText('授权服务未接受请求，请重新登录'));
  const text=await r.text();return text ? JSON.parse(text) : null;
}
function checkAudience(token,origin) {
  if(typeof token!=='string' || token.length>16384 || token.split('.').length!==3) throw Error(uiText('OAuth 令牌无效'));
  const claims=JSON.parse(new TextDecoder().decode(unb64(token.split('.')[1])));
  const aud=Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if(!aud.some(a=>a===origin || a===origin+'/')) throw Error(uiText('OAuth 令牌分配给了另一台服务器'));
}
function grant(result,origin,method,previous) {
  if (result.token_type?.toLowerCase()!=='bearer') throw Error(uiText('OAuth 服务返回了无效的令牌类型'));
  checkAudience(result.access_token,origin);
  return {method,accessToken:result.access_token,refreshToken:result.refresh_token || previous || null,
    expiresAt:Number(result.expires_in)>0 ? Date.now()+Number(result.expires_in)*1000 : null};
}
export async function teamExchange(invite,pending,callback,authForm=webAuthForm) {
  const code=callbackCode(pending,callback),method=pending.method;
  const fields={grant_type:'authorization_code',client_id:method.clientId,redirect_uri:redirectUri,
    code_verifier:pending.verifier,code,...(method.resource?{resource:method.resource}:{})};
  const result=await authForm(invite.origin,method.tokenUrl,fields);
  const oauth=grant(result,invite.origin,method);
  return {...invite,name:new URL(invite.origin).host,oauth};
}
export class TeamClient {
  constructor(credentials,{transport,authForm=webAuthForm,save}) {
    this.origin=agentOrigin(credentials.origin).origin; this.credentials=credentials;
    this.transport=transport;this.authForm=authForm;this.save=save;this.disposed=false;
  }
  async refresh() {
    const oauth=this.credentials.oauth, previous=oauth.method;
    if (!oauth.refreshToken || !previous.refreshUrl) throw Error(uiText('团队登录过期，请断开后重新登录'));
    // Reauthorizes the native transport after a restart. A changed discovery
    // document must never receive a previously granted refresh token.
    const current=this.credentials.cloud ? {id:'happy-accounts',clientId:'happy',refreshUrl:'https://api.happy-clusters.com/token',resource:this.origin+'/'} : await discoverTeam(this.credentials,this.transport,previous.id);
    if(this.credentials.cloud && !/^https:\/\/[a-z0-9-]+\.happy-clusters\.com$/.test(this.origin)) throw Error(uiText('云服务器源地址无效'));
    for (const key of ['id','clientId','authorizationUrl','refreshUrl','resource']) {
      if(current[key]!==previous[key]) throw Error(uiText('团队登录配置已改变，请重新登录'));
    }
    if(this.disposed) throw Error(uiText('已退出团队账号'));
    const fields={grant_type:'refresh_token',client_id:previous.clientId,refresh_token:oauth.refreshToken,
      ...(previous.resource?{resource:previous.resource}:{})};
    const data=await this.authForm(this.credentials.cloud ? 'https://api.happy-clusters.com' : this.origin,previous.refreshUrl,fields);
    const next=grant(data,this.origin,previous,oauth.refreshToken);
    if(this.disposed) throw Error(uiText('已退出团队账号'));
    this.credentials={...this.credentials,oauth:next};await this.save?.(this.credentials);
    return next.accessToken;
  }
  renew() {
    this.refreshing??=this.refresh().finally(()=>{this.refreshing=null;});
    return this.refreshing;
  }
  async request(path,{method='GET',body,headers,responseType}={}) {
    const url=new URL(path,this.origin);
    if(!path.startsWith('/v0/') || url.origin!==this.origin || !url.pathname.startsWith('/v0/')) throw Error(uiText('团队 API 路径无效'));
    if(this.disposed) throw Error(uiText('已退出团队账号'));
    const get=async accessToken=>{
      if(this.disposed)throw Error(uiText('已退出团队账号'));
      const result=await this.transport({origin:this.origin,path,method,body,headers,responseType,bearer:accessToken});
      if(this.disposed)throw Error(uiText('已退出团队账号'));
      return result;
    };
    const oauth=this.credentials.oauth;
    const token=oauth.expiresAt && oauth.expiresAt<=Date.now()+30000 ? await this.renew() : oauth.accessToken;
    try { return await get(token); }
    catch(e) {
      if(this.disposed || e.status!==401 || !e.code || path==='/v0/authentication') throw e;
      let auth;
      try { auth=await this.transport({origin:this.origin,path:'/v0/authentication',method:'GET',bearer:token}); }
      catch(check) { if(check.status!==401 || !check.code) throw check; }
      if(this.disposed) throw Error(uiText('已退出团队账号'));
      if(auth?.authenticated && !auth.userId) throw Error(uiText('请重新登录并补全团队资料'));
      if(auth?.authenticated) return get(token);
      const fresh=token===this.credentials.oauth.accessToken ? await this.renew() : this.credentials.oauth.accessToken;
      if(this.disposed) throw Error(uiText('已退出团队账号'));
      return get(fresh);
    }
  }
  async verify() {
    const auth=await this.request('/v0/authentication');
    if(!auth.authenticated) throw Error(uiText('团队服务器未接受此登录'));
    try {
      const health=await this.request('/v0/health');
      if(health.instanceId!==this.credentials.instanceId) throw Error(uiText('团队二维码对应的服务器与登录结果不一致'));
    } catch(e) {
      if(auth.userId || e.status!==403 || e.code!=='profile_required') throw e;
    }
    return auth;
  }
}
