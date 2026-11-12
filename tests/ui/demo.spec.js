import { test, expect } from '@playwright/test';
for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`offline demo, no live requests, chat and logout at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors = [], remote = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', req => { if (!req.url().startsWith('http://127.0.0.1:5173')) remote.push(req.url()); });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /离开电脑/ })).toBeVisible();
    await page.screenshot({ path: `docs/preview-login-${viewport.width}.png`, fullPage: true });
    await page.getByRole('button', { name: '先体验离线演示 →' }).click();
    await expect(page.locator('#badge')).toHaveText('离线演示');
    await page.getByRole('button', { name: /鸿蒙客户端 · 首次连接/ }).click();
    await page.locator('#draft').fill('你好，测试鸿蒙');
    await page.getByRole('button', { name: '发送 ↑', exact: true }).click();
    await expect(page.locator('#messages')).toContainText('【离线模拟回复】');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.screenshot({ path: `docs/preview-chat-${viewport.width}.png`, fullPage: true });
    await page.getByRole('button', { name: '退出', exact: true }).click();
    await expect(page.locator('#badge')).toHaveText('未连接');
    await expect(page.locator('#secret')).toHaveValue('');
    expect(errors).toEqual([]); expect(remote).toEqual([]);
  });
}
test('invalid recovery input remains local and visible', async ({ page }) => {
  await page.goto('/'); await page.getByText('用账户恢复密钥登录').click();
  await page.locator('#secret').fill('invalid');
  await page.getByRole('button', { name: '连接账户', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('恢复密钥');
});
