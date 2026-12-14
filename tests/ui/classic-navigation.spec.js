import { test, expect } from '@playwright/test';
import { AccountCrypto, b64url } from '../../client/src/crypto.js';

test.use({reducedMotion:'reduce',locale:'zh-CN',colorScheme:'light'});
const snapshot = {animations:'disabled',maxDiffPixelRatio:.001};
const relay = 'https://classic-navigation.example';
const secret = new Uint8Array(32).fill(32);

async function openFixture(page, {machines=[],flavor='codex'} = {}) {
  const crypto = new AccountCrypto(secret), calls = [];
  let approved = false;
  await page.addInitScript(({relay, key}) => {
    window.HarmonyRandom = { loadServer: () => relay, loadAccount: () => key, saveAccount: () => true };
  }, {relay, key:b64url(secret)});
  const sessions = () => [
    {id:'active',active:true,metadata:crypto.encrypt({name:'审查分支',flavor,path:'/work/harmony',host:'devbox',modelMode:'gpt-5'}),
      agentState:crypto.encrypt({requests:approved ? {} : {review:{tool:'exec_command',arguments:{cmd:'pwd'}}}})},
    {id:'past',active:false,metadata:crypto.encrypt({name:'离线会话',path:'/work/archive'})}
  ];
  const message = (seq,record) => ({id:'m'+seq,seq,content:{t:'encrypted',c:crypto.encrypt(record)}});
  const records = [message(1,{role:'user',content:{text:'查看工作目录'}}),
    message(2,{role:'agent',content:{type:'codex',data:{type:'tool-call',name:'exec_command',input:{cmd:'pwd'}}}}),
    message(3,{role:'agent',content:{text:'目录是 /work/harmony。'}})];
  await page.route(relay+'/**',async route => {
    const url = new URL(route.request().url());
    let json;
    switch (url.pathname) {
      case '/v1/auth': json={token:'fixture'}; break;
      case '/v1/account/settings': json={settings:null,settingsVersion:0}; break;
      case '/v2/sessions': json={sessions:sessions(),hasNext:false}; break;
      case '/v1/machines': json=machines.map(({id,metadata})=>({id,active:true,metadata:crypto.encrypt(metadata)})); break;
      case '/v3/sessions/active/messages':
        json={messages:records.filter(record => record.seq>Number(url.searchParams.get('after_seq'))),hasMore:false}; break;
      default: return route.abort();
    }
    return route.fulfill({json,headers:{'access-control-allow-origin':'*'}});
  });
  await page.routeWebSocket('wss://classic-navigation.example/**', ws => {
    ws.send('0'+JSON.stringify({sid:'classic-test',upgrades:[],pingInterval:25000,pingTimeout:20000}));
    ws.onMessage(frame => {
      if (frame.startsWith('40')) { ws.send('40'+JSON.stringify({sid:'classic-socket'})); return; }
      const packet = /^42(\d+)(\[.*\])$/.exec(frame);
      if (!packet) return;
      const [event,data] = JSON.parse(packet[2]);
      if (event!=='rpc-call') return;
      calls.push([data.method,crypto.decrypt(data.params)]);
      if (data.method==='active:permission') approved=true;
      let output = {};
      if (data.method==='active:listDirectory') output={success:true,entries:[{type:'file',name:'README.md'}]};
      if (data.method==='supported:spawn-happy-session') output={type:'success', sessionId:'active'};
      ws.send('43'+packet[1]+JSON.stringify([{ok:true,result:crypto.encrypt(output)}]));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('button',{name:/审查分支/})).toBeVisible();
  return calls;
}

test('手机搜索、工具记录、文件、审批、输入和系统返回', async ({page},testInfo) => {
  await page.setViewportSize({width:390,height:844});
  const calls = await openFixture(page);
  await expect(page.locator('#classic-new')).toBeVisible();
  await expect(page).toHaveScreenshot('classic-mobile-sessions.png',snapshot);
  await page.screenshot({path:testInfo.outputPath('classic-mobile-sessions.png')});
  await page.getByRole('button',{name:'查找会话'}).click();
  await page.locator('#session-filter').fill('archive');
  await expect(page.getByRole('button',{name:/审查分支/})).toHaveCount(0);
  await page.locator('#session-filter').fill('nobody');
  await expect(page.locator('#sessions')).toContainText('没有匹配的会话');
  await page.getByRole('button',{name:'查找会话'}).click();
  await page.getByRole('button',{name:'新建会话',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('机器与新会话');
  await page.locator('#classic-dismiss').click();
  await page.getByRole('button',{name:/审查分支/}).click();
  await expect(page.locator('#classic-home')).toBeHidden();
  await expect(page.locator('#messages')).toContainText('/work/harmony');
  await page.locator('.classic-tool-record summary').click();
  await expect(page.locator('.classic-tool-record pre')).toContainText('pwd');
  await page.screenshot({path:testInfo.outputPath('classic-mobile-chat.png')});
  await page.getByRole('button',{name:'添加',exact:true}).click();
  await page.getByRole('button',{name:'项目文件与 Git 变更'}).click();
  await expect(page.getByRole('dialog').getByRole('button',{name:'README.md'})).toBeVisible();
  await page.evaluate(()=>window.happyGoBack());
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#draft')).toBeVisible();
  await page.locator('#permissions summary').click();
  await expect(page.locator('#permissions pre')).toContainText('pwd');
  await expect(page).toHaveScreenshot('classic-mobile-approval.png',snapshot);
  await page.screenshot({path:testInfo.outputPath('classic-mobile-approval.png')});
  await page.getByRole('button',{name:'允许',exact:true}).click();
  await expect(page.locator('#permissions .permission')).toHaveCount(0);
  expect(calls).toContainEqual(['active:permission',{id:'review',approved:true,decision:'approved'}]);
  await page.getByRole('button',{name:'添加',exact:true}).click();
  await page.locator('#picture').setInputFiles({name:'sample.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6H9sAAAAASUVORK5CYII=','base64')});
  await expect(page.locator('.classic-attachment')).toContainText('sample.png');
  await expect(page.locator('#send')).toBeEnabled();
  const bottomGap = () => page.locator('#composer').evaluate(el=>Math.abs(window.innerHeight-el.getBoundingClientRect().bottom));
  expect(await bottomGap()).toBeLessThanOrEqual(1);
  await page.getByRole('button',{name:'移除图片'}).click();
  await expect(page.locator('.classic-attachment')).toBeHidden();
  await expect(page.locator('#send')).toBeDisabled();
  expect(await bottomGap()).toBeLessThanOrEqual(1);
  await page.getByRole('button',{name:/会话设置 · gpt-5/}).click();
  await expect(page.getByRole('dialog').locator('[data-id=model]')).toHaveValue('gpt-5');
  await page.locator('#classic-dismiss').click();
  await expect(page.getByRole('button',{name:'实时语音'})).toBeVisible();
  await page.getByRole('button',{name:'会话信息与历史搜索'}).click();
  await page.locator('#message-filter').fill('没有匹配');
  await page.locator('#classic-results').click();
  await expect(page.locator('#messages')).toContainText('没有匹配的消息');
  await expect(page.locator('#send')).toBeDisabled();
  await page.locator('#draft').fill('手机草稿');
  await expect(page.locator('#send')).toBeEnabled();
  const fits = await page.locator('#send').evaluate(el=>el.getBoundingClientRect().bottom <= window.innerHeight);
  expect(fits).toBe(true);
  await page.evaluate(()=>window.happyGoBack());
  await expect(page.locator('#classic-home')).toBeVisible();
  await expect(page.locator('#chat')).toBeHidden();
  const row = page.getByRole('button',{name:/离线会话/});
  await row.dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true,clientX:200,clientY:120});
  await row.dispatchEvent('pointerup',{pointerType:'touch',isPrimary:true,clientX:90,clientY:120});
  await page.getByRole('button',{name:'归档会话',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('将这个会话在服务器中标记为非活动');
  await page.getByRole('dialog').getByRole('button',{name:'取消',exact:true}).click();
  await page.locator('#classic-dismiss').click();
  await page.getByRole('button',{name:/离线会话/}).click();
  await expect(page.locator('#draft')).toBeDisabled();
});

test('经典聊天只标记模型回复，分享带来源、复制保留原文', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'share',{value:async ({text})=>{window.sharedText=text;}});
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedText=text;}}});
  });
  await openFixture(page);
  await page.getByRole('button',{name:/审查分支/}).click();
  const rows=page.locator('#messages');
  const response=rows.locator('[data-message-id=m3]'), text='目录是 /work/harmony。';
  await expect(response.getByText('AI 生成',{exact:true})).toBeVisible();
  await expect(rows.locator('.generated-label')).toHaveCount(1);
  await response.locator('.message-actions summary').click();
  await response.getByRole('button',{name:'分享消息'}).click();
  expect(await page.evaluate(()=>window.sharedText)).toBe('AI 生成\n'+text);
  await response.getByRole('button',{name:'复制消息'}).click();
  expect(await page.evaluate(()=>window.copiedText)).toBe(text);
  const user=rows.locator('[data-message-id=m1]');
  await user.locator('.message-actions summary').click();
  await user.getByRole('button',{name:'分享消息'}).click();
  expect(await page.evaluate(()=>window.sharedText)).toBe('查看工作目录');
});

