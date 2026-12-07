import { test, expect } from '@playwright/test';

test('团队 QR 在系统浏览器 PKCE 回调后验证实例，保留权限并显示成员',async({page})=>{
  const host='https://test-team.example',id='t'.repeat(24);
  await page.addInitScript(({host,id})=>{
    const token='h.'+btoa(JSON.stringify({aud:host})).replace(/=/g,'')+'.s';
    const method={id:'fixture',type:'oauth',clientId:'test',name:'测试登录',authorizationUrl:'https://sso.example/start',tokenUrl:'https://sso.example/token',refreshUrl:'https://sso.example/refresh'};
    let callback,opened,stored;
    window.HarmonyRandom={
      loadAgent:()=>stored || '',saveAgent:value=>(stored=value,true),
      openExternal(url){
        opened=new URL(url);
        callback='happy://oauth/callback?state='+encodeURIComponent(opened.searchParams.get('state'))+'&code=ok';
        queueMicrotask(()=>window.dispatchEvent(new CustomEvent('harmony-oauth',{detail:{url:callback}})));return true;
      },
      takeOAuthCallback:()=>{const v=callback;callback='';return v;},
      agentRequest(requestId,serialized){
        const req=JSON.parse(serialized);let json={};
        if(req.oauthEndpoint) {
          if(req.method!=='POST' || req.oauthEndpoint!==method.tokenUrl || req.headers['Content-Type']!=='application/x-www-form-urlencoded')throw Error('Token transport');
          const form=new URLSearchParams(req.content);
          if(form.get('code')!=='ok' || !form.get('code_verifier') || opened.searchParams.get('redirect_uri')!=='happy://oauth/callback')throw Error('PKCE form');
          json={token_type:'Bearer',access_token:token,refresh_token:'fixture',expires_in:800};
        }else if(req.path==='/v0/authentication')json=req.bearer?{authenticated:true,userId:'tester'}:{methods:[method]};
        else if(req.path==='/v0/health')json={instanceId:id};
        else if(req.path==='/v0/bootstrap/desktop')json={bots:[],projects:[],config:{}};
        else if(req.path==='/v0/permissions')json={granted:['members.manage']};
        else if(req.path==='/v0/members')json={members:[{accountId:'test',name:'QA member'}]};
        else if(req.path==='/v0/teams')json={teams:[]};
        else if(req.path==='/v0/invites')json={invites:[]};
        const body=btoa(Array.from(new TextEncoder().encode(JSON.stringify(json)),b=>String.fromCharCode(b)).join(''));
        queueMicrotask(()=>window.dispatchEvent(new CustomEvent('harmony-agent-response',{detail:{id:requestId,result:{status:200,body}}})));
      }
    };
  },{host,id});
  await page.goto('/#connection');
  await page.locator('#manual-terminal summary').click();
  await page.locator('#first-terminal').fill('happy://'+id+'/server?url='+encodeURIComponent(host+'/'));
  await page.locator('#connect-terminal').click();
  await page.getByRole('button',{name:'启动浏览器登录'}).click();
  const team=page.locator('#agent-hub');
  await team.getByRole('button',{name:'服务器设置',exact:true}).click();
  await team.getByText('团队成员与邀请',{exact:true}).click();
  await expect(team).toContainText('QA member');
  await team.getByRole('button',{name:'邀请管理'}).click();
  await expect(team.getByRole('button',{name:'创建邀请'})).toBeVisible();
});
