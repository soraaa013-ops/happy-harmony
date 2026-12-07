import {test,expect} from '@playwright/test';

test('团队 Bot 编辑和云模型连接按 editable、能力和角色启用',async({page})=>{
  const origin='https://settings-team.example',writes=[];
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},{origin,name:'Test',oauth:{accessToken:'test-team'}});
  let bot={id:'bot',name:'Agent Bot',editable:true,version:'v1',instructions:'Earlier',agent:{id:'a',title:'Chat'}};
  let granted=['providers.own'],picture;
  await page.route(origin+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    expect(req.headers().authorization).toBe('Bearer test-team');
    if(req.method()!=='GET' && !path.endsWith('/avatar'))writes.push({path,body:req.postDataJSON(),headers:req.headers()});
    let data={};
    if(path==='/v0/bootstrap/desktop')data={config:{},bots:[bot,{id:'read',name:'Read only',editable:false,agent:{id:'b',title:'Read'}}]};
    if(path==='/v0/bots/bot'){
      if(req.method()==='PATCH')bot={...bot,...req.postDataJSON(),version:'v2'};
      data={bot};
    }
    if(path.endsWith('/avatar')){
      if(req.method()==='GET')return route.fulfill({body:picture,contentType:'image/jpeg'});
      if(req.method()==='PUT'){picture=req.postDataBuffer();expect(picture[0]).toBe(255);expect(picture[1]).toBe(216);expect(req.headers()['if-match']).toBe('v2');bot={...bot,avatar:{digest:'sample'},version:'v3'};}
      else{expect(req.headers()['if-match']).toBe('v3');bot={...bot,avatar:null,version:'v4'};}
      data={bot};
    }
    if(path==='/v0/cloud/providers')data={providers:[{name:'Operator',source:'operator',models:['one']}],capabilities:{apiKeys:true,codexSignIn:true}};
    if(path==='/v0/permissions')data={granted};
    if(path==='/v0/provider-clis')data={providerClis:[{id:'codex'}]};
    if(path==='/v0/provider-clis/codex/sign-in')data={providerCli:{operation:{id:'x',status:'waiting',authorization:{url:'https://test-provider.example/sso',userCode:'DEMO'}}}};
    return route.fulfill({json:data});
  });
  await page.goto('/#agent');const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:'服务器设置',exact:true}).click();
  const bots=hub.getByText('Bot 设置',{exact:true});await expect(bots).toHaveCount(1);await bots.click();
  await hub.getByLabel('Bot 指令',{exact:true}).fill('Updated');
  await hub.getByRole('button',{name:'保存 Bot 设置'}).click();await expect(hub.getByText('Bot 设置已保存')).toBeVisible();
  expect(writes[0].body.instructions).toEqual('Updated');expect(writes[0].body.name).toBeUndefined();expect(writes[0].headers['if-match']).toBe('v1');
  await hub.getByLabel('新 Bot 头像').setInputFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAUAAAADCAIAAADUVFKvAAAAFElEQVR4nGNkYPjPgASYGFABOh8ALZMBBc+BYeMAAAAASUVORK5CYII=','base64')});
  await hub.getByRole('button',{name:'更新 Bot 头像'}).click();await expect(hub.getByAltText('Bot 头像')).toBeVisible();
  page.once('dialog',d=>d.accept());await hub.getByRole('button',{name:'移除 Bot 头像'}).click();
  await expect(hub.getByAltText('Bot 头像')).toBeHidden();
  const cloud=hub.getByText('云模型连接',{exact:true});await cloud.click();
  const scope=hub.getByLabel('保存云连接到');await expect(scope.locator('option')).toHaveCount(1);
  await hub.getByText('添加云服务凭据',{exact:true}).click();await hub.getByLabel('服务商密钥',{exact:true}).fill('fixture-only');
  page.once('dialog',d=>d.accept());await hub.getByRole('button',{name:'提交到所选云连接'}).click();
  await expect.poll(()=>writes.length).toBe(2);expect(writes[1].path).toBe('/v0/cloud/providers/private/credentials');
  expect(writes[1].body).toEqual({vendor:'openai',secret:'fixture-only',kind:'api_key'});
  await expect(hub).not.toContainText('fixture-only');
  await cloud.click();granted=['providers.own','providers.manage'];await cloud.click();
  await scope.selectOption('team');await hub.getByText('ChatGPT 订阅登录',{exact:true}).click();
  await hub.getByRole('button',{name:'开始云订阅授权'}).click();await expect(hub.getByText('DEMO',{exact:true})).toBeVisible();
  expect(writes[2].body.target).toEqual({providerId:'codex'});
});