test('深色平板同时显示列表和聊天，查询时保留选中会话',async ({page},testInfo) => {
  await page.setViewportSize({width:1024,height:768});
  await page.emulateMedia({colorScheme:'dark'});
  await openFixture(page);
  await page.getByRole('button',{name:/审查分支/}).click();
  await expect(page.locator('#classic-home')).toBeVisible();
  await expect(page.locator('#draft')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-palette','dark');
  await expect(page.locator('#messages')).toContainText('/work/harmony');
  await page.screenshot({path:testInfo.outputPath('classic-tablet-dark.png')});
  const list=await page.locator('#classic-home').boundingBox(),chat=await page.locator('#chat').boundingBox();
  expect(list.x+list.width).toBeLessThanOrEqual(chat.x+1);
  await page.getByRole('button',{name:'查找会话'}).click();
  await page.locator('#session-filter').fill('archive');
  await expect(page.locator('#title')).toHaveText('审查分支');
  await expect(page.locator('#classic-home .session')).toHaveCount(1);
});

test('经典首页侧边菜单支持键盘、边缘横扫及系统返回，聊天和设置保留返回手势',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await openFixture(page);
  const trigger=page.getByRole('button',{name:'打开侧边菜单'}), drawer=page.getByRole('dialog',{name:'侧边菜单'});
  async function swipe(x1,y1,x2,y2) {
    await page.evaluate(([x1,y1,x2,y2])=>{
      const el=document.elementFromPoint(x1,y1);
      for(const [name,x,y] of [['pointerdown',x1,y1],['pointerup',x2,y2]])
        el.dispatchEvent(new PointerEvent(name,{pointerId:8,isPrimary:true,pointerType:'touch',clientX:x,clientY:y,bubbles:true,cancelable:true}));
    },[x1,y1,x2,y2]);
  }
  await trigger.focus();await page.keyboard.press('Enter');
  await expect(drawer).toBeVisible();await expect(drawer.getByRole('button',{name:/切换连接/})).toBeFocused();
  await page.keyboard.press('Shift+Tab');await expect(drawer.getByRole('button',{name:'设置'})).toBeFocused();
  await page.keyboard.press('Escape');await expect(trigger).toBeFocused();
  await swipe(150,150,292,150);await expect(drawer).toHaveCount(0);
  await swipe(4,150,13,295);await expect(drawer).toHaveCount(0);
  await swipe(4,150,145,150);await expect(drawer).toBeVisible();
  await expect(page).toHaveScreenshot('classic-mobile-drawer.png',snapshot);
  await drawer.getByRole('button',{name:/切换连接/}).click();
  await expect(drawer.getByRole('button',{name:'Happy Agent',exact:true})).toBeVisible();
  await swipe(200,385,75,385);await expect(drawer).toHaveCount(0);
  await swipe(4,150,145,150);await drawer.getByRole('button',{name:'设置'}).click();
  await expect(page.locator('.app')).toHaveAttribute('data-route','settings');
  await swipe(4,150,145,150);await expect(drawer).toHaveCount(0);
  await page.evaluate(()=>window.happyGoBack());await expect(trigger).toBeVisible();
  await trigger.click();await drawer.getByRole('button',{name:'收件箱'}).click();
  await expect(page.locator('.app')).toHaveAttribute('data-route','inbox');
  await page.evaluate(()=>window.happyGoBack());await expect(trigger).toBeVisible();
  await page.getByRole('button',{name:/审查分支/}).click();await expect(page.locator('#chat')).toBeVisible();
  await swipe(4,150,145,150);await expect(drawer).toHaveCount(0);
  await page.evaluate(()=>window.happyGoBack());await expect(trigger).toBeVisible();
  await page.setViewportSize({width:1024,height:768});await expect(trigger).toHaveCount(0);
});


