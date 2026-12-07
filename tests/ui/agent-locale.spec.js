import { test, expect } from '@playwright/test';
import catalog from '../../client/src/locales.json' with { type:'json' };
import { b64url } from '../../client/src/crypto.js';

const languages=['en','zh-Hant','ca','es','it','ja','pl','pt','ru'];
const origin='https://locale-agent.example';
for (const language of languages) {
  test(language+' team, agent, cloud and voice controls preserve server text on a narrow phone',async({page})=>{
    const l=(key)=>catalog[key][languages.indexOf(language)];
    await page.setViewportSize({width:320,height:740});
    await page.addInitScript(({language,credentials})=>{
      localStorage.setItem('hh.interface.language',language);
      window.HarmonyRandom={loadAgent:()=>JSON.stringify(credentials)};
    },{language,credentials:{origin,name:'设置',memberId:'me',cloud:true,historyKey:b64url(new Uint8Array(32).fill(20)),oauth:{accessToken:'local-fixture'}}});
    const agent={id:'a',title:'删除消息'}, dm={id:'dm',kind:'dm',dmUserIds:['me','user2']};
    const config={providers:{test:{name:'真实模型',models:[{id:'example',name:'真实模型'}]}},defaults:{modelId:'example'}};
    await page.route(origin+'/**',route=>{
      const path=new URL(route.request().url()).pathname, send=json=>route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
      if(path==='/v0/bootstrap/desktop')return send({profile:{userId:'me'},teammates:[{id:'user2',name:'关闭'}],config,tasks:[{id:'task',name:'保留的名称',agent}]});
      if(path==='/v0/messaging/channels')return send({channels:[{channel:dm,read:{unread:4}}]});
      if(path==='/v0/messaging/channels/browse')return route.fulfill({status:403,json:{error:'forbidden'},headers:{'access-control-allow-origin':'*'}});
      if(path==='/v0/agents/a/bootstrap')return send({agent});
      if(path==='/v0/agents/a/messages')return send({runs:[{id:'r',messages:[
        {id:'m',role:'user',createdAt:1,content:[{type:'text',text:'删除消息'}]},
        {id:'reply',role:'agent',createdAt:2,content:[{type:'text',text:'原始回复'}]}
      ]}]});
      if(path.includes('/v0/messaging/') && path.endsWith('/messages'))return send({messages:[]});
      if(path.includes('/v0/messaging/') && path.endsWith('/members'))return send({members:[]});
      if(path==='/v0/messaging/channels/dm')return send({channel:dm});
      return send({});
    });
    const fits=async()=>{
      const problems=await page.evaluate(()=>[...document.querySelectorAll('[data-screen]:not([hidden]) button')]
        .filter(el=>el.getClientRects().length && !el.closest('details:not([open])'))
        .filter(el=>{ const box=el.getBoundingClientRect();return box.left < -1 || box.right > innerWidth+1; })
        .map(el=>el.textContent));
      expect(problems).toEqual([]);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    };
    await page.goto('/#agent');const hub=page.locator('#agent-hub');
    await expect(hub.getByRole('button',{name:'删除消息',exact:true})).toBeVisible();
    await hub.getByRole('button',{name:l('频道与私聊'),exact:true}).click();
    const channel=hub.locator('.team-messaging');
    await expect(channel.getByRole('heading',{name:l('团队消息'),exact:true})).toBeVisible();
    await expect(channel.getByRole('button',{name:'关闭 · '+l('{count} 条未读').replace('{count}','4'),exact:true})).toBeVisible();
    await channel.getByRole('button',{name:l('浏览频道'),exact:true}).click();
    await expect(channel.getByText(l('服务器拒绝此操作，请核对成员权限。'),{exact:true})).toBeVisible();
    await page.evaluate(()=>window.happyGoBack());
    await channel.getByRole('button',{name:l('创建频道'),exact:true}).click();
    await expect(channel.getByLabel(l('频道名称'),{exact:true})).toBeVisible();await fits();
    await page.evaluate(()=>window.happyGoBack());await page.evaluate(()=>window.happyGoBack());
    await hub.getByRole('button',{name:'删除消息',exact:true}).click();
    await expect(hub.locator('.agent-messages .message.user')).toContainText('删除消息');
    await expect(hub.locator('.agent-messages .generated-label')).toHaveText(l('AI 生成'));
    await expect(hub.locator('.agent-messages .message.agent')).toContainText('原始回复');
    await expect(hub.getByPlaceholder(l('发送消息…'))).toBeVisible();
    await hub.getByRole('button',{name:l('模型与权限'),exact:true}).click();
    await expect(hub.getByLabel(l('权限模式'))).toBeVisible();await fits();
    await page.evaluate(()=>window.happyGoBack());await page.evaluate(()=>window.happyGoBack());
    await hub.getByRole('button',{name:l('语音通话'),exact:true}).click();
    await expect(hub.locator('[data-call=start]')).toHaveText(l('拨打语音电话'));
    await expect(hub.locator('[data-call=usage]')).toContainText('30');await fits();
    await page.goto('/#cloud');
    await expect(page.getByRole('heading',{name:l('登录 Happy Cloud')})).toBeVisible();
    await page.getByRole('button',{name:l('使用邮箱继续')}).click();
    await expect(page.getByLabel(l('邮箱'),{exact:true})).toBeVisible();await fits();
  });
}

