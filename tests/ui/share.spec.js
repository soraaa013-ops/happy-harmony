import {test,expect} from '@playwright/test';
test('系统分享由用户添加到所选会话的草稿',async({page})=>{
  await page.addInitScript(()=>{
    let shared=JSON.stringify({text:'shared from another app'});
    window.HarmonyRandom={takeShare(){const result=shared;shared='';return result;}};
  });
  await page.goto('/');
  await expect(page.locator('#incoming-share')).toContainText('已收到系统分享');
  await page.locator('#start-help').click(); await page.locator('#demo').click();
  await page.getByRole('button',{name:/鸿蒙客户端 · 首次连接/}).click();
  await page.locator('#draft').fill('现有草稿');
  await page.getByRole('button',{name:'添加分享内容'}).click();
  await expect(page.locator('#draft')).toHaveValue('现有草稿\nshared from another app');
  await expect(page.locator('#incoming-share')).toBeHidden();
  await expect(page.locator('#messages')).not.toContainText('shared from another app');
});

test('语言切换后使用所选语言的扫码入口',async({page})=>{
  await page.goto('/#device');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByLabel('应用语言 / Language').selectOption('ja');
  await expect(page.locator('html')).toHaveAttribute('lang','ja');
  await expect(page.locator('#scan-terminal')).not.toHaveText('扫描服务器二维码');
  await expect(page.locator('#demo span')).toHaveText('オフラインデモを試す →');
});

test('系统打开的终端链接需要确认，忽略后不向 relay 授权',async({page})=>{
  const requests=[];page.on('request',req=>{if(req.url().includes('/v1/auth')) requests.push(req.url());});
  await page.addInitScript(()=>{let link='happy://terminal?AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    window.HarmonyRandom={takeLaunchLink:()=>{const result=link;link='';return result;}};});
  await page.goto('/');
  await expect(page.locator('#launch-link')).toBeVisible();
  await page.getByRole('button',{name:'忽略',exact:true}).click();
  await expect(page.locator('#launch-link')).toBeHidden();
  expect(requests).toEqual([]);
});
