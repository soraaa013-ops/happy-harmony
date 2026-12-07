import {test,expect} from '@playwright/test';
import {buildSync} from 'esbuild';

test('原生商店只有查看订阅时启动，显示商品价格并恢复已确认的华为交易',async({page})=>{
  const source=buildSync({stdin:{contents:`
    import {mountSubscription,voiceAllowance} from './client/src/subscription.js';
    const counts=window.commands=[];const product='monthly';
    window.paid=false;
    const bridge={iapRequest:(id,raw)=>{
      const cmd=JSON.parse(raw);counts.push(cmd.action);
      let value=null;
      if(cmd.action==='product')value={id:product,name:'Pro',price:'¥12.00',sandbox:true};
      if(cmd.action==='purchase')value=['receipt'];
      if(cmd.action==='current'||cmd.action==='unfinished')value={cursor:'',receipts:window.paid?['receipt']:[]};
      queueMicrotask(()=>window.dispatchEvent(new CustomEvent('harmony-iap',{detail:{id,code:0,value}})));
    }};
    window.getQuota=()=>voiceAllowance([],Date.now()).limit/60000;
    window.getRemaining=()=>voiceAllowance([],Date.now()).remaining;
    mountSubscription(document.body,{product,verifier:'https://billing.example',bridge});
  `,resolveDir:process.cwd()},bundle:true,write:false,target:'es2020'}).outputFiles[0].text;
  await page.route('**/iap-fixture',r=>r.fulfill({contentType:'text/html',body:'<body><script src="/iap-fixture.js"></script></body>'}));
  await page.route('**/iap-fixture.js',r=>r.fulfill({contentType:'application/javascript',body:source}));
  let paid=false;
  await page.route('https://billing.example/v1/harmony-iap/**',r=>{
    const active=paid?{start:Date.now()-1000,end:Date.now()+60000,finish:{purchaseToken:'tok',purchaseOrderId:'oid'}}:{};
    return r.fulfill({json:r.request().url().endsWith('/catalog')?{product:'monthly',environment:'SANDBOX'}:{product:'monthly',checked:Date.now(),...active}});
  });
  await page.goto('/iap-fixture');expect(await page.evaluate(()=>window.commands)).toEqual([]);
  await page.locator('summary').click();
  const buy=page.getByRole('button',{name:/沙盒购买.*¥12\.00/});
  await buy.click();
  await expect(page.getByRole('status')).toContainText('尚未确认');
  expect(await page.evaluate(()=>window.getQuota())).toBe(20);
  paid=true;await page.evaluate(()=>window.paid=true);
  await page.getByRole('button',{name:'恢复购买'}).click();
  await expect(page.getByRole('status')).toContainText('已生效');await expect(buy).toBeHidden();
  expect(await page.evaluate(()=>window.getQuota())).toBe(120);
  expect(await page.evaluate(()=>window.getRemaining())).toBeGreaterThan(0);
  expect(await page.evaluate(()=>window.getRemaining())).toBeLessThanOrEqual(60000);
  expect(await page.evaluate(()=>window.commands.filter(x=>x==='finish').length)).toBe(1);
  await page.getByRole('button',{name:'管理华为订阅'}).click();
  expect(await page.evaluate(()=>window.commands.includes('manage'))).toBe(true);
});

test('未配置商户的默认应用订阅页无付费按钮和验单请求',async({page})=>{
  const remote=[];page.on('request',r=>{if(/^https:/.test(r.url()))remote.push(r.url());});
  await page.goto('/#subscription');
  const section=page.locator('#subscriptions');
  await expect(section.getByRole('status')).toContainText('未开通订阅服务');
  await expect(section.getByRole('button')).toHaveCount(0);
  expect(remote).toEqual([]);
});
