import { test, expect } from '@playwright/test';
import { b64url, random } from '../../client/src/crypto.js';

test('已配对的 Agent 恢复后可创建任务、回答审批和用相同编号重试发送',async({page})=>{
  const origin='https://fixture-agent.example.org';
  await page.addInitScript(credentials=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(credentials),clearAgent:()=>true};},
    {origin,name:'Test Agent',deviceToken:b64url(random(32)),deviceId:'phone'});
  let created,questionAnswered=false,sendIds=[];
  const config={defaults:{providerId:'codex',modelId:'test',effort:'high'},providers:{codex:{models:[{id:'test',efforts:['high']}]}},models:{}};
  await page.route(origin+'/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const json=data=>route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
    if(path==='/v0/bootstrap/desktop') return json({projects:[],workspaces:[],bots:[],tasks:created?[created]:[],config});
    if(path==='/v0/tasks'){
      const body=req.postDataJSON();
      created={id:body.id,name:body.name,agent:{id:body.agentId,title:'Task chat'}};
      return json({task:created});
    }
    if(path.endsWith('/bootstrap')) return json({agent:created.agent,pending:[]});
    if(path.endsWith('/messages')) {
      const setup={providerId:'codex',modelId:'test',effort:'medium',permissionMode:'auto'};
      return json({runs:[{id:'r',messages:[{id:'configuration',role:'service',createdAt:0,content:[
        {type:'configuration',before:setup,after:{...setup,permissionMode:'full_access'}}
      ]}]}],hasMore:false});
    }
    if(path.endsWith('/question')) return json({question:questionAnswered ? null :
      {id:'q',status:'pending',permissionRequest:{serverTitle:'Fixture tool'},questions:[{id:'allow',question:'批准？',options:[{label:'允许'},{label:'拒绝'}]}]}});
    if(path.endsWith('/answer')) {expect(req.postDataJSON().answers).toEqual({allow:['拒绝']});questionAnswered=true;return json({});}
    if(path.endsWith('/send')){
      const body=req.postDataJSON(); sendIds.push(body.id);
      expect(body.mode.modelId).toBe('test');
      if(sendIds.length===1) return route.abort('failed');
      return json({message:{id:body.id,role:'user',content:[{type:'text',text:body.text}],createdAt:1}});
    }
    return route.fulfill({status:404,json:{}});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:'创建任务或会话',exact:true}).click();
  await hub.getByLabel('名称',{exact:true}).fill('QA');
  await hub.getByRole('button',{name:'创建并打开'}).click();
  await expect(hub.getByText('权限 自动 → 完全访问',{exact:true})).toBeVisible();
  await hub.getByLabel('拒绝',{exact:true}).check();
  await hub.getByRole('button',{name:'提交答复'}).click();
  await expect(hub.getByText('权限请求 · Fixture tool')).toHaveCount(0);
  await hub.getByLabel('消息',{exact:true}).fill('test');
  await hub.getByRole('button',{name:'发送给 Agent'}).click();
  await expect(hub.getByRole('button',{name:'重试同一条消息'})).toBeFocused();
  await page.reload();
  await hub.getByRole('button',{name:'Task chat',exact:true}).click();
  await expect(hub.getByLabel('消息',{exact:true})).toHaveValue('test');
  await hub.getByRole('button',{name:'重试同一条消息'}).click();
  await expect(hub.getByLabel('消息',{exact:true})).toHaveValue('');
  expect(sendIds).toHaveLength(2);expect(sendIds[1]).toBe(sendIds[0]);
});

