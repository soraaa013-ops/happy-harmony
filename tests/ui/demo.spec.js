import { test, expect } from '@playwright/test';
for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`offline demo, no live requests, chat and logout at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = [], remote = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => { if (!req.url().startsWith(`http://127.0.0.1:${process.env.PORT || '5173'}`)) remote.push(req.url()); });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /在你的电脑上使用 Happy/ })).toBeVisible();
    await page.screenshot({ path: `artifacts/preview-login-${viewport.width}.png`, fullPage: true });
    await page.locator('#start-help').click(); await page.locator('#demo').click();
    await expect(page.locator('#badge')).toHaveText('离线演示');
    await page.getByRole('button', { name: /鸿蒙客户端 · 首次连接/ }).click();
    await page.locator('#draft').fill('你好，测试鸿蒙');
    await page.locator('#send').click();
    await expect(page.locator('#messages')).toContainText('【离线模拟回复】');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.screenshot({ path: `artifacts/preview-chat-${viewport.width}.png`, fullPage: true });
    if (viewport.width < 701) await page.locator('#back').click();
    await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#logout').click();
    await expect(page.locator('#badge')).toHaveText('未连接');
    await expect(page.locator('#secret')).toHaveValue('');
    expect(errors).toEqual([]); expect(remote).toEqual([]);
  });
}
test('invalid recovery input remains local and visible', async ({ page }) => {
  await page.goto('/#connection'); await page.getByText('用账户恢复密钥登录').click();
  await page.locator('#secret').fill('invalid');
  await page.getByRole('button', { name: '连接账户', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('恢复密钥');
});
test('browser fetch can create a pairing request without Illegal invocation', async ({ page }) => {
  await page.route('https://api.cluster-fluster.com/v1/auth/account/request', route => route.fulfill({ json: { state: 'requested' }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/#connection');
  await page.locator('#pair').click();
  await expect(page.locator('#pair-url')).toContainText('happy:///account?');
  await expect(page.locator('#pair-command')).toContainText('npm run demo:pair');
  await page.locator('#cancel-pair').click();
  await expect(page.locator('#pairing')).toBeHidden();
});

test('离线审核会话可查看参数，逐次体验允许和拒绝',async({page})=>{
  const remote=[];
  page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:')) remote.push(r.url());});
  for(const [action,result] of [['允许','README.md 有 1 处修改'],['拒绝','示例任务已停止']]){
    await page.goto('/');
    await page.locator('#start-help').click();
    await page.locator('#demo').click();
    await page.getByRole('button',{name:/开发任务 · 工具审批演示/}).click();
    await page.locator('#permissions summary').click();
    await expect(page.locator('#permissions pre')).toContainText('git status --short');
    await page.locator('#permissions').getByRole('button',{name:action,exact:true}).click();
    await expect(page.locator('#messages')).toContainText(result);
    await expect(page.locator('#permissions button')).toHaveCount(0);
  }
  expect(remote).toEqual([]);
});
