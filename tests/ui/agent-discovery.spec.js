import {test,expect} from '@playwright/test';
import {b64url, random} from '../../client/src/crypto.js';

test('搜索、工具差异、动态已读和服务商设备授权',async({page})=>{
  const origin='https://discovery.example.org';
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},
    {origin,name:'Discovery',deviceToken:b64url(random(32)),deviceId:'qa'});
  let read=false,resolved=false,started=false;
  const agent={id:'a1',title:'修复开发问题'};
  const headers={'Access-Control-Allow-Origin':'*'};
  await page.route(origin+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const ok=data=>route.fulfill({json:data,headers});
    if(path==='/v0/bootstrap/desktop')return ok({tasks:[],bots:[],workspaces:[],projects:[],config:{providers:{}}});
    if(path==='/v0/config')return ok({config:{providers:{codex:{name:'Codex CLI'}}}});
    if(path==='/v0/usage')return ok({providers:[{providerId:'codex',signIn:'signed_out'}]});
    if(path==='/v0/search'){expect(req.postDataJSON().q).toBe('patch');return ok({results:[{type:'message',agentId:agent.id,messageId:'m0',snippet:'patch result'}]});}
    if(path.endsWith('/bootstrap'))return ok({agent,pending:[]});
    if(path.endsWith('/messages'))return ok({runs:[{id:'run',messages:[{id:'m0',role:'agent',createdAt:1,failure:resolved?{resolution:{}}:{kind:'internal',detail:'失败示例'},content:[{type:'tool_call',id:'call1',name:'apply_patch',presentation:{type:'file_diff',files:[{path:'demo.js',added:1,deleted:0,hunks:[{oldStart:1,newStart:1,lines:[{kind:'add',text:'new line'}]}]}]}}]}]}]});
    if(path.endsWith('/question'))return ok({question:null});
    if(path.endsWith('/retry')){resolved=true;return ok({message:{id:'m0'}});}
    if(path==='/v0/feed')return ok({items:[{id:'e',subject:{type:'task',id:'t1'},cursor:'2',seenAt:read?2:null}],unread:read?0:1});
    if(path==='/v0/feed/seen'){expect(req.postDataJSON().subjects).toEqual([{type:'task',id:'t1',through:'2'}]);read=true;return ok({});}
    if(path.endsWith('/sign-in')) {
      if(req.method()==='POST'){expect(req.postDataJSON().method).toBe('device');started=true;return ok({});}
      return ok({providerSignIn:{providerId:'codex',cliId:'codex',installed:true,credential:{source:'internal',methods:['device']},
        operation:started?{status:'waiting',authorization:{url:'https://example.org/grant',userCode:'QA-01'}}:null}});
    }
    return route.fulfill({status:404,json:{},headers});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:'全局搜索',exact:true}).click();
  await hub.getByLabel('搜索会话、消息、文件或文稿').fill('patch');
  await hub.getByRole('button',{name:'搜索服务器'}).click();
  await hub.getByRole('button',{name:'patch result'}).click();
  await hub.getByText(/文件变更 · apply_patch/).click();
  await expect(hub.locator('.diff-add')).toContainText('new line');
  await hub.getByRole('button',{name:'重新运行失败的回合'}).click();
  await expect(hub.getByRole('button',{name:'重新运行失败的回合'})).toHaveCount(0);
  await hub.getByRole('button',{name:'返回上一级'}).click();
  await hub.getByRole('button',{name:'活动动态',exact:true}).click();
  await hub.getByRole('button',{name:'标记已读',exact:true}).click();
  await expect(hub.getByText('未读 0',{exact:true})).toBeVisible();
  await hub.getByRole('button',{name:'返回上一级'}).click();
  await hub.getByRole('button',{name:'服务器设置',exact:true}).click();
  await hub.getByText('模型服务商账户',{exact:true}).click();
  await hub.getByText('Codex CLI',{exact:true}).click();
  await hub.getByRole('button',{name:'查看账户与授权状态'}).click();
  await hub.getByRole('button',{name:'开始服务商登录'}).click();
  await expect(hub.getByText('QA-01',{exact:true})).toBeVisible();
});

