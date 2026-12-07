import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { TeamClient,beginOAuth,callbackCode,discoverTeam,serverInvite,teamExchange,validateMethod } from '../client/src/team-auth.js';
const origin='https://fixture.happy.example',instanceId='a'.repeat(24);
const method={id:'oauth',type:'oauth',name:'OAuth',clientId:'public-client',authorizationUrl:'https://login.example/start',tokenUrl:'https://login.example/token',refreshUrl:'https://login.example/refresh',resource:origin};
const token=aud=>'header.'+Buffer.from(JSON.stringify({aud})).toString('base64url')+'.signature';
test('team invitation, PKCE, state and audience checks bind sign-in to the scanned installation',async()=>{
  const qr='happy://'+instanceId+'/server?url='+encodeURIComponent(origin+'/');
  assert.deepEqual(serverInvite(qr),{origin,instanceId});
  const p=beginOAuth(validateMethod(method));
  assert.equal(new URL(p.url).searchParams.get('code_challenge'),createHash('sha256').update(p.verifier).digest('base64url'));
  assert.throws(()=>callbackCode(p,'happy://oauth/callback?state=wrong&code=x'));
  assert.throws(()=>validateMethod({...method,tokenUrl:'https://evil.invalid/token'}));
  const callback='happy://oauth/callback?state='+p.state+'&code=example';
  await assert.rejects(teamExchange({origin,instanceId},p,callback,async()=>({token_type:'Bearer',access_token:token('https://other.example')})),/另一台/);
  const credentials=await teamExchange({origin,instanceId},p,callback,async(o,u,form)=>{
    assert.deepEqual([o,u,form.code_verifier,form.code],[origin,method.tokenUrl,p.verifier,'example']);
    return {token_type:'bearer',access_token:token([origin+'/']),refresh_token:'refresh',expires_in:900};
  });
  const client=new TeamClient(credentials,{transport:async({path})=>path==='/v0/authentication'?{authenticated:true,userId:'u'}:{instanceId:'wrong'}});
  await assert.rejects(client.verify(),/不一致/);
  for(const code of [401,403,404]) await assert.rejects(discoverTeam({origin},async()=>{throw Object.assign(Error('登录发现失败'),{status:code});}),e=>e.status===code);
});
test('team refresh is single-flight, rotates saved credential and refuses a changed endpoint',async()=>{
  const credentials={origin,instanceId,oauth:{method:validateMethod(method),accessToken:token(origin),refreshToken:'old',expiresAt:1}};
  let refreshes=0,saved;
  const client=new TeamClient(credentials,{transport:async({path})=>path==='/v0/authentication'?{methods:[method]}:{team:'ok'},
    save:value=>{saved=value;},authForm:async(o,u,form)=>{
      assert.equal(form.refresh_token,'old');refreshes++;
      return {token_type:'Bearer',access_token:token(origin),refresh_token:'rotated',expires_in:800};
    }});
  await Promise.all([client.request('/v0/teams'),client.request('/v0/teams')]);
  assert.equal(refreshes,1);assert.equal(saved.oauth.refreshToken,'rotated');
  const changed=new TeamClient(credentials,{transport:async()=>({methods:[{...method,refreshUrl:'https://login.example/different'}]}),authForm:()=>assert.fail()});
  await assert.rejects(changed.request('/v0/teams'),/配置已改变/);
});

import { CloudAccount,cloudInvite,cloudServerOrigin,accountsOrigin,clusterOrigin } from '../client/src/cloud-account.js';
test('Cloud account uses separate ID, session and server tokens and retains rotating refresh tokens',async()=>{
  const records=[];let stored,form;
  const serverOrigin='https://demo.happy-clusters.com';
  const creds={access_token:token(clusterOrigin),refresh_token:'refresh',expires_in:3600};
  const api=new CloudAccount({save:x=>{stored=x;},clear:()=>{stored=null;},transport:async r=>{
    records.push(r);
    if(r.path==='/v1/session')return creds;
    if(r.path==='/v1/servers/demo-id/token')return {access_token:token(serverOrigin),expires_in:900,refresh_token:'srv'};
    if(r.path==='/v2/auth/email/verify')return {id_token:token('happy')};
    return {};
  },authForm:async(o,u,f)=>{form={o,u,f};return {...creds,refresh_token:'rotated'};}});
  await api.verifyCode('demo@example.org','123456');
  assert.equal(records[0].origin,accountsOrigin);
  assert.equal(records[1].origin,clusterOrigin);
  assert.equal(records[1].body.id_token,token('happy'));
  stored.expiresAt=1;
  await api.request('/v1/me');
  assert.equal(form.f.refresh_token,'refresh');
  const c=await api.connection({id:'demo-id',url:serverOrigin,name:'test'});
  assert.equal(c.oauth.refreshToken,'srv');
  assert.throws(()=>cloudServerOrigin('https://demo.happy-clusters.com.evil.test'));
  const t='a'.repeat(43);
  assert.equal(cloudInvite('happy://cloud/join#'+t),t);
  assert.throws(()=>cloudInvite('https://untrusted.invalid/join#'+t));
  await api.logout();
  assert.equal(stored,null);assert.equal(form.f.token,'rotated');
});
