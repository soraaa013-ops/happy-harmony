import {fileURLToPath} from 'node:url';
import {test,expect} from '@playwright/test';
import {build} from 'esbuild';

test('首次启动和撤回同意都在加载账户和网络前停下，拒绝后仍可离线阅读',async({page})=>{
  const remote=[];
  page.on('request',r=>{if(r.url().startsWith('https:'))remote.push(r.url());});
  await page.addInitScript(()=>{
    window.__accountReads=0;
    window.__nativeEnabled=[];
    window.HarmonyRandom={eraseDeviceData(){},setDeviceUseAllowed(enabled){window.__nativeEnabled.push(enabled);},loadServer(){window.__accountReads++;return '';}};
  });
  await page.goto('/');
  const gate=page.locator('#privacy-start');
  await expect(gate).toBeVisible();
  await gate.getByRole('button',{name:'不同意，仅阅读离线说明'}).click();
  await expect(gate).toContainText('ElevenLabs');
  await expect(gate).toContainText('账户注销、查阅和删除');
  expect(await page.evaluate(()=>window.__accountReads)).toBe(0);
  expect(await page.evaluate(()=>window.__nativeEnabled.includes(true))).toBe(false);
  await expect(page.locator('#welcome-screen')).toBeHidden();
  await gate.getByRole('button',{name:'同意并使用'}).click();
  await expect(page.locator('#welcome-screen')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.__accountReads)).toBeGreaterThan(0);
  expect(await page.evaluate(()=>window.__nativeEnabled.at(-1))).toBe(true);
  await page.reload();
  await expect(page.locator('#welcome-screen')).toBeVisible();
  await page.locator('#start-help').click();
  await page.locator('#help-sheet [data-go=privacy]').click();
  await expect(page.locator('#privacy-content')).toContainText('访客');
  page.once('dialog',d=>d.accept());
  await page.getByRole('button',{name:'撤回同意',exact:true}).click();
  await expect(gate).toBeVisible();
  expect(await page.evaluate(()=>window.__accountReads)).toBe(0);
  expect(remote).toEqual([]);
});

test('清除浏览器预览数据需确认并只删除应用自己的记录',async({page})=>{
  await page.goto('/#privacy');
  await page.evaluate(()=>{
    localStorage.setItem('hh.draft.v1.example','test-draft');
    localStorage.setItem('hh-call-ledger','test-record');
    localStorage.setItem('hh-iap-restore','1');
    localStorage.setItem('hh.interface.language','en');
    localStorage.setItem('another.local.app','preserve');
  });
  const clear=page.getByRole('button',{name:'清除本机数据'});
  page.once('dialog',d=>d.dismiss());await clear.click();
  expect(await page.evaluate(()=>localStorage.getItem('hh.draft.v1.example'))).toBe('test-draft');
  page.once('dialog',d=>d.accept());await clear.click();
  await expect(page.locator('#welcome-screen')).toBeVisible();
  expect(await page.evaluate(()=>Object.keys(localStorage))).toEqual(['another.local.app']);
  expect(await page.evaluate(()=>sessionStorage.getItem('hh.privacy.erase'))).toBeNull();
});

test('鸿蒙清除失败可在隔离页面重试，重载不会自动再次清除',async({page})=>{
  await page.addInitScript(()=>{
    window.HarmonyRandom={
      eraseDeviceData(){sessionStorage.setItem('calls',String(Number(sessionStorage.getItem('calls')||0)+1));window.dispatchEvent(new Event('harmony-erase-failed'));},
      loadServer(){sessionStorage.setItem('auth-read','1');return '';}
    };
  });
  await page.goto('/');
  await page.getByRole('button',{name:'不同意，仅阅读离线说明'}).click();
  page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'清除本机数据'}).click();
  await expect(page.locator('#privacy-start [role=status]')).toContainText('尚未完成清除');
  expect(await page.evaluate(()=>sessionStorage.getItem('calls'))).toBe('1');
  await page.reload();
  await expect(page.getByRole('button',{name:'重新尝试清除'})).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem('calls'))).toBe('1');
  await page.getByRole('button',{name:'重新尝试清除'}).click();
  expect(await page.evaluate(()=>sessionStorage.getItem('calls'))).toBe('2');
  expect(await page.evaluate(()=>sessionStorage.getItem('auth-read'))).toBeNull();
});