test('机器声明 Antigravity 后可用 agy 启动，未声明的机器不显示该项',async({page})=>{
  const calls=await openFixture(page,{flavor:'agy',machines:[
    {id:'supported',metadata:{host:'devbox',cliAvailability:{codex:true,agy:true}}},
    {id:'older',metadata:{host:'oldbox'}}
  ]});
  await page.locator('#classic-new').click();
  const manager=page.locator('#workspace details').filter({has:page.locator('select[data-id="machine"]')}).first();
  const machine=manager.locator('select[data-id="machine"]'),engine=manager.locator('select[data-id="agent"]');
  await expect(engine.locator('option[value="agy"]')).toHaveText('Antigravity');
  await machine.selectOption('older');
  await expect(engine.locator('option[value="agy"]')).toHaveCount(0);
  await machine.selectOption('supported');
  await engine.selectOption('agy');
  await manager.locator('[data-id="path"]').fill('/work/harmony');
  await manager.locator('[data-id="spawn"]').click();
  await expect.poll(()=>calls.find(([method])=>method==='supported:spawn-happy-session')?.[1]).toEqual({
    type:'spawn-in-directory',directory:'/work/harmony',agent:'agy',approvedNewDirectoryCreation:false
  });
  const sheet=page.locator('#classic-sheet');
  await expect(page.locator('#session-detail')).toContainText('agy');
  if (await sheet.isVisible()) await sheet.getByRole('button',{name:'关闭'}).click();
  await page.locator('#classic-model').click();
  await expect(sheet.locator('[data-id="mode"] option')).toHaveText(['跟随服务器','默认审批','跳过审批']);
});