test('稳定版动态使用条目游标和全局已读，服务商登录状态回退到帐号用量接口',async({page})=>{
  const origin='https://discovery-legacy.example.org';
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},
    {origin,name:'Discovery',deviceToken:b64url(random(32)),deviceId:'legacy'});
  let marked=false,second=false;
  const headers={'Access-Control-Allow-Origin':'*'};
  await page.route(origin+'/**',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=data=>route.fulfill({json:data,headers});
    if(path==='/v0/bootstrap/desktop')return ok({tasks:[],bots:[],workspaces:[],projects:[],config:{providers:{}}});
    if(path==='/v0/config')return ok({config:{providers:{codex:{name:'Codex CLI'}}}});
    if(path==='/v0/usage')return ok({providers:[{providerId:'codex',signIn:'signed_in'}]});
    if(path==='/v0/feed'){
      if(url.searchParams.has('before')){expect(url.searchParams.get('before')).toBe('item-cursor');second=true;return ok({items:[],hasMore:false});}
      return ok({items:[{id:'first',subject:{type:'task',id:'q'},cursor:'item-cursor'}],cursor:'event-cursor',hasMore:true,unread:marked?0:1});
    }
    if(path==='/v0/feed/read-all'){const body=req.postDataJSON();expect(body.view).toBeUndefined();expect(body.through).toBe('item-cursor');marked=true;return ok({unread:0});}
    return route.fulfill({status:404,json:{code:'not_found'},headers});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:'活动动态',exact:true}).click();
  await expect(hub.getByText('未读 1',{exact:true})).toBeVisible();
  await expect(hub.getByLabel('动态范围')).toBeHidden();
  await hub.getByRole('button',{name:'更早的动态'}).click();
  await expect.poll(()=>second).toBe(true);
  page.once('dialog',d=>d.accept());
  await hub.getByRole('button',{name:'全部标记已读'}).click();
  await expect(hub.getByText('未读 0',{exact:true})).toBeVisible();
  await hub.getByRole('button',{name:'返回上一级'}).click();
  await hub.getByRole('button',{name:'服务器设置',exact:true}).click();
  await hub.getByText('模型服务商账户',{exact:true}).click();
  await hub.getByText('Codex CLI',{exact:true}).click();
  await hub.getByRole('button',{name:'查看账户与授权状态'}).click();
  await expect(hub.getByText('已登录',{exact:true})).toBeVisible();
  await expect(hub.getByRole('button',{name:'开始服务商登录'})).toHaveCount(0);
});

