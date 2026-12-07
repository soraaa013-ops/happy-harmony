import { test, expect } from '@playwright/test';

test.use({viewport:{width:390,height:844}, reducedMotion:'reduce', locale:'zh-CN'});
const snap = {animations:'disabled',maxDiffPixelRatio:.002};
test('欢迎页与 Cloud 登录的分页、返回和视觉基线', async ({ page })=>{
  const failures=[];
  page.on('response',r=>{if(r.url().includes('/assets/start/')&&!r.ok()) failures.push(r.status());});
  await page.goto('/');
  await expect(page.locator('#start-computer')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#slide-dots button')).toHaveCount(4);
  await expect(page).toHaveScreenshot('welcome-computer.png',snap);
  await page.locator('#slide-dots button').nth(3).click();
  await expect(page.locator('#slide-title')).toHaveText('由你运行。由你改变。');
  await page.locator('#start-cloud').click();
  await expect(page.locator('#slide-dots button')).toHaveCount(5);
  await expect(page.locator('#start-continue')).toHaveText('登录 Happy Cloud');
  await page.locator('#start-continue').click();
  await expect(page.locator('.cloud-methods button')).toHaveCount(5);
  await expect(page).toHaveScreenshot('cloud-login.png',snap);
  await page.getByRole('button',{name:'使用邮箱继续'}).click();
  await expect(page.getByLabel('邮箱',{exact:true})).toBeFocused();
  await page.goBack();
  await expect(page.locator('.cloud-methods')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#welcome-screen')).toBeVisible();
  expect(failures).toEqual([]);
});

test('深色欢迎页、手机浏览器返回、设置与会话切换',async({page})=>{
  await page.emulateMedia({colorScheme:'dark'});
  await page.goto('/');
  await expect(page).toHaveScreenshot('welcome-dark.png',snap);
  await page.locator('#start-help').click();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('#start-help').click();
  await page.locator('#demo').click();
  await expect(page.locator('#sessions button')).toHaveCount(3);
  await page.locator('#sessions button').first().click();
  await expect(page.locator('#draft')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#classic-home')).toBeVisible();
  await page.locator('#tab-bar [data-go=settings]').click();
  await expect(page).toHaveScreenshot('settings-dark.png',snap);
  await page.locator('#profile-screen [data-go=device]').click();
  await expect(page.locator('[data-theme]')).toHaveValue('system');
  await page.locator('#shell-back').click();
  await expect(page.locator('#profile-screen')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('欢迎页自动翻页并尊重减少动态效果，横向手势可以换页',async({page})=>{
  await page.clock.install();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/');
  await page.clock.fastForward(8100);
  await expect(page.locator('#slide-title')).toHaveText('一个应用。所有代理。');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.fastForward(17000);
  await expect(page.locator('#slide-title')).toHaveText('一个应用。所有代理。');
  const stage=page.locator('.start-stage');
  await stage.dispatchEvent('pointerdown',{clientX:245,clientY:220});
  await stage.dispatchEvent('pointerup',{clientX:100,clientY:227});
  await expect(page.locator('#slide-title')).toHaveText('尽在掌中');
  await expect(page.locator('#start-art')).toHaveAttribute('src',/\.png$/);
});

test('鸿蒙返回在 WebView 无法修改 URL 时逐层回退',async({page})=>{
  await page.addInitScript(()=>{
    for(const name of ['pushState','replaceState']) history[name]=()=>{throw new DOMException('Unsupported','SecurityError');};
  });
  await page.goto('/');
  await page.locator('#start-help').click();
  await page.locator('#help-sheet [data-go=settings]').click();
  await page.locator('#profile-screen [data-go=device]').click();
  await page.evaluate(()=>window.happyGoBack());
  await expect(page.locator('#profile-screen')).toBeVisible();
  await page.evaluate(()=>window.happyGoBack());
  await expect(page.locator('#welcome-screen')).toBeVisible();
});

for (const viewport of [{width:320,height:568},{width:844,height:390},{width:1024,height:768}]) {
  test('欢迎页连接操作保持在视口内 '+viewport.width+'×'+viewport.height,async({page})=>{
    await page.setViewportSize(viewport);
    await page.goto('/');
    for(const mode of ['computer','cloud']) {
      await page.locator('#start-'+mode).click();
      const dots=page.locator('#slide-dots button');
      for(let index=0;index<await dots.count();index++) {
        await dots.nth(index).click();
        const rect=await page.locator('#start-continue').boundingBox();
        expect(rect.y+rect.height).toBeLessThanOrEqual(viewport.height+1);
        const stage=await page.locator('#slide-body').boundingBox();
        expect(stage.y+stage.height).toBeLessThan(rect.y);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      }
    }
  });
}

test('服务器扫码页沿用欢迎页布局，浏览器无相机桥时打开手动输入',async({page})=>{
  await page.goto('/');
  await page.locator('#start-continue').click();
  await expect(page.locator('.cli-command')).toHaveText('happy codex');
  await expect(page).toHaveScreenshot('computer-scan.png',snap);
  await page.locator('#scan-terminal').click();
  await expect(page.locator('#first-terminal')).toBeVisible();
  await expect(page.locator('#first-terminal')).toBeFocused();
  await expect(page.locator('#notice')).toContainText('粘贴');
});