test('离线许可支持失败后重试',async({page})=>{
  let requests=0;
  await page.route('**/licenses.js',r=>{requests++;
    if(requests===1) return r.abort();
    return r.fulfill({contentType:'application/javascript',body:'window.happyLicenseNotices="test license content";'});
  });
  await page.goto('/#settings');
  await page.locator('#profile-screen [data-go=privacy]').click();
  await page.getByText('开源许可',{exact:true}).click();
  await page.getByRole('button',{name:'重试读取开源许可'}).click();
  await expect(page.locator('.privacy-licenses pre')).toHaveText('test license content');
  expect(requests).toBe(2);
});

test('发行配置在浏览器也要求同意并展示对应的权利渠道，更换发行方后须重新同意',async({page})=>{
  async function compiled(operator) {
    const output=await build({
      entryPoints:['client/src/entry.js'],bundle:true,write:false,minify:true,platform:'browser',
      alias:{'lib0/webcrypto':fileURLToPath(new URL('../../client/src/document-random.js',import.meta.url))},
      define:{
        HAPPY_HARMONY_PUBLISHER_NAME:JSON.stringify(operator),
        HAPPY_HARMONY_APP_FILING_NUMBER:JSON.stringify('京ICP备00000000号-1A'),
        HAPPY_HARMONY_PRIVACY_URL:'"https://privacy.example.org/policy"',
        HAPPY_HARMONY_SUPPORT_URL:'"mailto:privacy@example.org"'
      }
    });
    return output.outputFiles[0].contents;
  }
  let script=await compiled('测试发行方 A');
  await page.route('**/app.js',route=>route.fulfill({contentType:'application/javascript',body:Buffer.from(script)}));
  await page.goto('/');
  const gate=page.locator('#privacy-start');
  await gate.locator('summary').click();
  await expect(gate).toContainText('测试发行方 A');
  await expect(gate.getByRole('link',{name:'工信部备案查询'})).toHaveAttribute('href','https://beian.miit.gov.cn/');
  await expect(gate.getByLabel('联系邮箱')).toHaveValue('privacy@example.org');
  const popup=page.waitForEvent('popup');
  await page.context().route('https://privacy.example.org/**',r=>r.fulfill({body:'test policy'}));
  await gate.getByRole('button',{name:'查看运营者隐私政策'}).click();
  const external=await popup;await external.waitForLoadState();
  expect(external.url()).toBe('https://privacy.example.org/policy');await external.close();
  await gate.getByRole('button',{name:'同意并使用'}).click();
  await expect(page.locator('#start-continue')).toBeVisible();
  await expect(page.locator('#welcome-screen .app-filing')).toContainText('京ICP备00000000号-1A');
  script=await compiled('测试发行方 B');
  await page.reload();
  await expect(gate).toBeVisible();
  await gate.locator('summary').click();await expect(gate).toContainText('测试发行方 B');
});

test('支持摘要只包含版本、平台、语言和网络状态',async({page})=>{
  await page.goto('/#settings');
  await page.locator('#profile-screen [data-go=privacy]').click();
  const language=await page.locator('html').getAttribute('lang');
  for (const online of [false,true]) {
    await page.evaluate(value=>Object.defineProperty(navigator,'onLine',{configurable:true,value}),online);
    await page.getByRole('button',{name:'复制诊断摘要'}).click();
    await expect(page.getByLabel('诊断摘要')).toHaveValue(
      ['Happy Harmony 0.4.3 (1000006)','客户端 浏览器','界面语言 '+language,online?'网络 在线':'网络 离线'].join('\n')
    );
  }
});
