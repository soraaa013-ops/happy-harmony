import { t as uiText } from './locale.js';
import { beginOAuth, callbackCode, webAuthForm } from './team-auth.js';
import { unb64 } from './crypto.js';

export const accountsOrigin='https://auth.happy.engineering';
export const clusterOrigin='https://api.happy-clusters.com';
const clientId='happy';
const oauthMethod={id:'happy-accounts',name:uiText('Happy Cloud'),authorizationUrl:accountsOrigin+'/authorize',
  tokenUrl:accountsOrigin+'/token',clientId,scope:'openid'};
const refreshUrl=clusterOrigin+'/token';
export function cloudServerOrigin(url) {
  const u=new URL(url);
  if(u.protocol!=='https:' || u.port || u.username || u.password || u.pathname!=='/' || u.search || u.hash ||
    !/^[a-z0-9-]+\.happy-clusters\.com$/.test(u.hostname)) throw Error(uiText('云服务器地址不受支持'));
  return u.origin;
}
export function cloudInvite(raw) {
  const match=/^(?:happy:\/\/cloud|https:\/\/happybases\.com)\/join(?:\?[^#]*)?#([a-zA-Z0-9_-]{43})$/.exec(raw.trim());
  if (!match) throw Error(uiText('请输入完整的 Happy Cloud 邀请链接'));
  return match[1];
}
function audience(token,names) {
  if(typeof token!=='string'||token.length>16384||token.split('.').length!==3) throw Error(uiText('云服务令牌无效'));
  const data=JSON.parse(new TextDecoder().decode(unb64(token.split('.')[1])));
  const values=Array.isArray(data.aud)?data.aud:[data.aud];
  if(!values.some(a=>names.includes(a))) throw Error(uiText('云服务令牌分配给了其他应用或服务器'));
}
export function cloudRefreshCredential(data,origin,old) {
  audience(data.access_token,[origin,origin+'/']);
  return {accessToken:data.access_token,refreshToken:data.refresh_token || old || null,
    expiresAt:Date.now()+1000*(Number(data.expires_in)>0?Number(data.expires_in):300),
    method:{id:'happy-accounts',clientId,resource:origin+'/',refreshUrl}};
}
export async function revokeCloudCredential(oauth,authForm=webAuthForm) {
  if(oauth?.method?.refreshUrl!==refreshUrl || !oauth.refreshToken) return;
  await authForm(clusterOrigin,clusterOrigin+'/revoke',{
    token:oauth.refreshToken,token_type_hint:'refresh_token',client_id:clientId
  });
}
export class CloudAccount {
  constructor({transport,authForm=webAuthForm,save,clear},session=null) {
    this.transport=transport;this.authForm=authForm;this.save=save;this.clear=clear;this.session=session;this.epoch=0;
  }
  signIn(provider) {
    if(!['apple','github','google'].includes(provider)) throw Error(uiText('云登录方式无效'));
    const pending=beginOAuth(oauthMethod),url=new URL(pending.url);
    url.searchParams.set('provider',provider);pending.url=url.href;
    return pending;
  }
  async complete(pending,callback) {
    const epoch=this.epoch;
    const code=callbackCode(pending,callback);
    const r=await this.authForm(accountsOrigin,oauthMethod.tokenUrl,{grant_type:'authorization_code',client_id:clientId,
      code,code_verifier:pending.verifier,redirect_uri:'happy://oauth/callback'});
    return this.start(r,epoch);
  }
  async sendCode(email) {
    return this.transport({origin:accountsOrigin,path:'/v2/auth/email/start',method:'POST',body:{email}});
  }
  async verifyCode(email,code) {
    const epoch=this.epoch;
    const r=await this.transport({origin:accountsOrigin,path:'/v2/auth/email/verify',method:'POST',body:{email,code}});
    return this.start(r,epoch);
  }
  async start(r,epoch) {
    audience(r.id_token,[clientId]);
    const data=await this.transport({origin:clusterOrigin,path:'/v1/session',method:'POST',body:{id_token:r.id_token}});
    const session=cloudRefreshCredential(data,clusterOrigin);
    if(this.epoch!==epoch) throw Error(uiText('云账户登录已取消'));
    this.session=session; await this.save?.(session);
  }
  refresh() {
    this.refreshing??=(async()=>{
      const session=this.session,epoch=this.epoch;
      if(!session?.refreshToken) throw Error(uiText('云账户已过期，请重新登录'));
      const data=await this.authForm(clusterOrigin,refreshUrl,{grant_type:'refresh_token',client_id:clientId,
        resource:clusterOrigin+'/',refresh_token:session.refreshToken});
      if(epoch!==this.epoch) throw Error(uiText('云账户已退出'));
      this.session=cloudRefreshCredential(data,clusterOrigin,session.refreshToken); await this.save?.(this.session);
    })().finally(()=>{this.refreshing=null;});
    return this.refreshing;
  }
  async request(path,method='GET',body) {
    const epoch=this.epoch;
    if(!this.session) throw Error(uiText('请先登录 Happy Cloud'));
    if(this.session.expiresAt<Date.now()+30000) await this.refresh();
    const token=this.session?.accessToken;
    const send=async bearer=>{
      if(epoch!==this.epoch)throw Error(uiText('云账户已切换'));
      const data=await this.transport({origin:clusterOrigin,path,method,body,bearer});
      if(epoch!==this.epoch)throw Error(uiText('云账户已切换'));
      return data;
    };
    if(epoch!==this.epoch) throw Error(uiText('云账户已切换'));
    try{return await send(token);}
    catch(e){
      if(e.status!==401 || epoch!==this.epoch) throw e;
      if(token===this.session.accessToken) await this.refresh();
      if(epoch!==this.epoch) throw Error(uiText('云账户已切换'));
      return send(this.session.accessToken);
    }
  }
  previewInvite(token) {
    return this.transport({origin:clusterOrigin,path:'/v1/invites/preview',method:'POST',body:{token}});
  }
  async connection(server) {
    const origin=cloudServerOrigin(server.url);
    const grant=await this.request('/v1/servers/'+encodeURIComponent(server.id)+'/token','POST',{});
    return {origin,name:server.displayName||server.name,cloud:true,oauth:cloudRefreshCredential(grant,origin)};
  }
  async logout() {
    const old=this.session;
    if((await this.clear?.())===false) throw Error(uiText('未能清除设备中的云账户'));
    this.epoch++;this.session=null;
    await revokeCloudCredential(old,this.authForm);
  }
}
