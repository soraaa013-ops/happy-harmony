import {test,expect} from '@playwright/test';
import {b64url} from '../../client/src/crypto.js';

test.use({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});

test('首次隐私选择、帮助弹窗、设置返回和扫码取消均有明确焦点',async({page})=>{
  await page.addInitScript(()=>{
    window.HarmonyRandom={eraseDeviceData(){},scanTerminal(){
      setTimeout(()=>window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{error:'扫码已取消'}})),35);
    }};
  });
  await page.goto('/');
  const gate=page.locator('#privacy-start');
  await expect(gate.getByRole('heading',{name:'使用前了解数据处理'})).toBeFocused();
  await gate.getByRole('button',{name:'不同意，仅阅读离线说明'}).click();
  await expect(gate.getByRole('heading',{name:'离线隐私说明'})).toBeFocused();
  await gate.getByRole('button',{name:'同意并使用'}).click();
  await expect(page.getByRole('region',{name:'Happy Harmony',exact:true})).toBeFocused();
  await page.keyboard.press('Tab');
  const help=page.getByRole('button',{name:'帮助',exact:true});
  await expect(help).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog',{name:'帮助与连接'});
  const close=dialog.getByRole('button',{name:'关闭'});
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button',{name:/先体验离线演示/})).toBeFocused();
  await page.keyboard.press('Tab');await expect(close).toBeFocused();
  await page.keyboard.press('Escape');await expect(help).toBeFocused();
  await help.click();
  await dialog.getByRole('button',{name:'设置',exact:true}).click();
  await expect(page.locator('#shell-title')).toBeFocused();
  const device=page.getByRole('button',{name:'设备设置',exact:true});
  await device.click();await expect(page.locator('#shell-title')).toHaveText('设备设置');
  await page.getByRole('button',{name:'返回',exact:true}).click();
  await expect(device).toBeFocused();
  await page.getByRole('button',{name:'配对我的电脑',exact:true}).click();
  const scan=page.getByRole('button',{name:'扫描服务器二维码'});
  await scan.focus();await page.keyboard.press('Enter');
  await expect(page.locator('#notice')).toHaveText('扫码已取消');
  await expect(scan).toBeFocused();
});

test('经典会话的辅助树只把新增回复放进实时区域，发送后可继续输入',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'帮助',exact:true}).click();
  await page.getByRole('button',{name:/先体验离线演示/}).click();
  const session=page.getByRole('button',{name:/鸿蒙客户端 · 首次连接/});
  await session.click();
  const info=page.getByRole('button',{name:'会话信息与历史搜索'});
  await expect(info).toBeFocused();
  await expect(info).toHaveAccessibleDescription('鸿蒙客户端 · 首次连接');
  const transcript=page.getByRole('log',{name:'会话消息'});
  const live=page.locator('#chat > [role=status]');
  await expect(live).toBeEmpty();
  const draft=page.getByRole('textbox',{name:'发送消息',exact:true});
  await draft.fill('提交版本说明');
  await draft.press('Control+Enter');
  await expect(live).toContainText('已收到：提交版本说明');
  await expect(draft).toBeFocused();
  const cdp=await page.context().newCDPSession(page);
  const {nodes}=await cdp.send('Accessibility.getFullAXTree');
  const prop=(node,name)=>node.properties?.find(p=>p.name===name)?.value.value;
  const log=nodes.find(n=>n.role.value==='log' && n.name.value==='会话消息');
  await expect(transcript).toHaveAttribute('aria-live','off');
  expect(['polite','assertive']).not.toContain(prop(log,'live'));
  const spoken=nodes.find(n=>n.role.value==='status' && n.childIds.some(id=>nodes.find(c=>c.nodeId===id)?.name.value.includes('已收到：提交版本说明')));
  expect(prop(spoken,'live')).toBe('polite');
  expect(prop(spoken,'atomic')).toBe(true);
  await info.click();
  const dialog=page.getByRole('dialog',{name:'会话信息与历史搜索'});
  const close=dialog.getByRole('button',{name:'关闭'});
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button',{name:'查看消息'})).toBeFocused();
  await page.keyboard.press('Tab');await expect(close).toBeFocused();
  await dialog.getByRole('searchbox',{name:'搜索当前会话'}).fill('版本说明');
  await page.keyboard.press('Escape');await expect(info).toBeFocused();
  await expect(transcript.getByRole('article')).toHaveCount(2);
  await page.getByRole('button',{name:'返回会话列表'}).click();
  await expect(session).toBeFocused();
});

test('直连 Agent 首次历史、重复刷新、用户回显均不会成为新回复',async({page})=>{
  const origin='https://a11y-agent.example';
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},
    {origin,name:'开发服务器',deviceId:'phone',deviceToken:b64url(new Uint8Array(32).fill(13))});
  const agent={id:'work',title:'检查发布'};
  const records=[{id:'old',role:'agent',createdAt:1,content:[{type:'text',text:'历史回复'}]}];
  let reads=0;
  await page.route(origin+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path==='/v0/bootstrap/desktop')return route.fulfill({json:{tasks:[{id:'t',name:agent.title,agent}],config:{providers:{codex:{models:[{id:'codex'}]}}}}});
    if(path.endsWith('/bootstrap'))return route.fulfill({json:{agent}});
    if(path.endsWith('/messages')){reads++;return route.fulfill({json:{runs:[{id:'r',messages:records}],hasMore:false}});}
    if(path.endsWith('/send')){
      const body=req.postDataJSON(),message={id:body.id,role:'user',content:[{type:'text',text:body.text}],createdAt:2};
      records.push(message,{id:'fresh',role:'assistant',createdAt:3,content:[{type:'text',text:'新的开发回复'}]});
      return route.fulfill({json:{message}});
    }
    return route.fulfill({json:{}});
  });
  await page.clock.install();
  await page.goto('/#agent');
  await page.getByRole('button',{name:agent.title}).click();
  const live=page.locator('.agent-transcript + [role=status]');
  const draft=page.getByRole('textbox',{name:'消息',exact:true});
  await expect(page.getByRole('heading',{name:agent.title})).toBeFocused();
  await expect(draft).toBeVisible();await expect(live).toBeEmpty();
  await draft.fill('请检查');await draft.press('Control+Enter');
  await expect(live).toHaveText('新的开发回复');
  await expect(draft).toBeFocused();
  await live.evaluate(el=>{
    window.__replyChanges=0;
    new MutationObserver(()=>window.__replyChanges++).observe(el,{childList:true,subtree:true});
  });
  const before=reads;
  await page.clock.fastForward(5000);
  await expect.poll(()=>reads).toBeGreaterThan(before);
  await expect(live).toHaveText('新的开发回复');
  expect(await page.evaluate(()=>window.__replyChanges)).toBe(0);
});
