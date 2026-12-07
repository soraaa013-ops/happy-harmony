import { test, expect } from '@playwright/test';

test('小屏深色设置保留选择，迁移、订阅和访客表单均可在屏内操作', async ({page}) => {
  await page.setViewportSize({width:320,height:640});
  await page.goto('/#device');
  const preferences=page.locator('#device-settings');
  await preferences.getByLabel('外观',{exact:true}).selectOption('dark');
  await preferences.getByLabel('对话字号').selectOption('20');
  await page.reload();
  await expect(preferences.getByLabel('外观',{exact:true})).toHaveValue('dark');
  await expect(preferences.getByLabel('对话字号')).toHaveValue('20');
  await expect(page.locator('html')).toHaveAttribute('data-palette','dark');

  for (const [route, control] of [
    ['device',preferences.getByLabel('对话字号')],
    ['migration',page.getByRole('button',{name:'导入加密账户备份'})],
    ['subscription',page.locator('.subscription-plan')],
    ['guest',page.getByRole('button',{name:'加入',exact:true})]
  ]) {
    await page.goto('/#'+route);
    await expect(control).toBeVisible();
    const bounds=await control.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(320);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
});