test('English team invitations, cloud credentials and custom endpoints submit original server values',async({page})=>{
  const l=source=>catalog[source][0];
  const writes=[];
  await page.addInitScript(origin=>{
    localStorage.setItem('hh.interface.language','en');
    window.HarmonyRandom={loadAgent:()=>JSON.stringify({origin,oauth:{accessToken:'fixture'}})};
  },origin);
  await page.route(origin+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname,method=req.method();
    let json={};
    if(method!=='GET')writes.push({method,path,body:req.postDataJSON()});
    if(path==='/v0/bootstrap/desktop')json={config:{}};
    if(path==='/v0/permissions')json={granted:['members.manage','teams.manage','providers.own','providers.manage']};
    if(path==='/v0/members')json={members:[{accountId:'p',name:'关闭'}]};
    if(path==='/v0/teams')json={teams:[{id:'t',name:'设置',kind:'custom'}]};
    if(path==='/v0/invites')json=method==='POST'?{invite:{deliveryStatus:'failed'}}:{invites:[]};
    if(path==='/v0/cloud/providers')json={providers:[{id:'acme',name:'删除消息',source:'operator',models:['保留原模型标识']}],capabilities:{apiKeys:true,codexSignIn:true}};
    if(path==='/v0/providers/custom' && method==='GET')return route.fulfill({status:404,json:{error:'not_found'}});
    return route.fulfill({json});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub'),button=(key)=>hub.getByRole('button',{name:l(key),exact:true}),label=(key)=>hub.getByLabel(l(key),{exact:true});
  await button('服务器设置').click();
  await hub.getByText(l('团队成员与邀请'),{exact:true}).click();
  await expect(hub.getByRole('paragraph').filter({hasText:/^关闭$/})).toBeVisible();
  await button('创建团队').click();
  await expect(hub.getByText(l('请输入团队名称'),{exact:true})).toBeVisible();
  await button('邀请管理').click();
  await label('收件人邮箱（留空生成邀请链接）').fill('member@example.test');
  await hub.getByLabel(l('加入 {name}').replace('{name}','设置'),{exact:true}).check();
  const confirm=(source,values={})=>page.once('dialog',async dialog=>{
    const expected=l(source).replace(/\{(\w+)\}/g,(_,token)=>values[token]);
    expect(dialog.message()).toBe(expected);await dialog.accept();
  });
  confirm('向 {email} 发送团队邀请？',{email:'member@example.test'});
  await button('创建邀请').click();
  await expect(hub.getByText(l('邀请已创建，邮件投递失败'),{exact:true})).toBeVisible();
  expect(writes.at(-1).body).toMatchObject({email:'member@example.test',teams:['t']});

  await hub.getByText(l('云模型连接'),{exact:true}).click();
  await hub.getByText('删除消息 · '+l('平台提供'),{exact:true}).click();
  await expect(hub.getByText(l('模型：{models}').replace('{models}','保留原模型标识'),{exact:true})).toBeVisible();
  await hub.getByText(l('添加云服务凭据'),{exact:true}).click();
  await button('提交到所选云连接').click();
  await expect(hub.getByText(l('请输入凭据信息'),{exact:true})).toBeVisible();
  await label('服务商密钥').fill('fixture-only');
  confirm('将凭据提交给当前服务器的个人模型连接？');
  await button('提交到所选云连接').click();
  await expect.poll(()=>writes.at(-1).path).toBe('/v0/cloud/providers/private/credentials');
  expect(writes.at(-1).body).toMatchObject({vendor:'openai',kind:'api_key'});
  await hub.getByText(l('定义团队自选模型端点'),{exact:true}).click();
  await label('端点名称').fill('设置');
  await label('端点 ID').fill('custom');
  await label('HTTPS API 地址').fill('bad');
  await button('创建团队模型端点').click();
  await expect(hub.getByText(l('模型服务地址必须是 HTTPS 地址'),{exact:true})).toBeVisible();
  await label('HTTPS API 地址').fill('https://example.test/models');
  await label('模型 ID（用空格或逗号分隔）').fill('model-a model-b');
  await label('端点 API 密钥').fill('fixture-only');
  confirm('将新模型端点和凭据保存到当前团队？');
  await button('创建团队模型端点').click();
  await expect.poll(()=>writes.at(-1).path).toBe('/v0/providers/custom');
  expect(writes.at(-1).body).toMatchObject({name:'设置',models:[{id:'model-a'},{id:'model-b'}]});
  await hub.getByText(l('ChatGPT 订阅登录'),{exact:true}).click();
  await expect(button('开始云订阅授权')).toBeVisible();
});
