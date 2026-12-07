import {test,expect} from '@playwright/test';
test('Mermaid 离线绘制，更新记录可从设备设置打开',async({page})=>{
  const remote=[];
  page.on('request',req=>{if(!req.url().startsWith('http://127.0.0.1:'))remote.push(req.url());});
  await page.goto('/diagram.html#'+encodeURIComponent('flowchart LR\n mobile[Phone] --> agent[Codex]'));
  await expect(page.locator('#result svg')).toBeVisible();
  await expect(page.locator('#result')).toContainText('Codex');
  expect(remote).toEqual([]);
  await page.goto('/#device');
  await page.getByText('Happy 官方更新记录',{exact:true}).click();
  await expect(page.locator('#device-settings h3').first()).toBeVisible();
});
