import {test,expect} from '@playwright/test';
import {b64url} from '../../client/src/crypto.js';

test.use({viewport:{width:390,height:844},deviceScaleFactor:1,colorScheme:'light',locale:'zh-CN',timezoneId:'Asia/Shanghai'});

test('Agent 首页、服务器菜单、对话和模型选择符合手机版截图基准',async({page})=>{
  const match=name=>expect(page).toHaveScreenshot(name+'.png',{
    animations:'disabled',caret:'hide',scale:'css',threshold:0.16,maxDiffPixelRatio:0.004
  });
  const origin='https://preview-agent.example', title='审查登录改动';
  let answered=false;
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},{origin,name:'工程服务器',deviceId:'mobile-preview',deviceToken:b64url(new Uint8Array(32).fill(11))});
  const agent={id:'review',title,workspaceId:'ui',unread:true};
  const data={config:{providers:{
      codex:{name:'Codex 工作账户',models:[{id:'codex',name:'GPT-6.1 Terra',efforts:['medium','high']},{id:'astra',name:'GPT-6 Astra'}]},
      claude:{name:'Claude 个人账户',models:[{id:'sonnet',name:'Sonnet 5.5'},{id:'haiku',name:'Haiku 5'}]}
    }},bots:[{id:'bot',name:'发布助手',agent:{id:'coordinator',title:'发布助手'}}],
    tasks:[{id:'review-task',name:title,agent},{id:'status',name:'修复移动端消息列表',agent:{id:'list',title:'修复移动端消息列表',status:'working'}}],
    projects:[{id:'session',name:'Happy Harmony',agents:[{id:'onboard',title:'检查配对流程'}]}]};
  await page.route(origin+'/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/answer'))answered=true;
    const payload=path==='/v0/bootstrap/desktop'?data:path.endsWith('/bootstrap')?{agent}:path.endsWith('/messages')?{runs:[{id:'1',messages:[
      {id:'m',role:'user',createdAt:1,content:[{type:'text',text:'检查一下移动端登录流程。'}]},
      {id:'a',role:'agent',createdAt:2,content:[{type:'text',text:'二维码入口和回调处理已接好。接下来会检查取消授权后能否返回配对页。'}]}
    ]}]}:path.endsWith('/question')?{question:answered?null:{id:'q',status:'pending',permissionRequest:{serverTitle:'工作区'},questions:[{id:'ok',question:'允许读取项目文件？',options:[{label:'允许'},{label:'拒绝'}]}]}}:{};
    return route.fulfill({json:payload});
  });
  await page.goto('/#agent');
  const hub=page.locator('#agent-hub');
  await hub.getByRole('button',{name:title}).waitFor();
  await match('home');
  const opener=hub.getByRole('button',{name:'打开侧边菜单'});
  await opener.click();
  const drawer=page.getByRole('dialog',{name:'侧边菜单'});
  await expect(drawer).toBeVisible();await match('drawer');
  await drawer.getByRole('button',{name:/切换连接/}).click();
  await expect(drawer.getByRole('button',{name:'工程服务器',exact:true})).toBeVisible();
  await drawer.getByRole('button',{name:'工作区',exact:true}).click();
  await expect(hub).toHaveAttribute('data-agent-page','workspace');
  await page.evaluate(()=>window.happyGoBack());await expect(opener).toBeFocused();
  await opener.click();await page.evaluate(()=>window.happyGoBack());await expect(opener).toBeFocused();
  await hub.getByRole('button',{name:'切换服务器'}).click();
  await match('server-menu');
  await page.keyboard.press('Escape');await hub.getByRole('button',{name:title}).click();
  await hub.getByRole('button',{name:'提交答复'}).waitFor();
  await match('approval');
  await hub.getByLabel('允许',{exact:true}).check();
  await hub.getByRole('button',{name:'提交答复'}).click();
  await expect(hub.getByRole('button',{name:'提交答复'})).toHaveCount(0);
  await match('chat');
  await hub.getByRole('button',{name:'模型与权限'}).click();
  await match('composer');
  const touch=await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  async function swipe(x,to) {
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:205}]});
    for(let i=1;i<=5;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(to-x)*i/5,y:205}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await page.evaluate(()=>window.happyGoBack());
  await swipe(5,160);await expect(drawer).toHaveCount(0);
  await expect(hub).toHaveAttribute('data-agent-page','chat');
  await page.evaluate(()=>window.happyGoBack());await expect(opener).toBeVisible();
  await swipe(5,165);await expect(drawer).toBeVisible();
  await swipe(220,70);await expect(drawer).toHaveCount(0);
  await expect(hub).toHaveAttribute('data-agent-page','home');
});
