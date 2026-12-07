import {test,expect} from '@playwright/test';
import {buildSync} from 'esbuild';

test('购买入口使用当前安装的 ID，结账返回后等待服务器确认再应用权益',async({page})=>{
  const source=buildSync({stdin:{contents:`
    import {mountSubscription,voiceAllowance} from './client/src/subscription.js';
    let paid=false;
    const now=Date.now();
    window.fixtureActivate=()=>{paid=true;};
    window.fixtureQuota=()=>voiceAllowance([],now).limit;
    mountSubscription(document.body,{key:'rcb_fixture',link:'https://pay.rev.cat/test',bridge:{openExternal:url=>window.opened=url},
      transport:async ({path,bearer})=>{
        if(!path.startsWith('/v1/subscribers/%24RCAnonymousID%3A') || bearer!=='rcb_fixture')throw Error();
        const entitlements=paid?{pro:{purchase_date:new Date(now-1000).toISOString(),expires_date:new Date(now+86400000).toISOString(),product_identifier:'demo'}}:{};
        return {request_date:new Date(now).toISOString(),subscriber:{entitlements}};
      }});
  `,resolveDir:process.cwd()},bundle:true,write:false,target:'es2020'}).outputFiles[0].text;
  await page.route('**/billing-fixture',r=>r.fulfill({contentType:'text/html',body:'<body><script src="/billing-fixture.js"></script></body>'}));
  await page.route('**/billing-fixture.js',r=>r.fulfill({contentType:'application/javascript',body:source}));
  await page.goto('/billing-fixture');await page.locator('summary').click();
  const buy=page.getByRole('button',{name:'查看月度订阅并购买'});
  await buy.click();
  expect(await page.evaluate(()=>window.opened)).toMatch(/^https:\/\/pay\.rev\.cat\/test\/%24RCAnonymousID%3A[a-z0-9]{32}$/);
  expect(await page.evaluate(()=>window.fixtureQuota())).toBe(20*60000);
  await page.evaluate(()=>window.fixtureActivate());
  await page.getByRole('button',{name:'更新本机订阅权益'}).click();
  await expect(page.getByRole('status')).toContainText('120 分钟');await expect(buy).toBeHidden();
  expect(await page.evaluate(()=>window.fixtureQuota())).toBe(120*60000);
});
