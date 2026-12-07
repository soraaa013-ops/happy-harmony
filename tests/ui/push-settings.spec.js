import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
test('push enrolment requires reviewing the companion domain and persists revoke intent', async ({
  page
}) => {
  const fixture = await build({
    stdin: {
      contents: `
    import {mountPushSettings} from './client/src/push-settings.js';
    import {AccountCrypto,random,b64url,sealBox} from './client/src/crypto.js';
    const crypto=new AccountCrypto(random(32)),log=[];
    let record='',deny=false;
    const data={origin:'https://test.example',expires:Date.now()+600000,nonce:b64url(random(32))};
    const invite='happy-harmony-push:'+b64url(sealBox(new TextEncoder().encode(JSON.stringify(data)),crypto.content.publicKey));
    const bridge={pushRead:()=>record,pushWrite:s=>(record=s,true),pushRequest(){}};
    const settings=mountPushSettings(document.body,{bridge,scan:async()=>invite,getClient:()=>({crypto}),request:async cmd=>{log.push(cmd.op);if(deny)throw Error('offline');}});
    window.fixture={log,settings,read:()=>JSON.parse(record||'null'),network:x=>deny=!x};
  `,
      resolveDir: process.cwd()
    },
    bundle: true,
    write: false,
    target: 'es2020'
  });
  await page.route('**/push-fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script src="/push-fixture.js" defer></script><main></main>'
    })
  );
  await page.route('**/push-fixture.js', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: fixture.outputFiles[0].text })
  );
  await page.goto('/push-fixture');
  await page.getByText('后台审批推送', { exact: true }).click();
  await page.getByRole('button', { name: '扫描推送绑定码' }).click();
  await expect(page.getByRole('status')).toContainText('https://test.example');
  expect(await page.evaluate(() => window.fixture.log.length)).toBe(0);
  await page.getByRole('button', { name: '确认绑定' }).click();
  await expect(page.getByRole('status')).toHaveText('已绑定 https://test.example');
  expect(await page.evaluate(() => window.fixture.read().nonce)).toBeUndefined();
  await page.evaluate(() => window.fixture.network(false));
  await page.getByRole('button', { name: '关闭后台推送' }).click();
  await expect(page.getByRole('status')).toContainText('等待联网注销');
  expect(await page.evaluate(() => window.fixture.read().status)).toBe('revoking');
  await page.evaluate(async () => {
    window.fixture.network(true);
    await window.fixture.settings.sync();
  });
  expect(await page.evaluate(() => window.fixture.read())).toBeNull();
});