test('多服务器在重启和切换后只使用所选连接，从本机移除时保留另一台',async({page})=>{
  const entries=['Alpha','Beta'].map((name,i)=>({id:name,credentials:{origin:'https://'+name.toLowerCase()+'.example.org',name,deviceId:String(i),deviceToken:b64url(random(32))}}));
  await page.addInitScript(({entries})=>{
    const key='test-directory';
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({version:1,active:'Alpha',entries}));
    window.HarmonyRandom={loadAgent:()=>localStorage.getItem(key),saveAgent:value=>(localStorage.setItem(key,value),true),clearAgent:()=>(localStorage.removeItem(key),true)};
  },{entries});
  for(const {credentials:c} of entries)await page.route(c.origin+'/**',route=>{
    expect(route.request().headers().authorization).toBe('Bearer '+c.deviceToken);
    return route.fulfill({json:{config:{},projects:[],bots:[],workspaces:[],tasks:[]}});
  });
  const hub=page.locator('#agent-hub');
  const list=()=>hub.getByText('已保存的服务器',{exact:true}).click();
  await page.goto('/#agent');await expect(hub.getByRole('heading',{name:'Alpha',exact:true})).toBeVisible();
  await hub.getByRole('button',{name:'切换服务器'}).click();
  await hub.getByRole('button',{name:'Beta',exact:true}).click();
  await expect(hub.getByRole('heading',{name:'Beta',exact:true})).toBeVisible();
  await expect(hub.getByRole('heading',{name:'Alpha',exact:true})).toHaveCount(0);
  await page.reload();await expect(hub.getByRole('heading',{name:'Beta',exact:true})).toBeVisible();
  await hub.getByRole('button',{name:'服务器设置'}).click();
  await hub.getByRole('button',{name:'断开 Agent'}).click();
  await page.reload();await expect(hub.getByRole('button',{name:'连接 Agent',exact:true})).toBeVisible();
  await list();
  const saved=hub.locator('div').filter({has:page.locator('p',{hasText:'Beta · https:'})}).filter({has:page.getByRole('button',{name:'从本机移除'})}).last();
  page.once('dialog',d=>d.accept());
  await saved.getByRole('button',{name:'从本机移除'}).click();
  await list();await expect(hub.getByText('Alpha · https:')).toBeVisible();
  await expect(hub.getByText('Beta · https:')).toHaveCount(0);
});

test('手机长会话独立滚动，系统返回依次收起工具、会话和服务器菜单',async({page})=>{
  await page.setViewportSize({width:390,height:760});
  const origin='https://mobile-agent.example.org', item={id:'agent-one',title:'审查文件'};
  const credentials={origin,name:'Work Mac',deviceToken:b64url(random(32)),deviceId:'phone'};
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},credentials);
  await page.route(origin+'/**',route=>{
    const url=new URL(route.request().url());
    const {pathname}=url;
    if(pathname==='/v0/bootstrap/desktop')return route.fulfill({json:{
      config:{providers:{codex:{models:[{id:'code',efforts:['low','high']},{id:'code-lite',efforts:['low']}]}}},
      projects:[{id:'p',name:'工程',agents:[item]}]
    }});
    if(pathname.endsWith('/bootstrap'))return route.fulfill({json:{agent:item}});
    if(pathname.endsWith('/messages'))return route.fulfill({json:{runs:[{id:'run',messages:Array.from({length:48},(_,i)=>({
      id:String(i),role:i%2?'user':'agent',createdAt:i+1,content:[{type:'text',text:'消息 '+i}]
    }))}]}});
    return route.fulfill({json:{question:null}});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub'), transcript=hub.locator('.agent-transcript');
  const entry=hub.getByRole('button',{name:item.title,exact:true});
  await entry.click();
  const editor=hub.getByLabel('消息',{exact:true}), send=hub.getByRole('button',{name:'发送给 Agent'});
  await expect(editor).toBeInViewport();await expect(send).toBeInViewport();
  await expect.poll(()=>transcript.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(4);
  const sendRect=await send.boundingBox();
  await transcript.evaluate(el=>el.scrollTo(0,0));
  expect((await send.boundingBox()).y).toBe(sendRect.y);
  await hub.getByRole('button',{name:'模型与权限'}).click();
  await expect(hub.getByLabel('推理强度')).toBeVisible();
  await hub.getByRole('button',{name:'code-lite',exact:true}).click();
  await expect(hub.getByRole('button',{name:'模型与权限'})).toHaveText('code-lite');
  await hub.getByRole('button',{name:'模型与权限'}).click();
  await expect(hub.getByLabel('推理强度')).toHaveValue('low');
  await page.keyboard.press('Escape');
  await expect(hub.getByLabel('推理强度')).toBeHidden();
  await expect(editor).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  const picker=hub.getByRole('button',{name:'切换服务器'});
  await picker.click();await expect(hub.getByRole('button',{name:'添加服务器'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveAttribute('aria-expanded','false');
});