test('跨页动态保留作品最新项，已归档的会话隐藏，团队消息按作者对齐',async({page})=>{
  const origin='https://current-agent.example.org';
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},
    {origin,name:'工程服务器',deviceToken:b64url(random(32)),deviceId:'qa'});
  const agent={id:'a1',title:'团队开发',subtasks:[{id:'child',title:'已归档子任务',archivingAt:0}]};
  const archived={id:'t2',name:'归档中的任务',status:'archiving',agent:{id:'hidden',title:'已归档对话'}};
  const config={providers:{codex:{models:[{id:'test'}]}},models:{}};
  const msg=(n,text,id)=>({id:String(n),createdAt:n,role:'user',metadata:id?{userId:id}:{},content:[{type:'text',text}]});
  const entry=(n,title,type,id)=>({id:'e'+n,title,subject:{type,id},cursor:String(n),seenAt:5});
  let profileReads=0, older=false;
  await page.route(origin+'/**',route=>{
    const url=new URL(route.request().url()), path=url.pathname;
    const ok=data=>route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
    if(path==='/v0/bootstrap/desktop')return ok({
      profile:{userId:'self'},teammates:[{id:'known',name:'小林',photo:{thumbhash:'test',url:'https://ignored.example/pic'}}],tasks:[{id:'t1',name:'工作',agent},archived],
      projects:[{id:'p1',name:'项目',agents:[archived.agent]}],config});
    if(path==='/v0/search')return ok({results:[{type:'message',agentId:'hidden',snippet:'隐藏搜索结果'}]});
    if(path==='/v0/agents/a1/bootstrap')return ok({agent,pending:[]});
    if(path==='/v0/agents/a1/messages')return ok({runs:[{id:'r',messages:[msg(1,'自己写的','self'),msg(2,'另一侧的消息','known'),
      msg(3,'延迟名字的消息','other'),msg(4,'未提供身份消息'),msg(5,'未公开名字的消息','missing'),
      {id:'model',role:'assistant',createdAt:6,content:[{type:'text',text:'模型回复'},{type:'tool_call',text:'工具结果'}]},
      {id:'service',role:'service',createdAt:7,content:[{type:'text',text:'状态'}]}]}]});
    if(path==='/v0/users/known/photo')return route.fulfill({
      contentType:'image/png',headers:{'access-control-allow-origin':'*'},
      body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP3YAAAAASUVORK5CYII=','base64')});
    if(path==='/v0/users'){
      expect(url.searchParams.get('ids').split(',').sort()).toEqual(['missing','other']);
      profileReads++;return ok({users:[{id:'other',name:'小张'}]});
    }
    if(path==='/v0/agents/a1/question')return ok({question:null});
    if(path==='/v0/feed'){
      if(url.searchParams.has('before')){
        expect(url.searchParams.get('before')).toBe('3');older=true;
        return ok({items:[entry(2,'很久以前的文稿动态','artifact','doc'),entry(1,'同任务的另一条动态','task','t1')],hasMore:false});
      }
      return ok({items:[entry(6,'最新文稿动态','artifact','doc'),entry(5,'同一页的旧文稿动态','artifact','doc'),
        entry(4,'其他文稿','artifact','doc2'),entry(3,'任务动态','task','t1')],hasMore:true,unreadByView:{main:0}});
    }
    return ok({});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub'), open=(name)=>hub.getByRole('button',{name,exact:true}).click();
  await expect(hub.getByRole('button',{name:'团队开发',exact:true})).toBeVisible();
  await expect(hub.getByText('已归档对话',{exact:true})).toHaveCount(0);
  await expect(hub.getByText('已归档子任务',{exact:true})).toHaveCount(0);
  await open('全局搜索');
  await hub.getByLabel('搜索会话、消息、文件或文稿').fill('hidden');
  await open('搜索服务器');
  await expect(hub.getByText('没有匹配结果')).toBeVisible();
  await page.evaluate(()=>{window.HarmonyRandom.shareText=text=>{window.sharedText=text;};});
  await open('团队开发');
  const messages=hub.locator('.agent-messages');
  await expect(messages.locator('.message.user')).toHaveCount(2);
  const assistant=messages.locator('.message').filter({hasText:'模型回复'});
  await expect(assistant.locator('.generated-label')).toBeVisible();
  await expect(messages.locator('.generated-label')).toHaveCount(1);
  await assistant.locator('.message-actions summary').click();
  await assistant.getByRole('button',{name:'分享消息'}).click();
  expect(await page.evaluate(()=>window.sharedText)).toBe('AI 生成\n模型回复\n工具结果');
  await assistant.locator('.message-actions summary').click();
  const teammate=messages.locator('.message.teammate').filter({hasText:'另一侧的消息'});
  await expect(teammate.locator('small').first()).toHaveText('小林');
  await expect(teammate.locator('.agent-person-face img')).toHaveAttribute('src',/^data:image\/png;base64,/);
  await expect(messages.locator('.message.teammate').filter({hasText:'延迟名字的消息'}).locator('.agent-person-face')).toHaveText('小');
  await expect(messages.locator('.message.teammate').filter({hasText:'延迟名字的消息'}).locator('small').first()).toHaveText('小张');
  await expect(messages.locator('.message.teammate').filter({hasText:'未公开名字的消息'}).locator('small').first()).toHaveText('团队成员');
  const otherBox=await teammate.boundingBox(), ownBox=await messages.locator('.message.user').first().boundingBox();
  expect(otherBox.x).toBeLessThan(ownBox.x);
  expect(profileReads).toBe(1);
  await open('返回上一级');
  await open('活动动态');
  await expect(hub.getByText('最新文稿动态',{exact:true})).toBeVisible();
  await expect(hub.getByText('同一页的旧文稿动态')).toHaveCount(0);
  await open('更早的动态');
  await expect(hub.getByText('同任务的另一条动态')).toBeVisible();
  expect(older).toBe(true);
  await expect(hub.getByText('很久以前的文稿动态')).toHaveCount(0);
  await expect(hub.getByText('其他文稿',{exact:true})).toBeVisible();
  await hub.getByLabel('动态范围').selectOption('team');
  await expect(hub.getByText('最新文稿动态',{exact:true})).toBeVisible();
});
