import { test, expect } from '@playwright/test';
import { b64url, random } from '../../client/src/crypto.js';

test('账户工具通过登录入口读取资料、分页收件箱并保存加密文稿', async ({page}) => {
  const relay = 'https://account-test.example.org';
  let artifact, next = false;
  await page.route(relay + '/**', async route => {
    const r = route.request(), { pathname, searchParams } = new URL(r.url());
    let data;
    switch (pathname) {
    case '/v1/auth': data = { token:'test' }; break;
    case '/v2/sessions': data = { sessions:[], hasNext:false }; break;
    case '/v1/account/settings': data = { settings:null, settingsVersion:0 }; break;
    case '/v1/account/profile': data = { firstName:'Mock', username:'fixture', id:'test-owner' }; break;
    case '/v1/feed':
      next = searchParams.has('before');
      data = { items:[{createdAt:1600000000000, cursor:next?'0-1':'0-2', body:{kind:'text',text:next?'上一条':'当前动态'}}],hasMore:!next }; break;
    case '/v1/artifacts':
      if (r.method() === 'POST') artifact = { ...r.postDataJSON(), headerVersion:1, bodyVersion:1 };
      data = r.method() === 'POST' ? artifact : artifact ? [artifact] : []; break;
    default:
      if (artifact && pathname === '/v1/artifacts/' + artifact.id) data = artifact;
      else return route.fulfill({ status:404, json:{} });
    }
    await route.fulfill({ headers:{'access-control-allow-origin':'*'}, json:data });
  });
  await page.routeWebSocket('wss://account-test.example.org/**', () => {});
  await page.goto('/'); await page.locator('#start-continue').click(); await page.locator('#setup-more').click();
  await page.locator('#server').fill(relay);
  await page.getByText('用账户恢复密钥登录', { exact:true }).click();
  await page.locator('#secret').fill(b64url(random(32)));
  await page.locator('#restore').click();
  const hub = page.locator('.account-hub');
  await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#profile-screen [data-go=account]').click();
  await hub.getByRole('button', {name:'个人资料'}).click();
  await expect(hub).toContainText('@fixture');
  await page.locator('#shell-back').click(); await page.locator('#tab-bar [data-go=inbox]').click();
  await hub.getByRole('button', {name:'更早的动态'}).click();
  await expect(hub).toContainText('上一条');
  await expect(hub.locator('.account-feed h4')).toHaveCount(1);
  await expect(hub.locator('.account-feed time')).toHaveCount(2);
  expect(next).toBeTruthy();
  await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#profile-screen [data-go=account]').click();
  await hub.getByRole('button', {name:'文稿',exact:true}).click();
  await hub.getByRole('button', {name:'新建文稿'}).click();
  await hub.getByLabel('标题').fill('设备笔记');
  await hub.getByLabel('正文').fill('账号文稿回归');
  await hub.getByRole('button', {name:'保存文稿'}).click();
  await hub.getByRole('button', {name:'设备笔记'}).click();
  await expect(hub.getByLabel('正文')).toHaveValue('账号文稿回归');
  expect(JSON.stringify(artifact)).not.toContain('账号文稿回归');
  await page.locator('#shell-back').click(); await page.locator('#logout').click();
  await expect(hub).toHaveCount(0);
});
