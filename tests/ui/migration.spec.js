import { test,expect } from '@playwright/test';
import nacl from 'tweetnacl';
import { b64,random } from '../../client/src/crypto.js';
import { exportBackup,importBackup } from '../../client/src/migration-backup.js';

test('迁移入口验证备份来源后登录原账户，可再次导出，并支持旧手机授权',async({page})=>{
  const server='https://migration.example',secret=random(32),password='two phones and a river';
  const backup=await exportBackup(server,secret,password);
  await page.addInitScript(()=>{
    window.HarmonyRandom={
      saveFile(name,content){window.__exported={name,content};window.dispatchEvent(new CustomEvent('harmony-save',{detail:{}}));}
    };
  });
  await page.routeWebSocket('wss://migration.example/**',()=>{});
  let challenge;
  await page.route(server+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(path==='/v1/auth') {
      challenge=req.postDataJSON();
      return route.fulfill({json:{token:'demo'}});
    }
    if(path==='/v1/auth/account/request')return route.fulfill({json:{state:'requested'}});
    if(path==='/v1/account/settings')return route.fulfill({json:{settings:null,settingsVersion:0}});
    return route.fulfill({json:{sessions:[],hasNext:false}});
  });
  await page.goto('/#migration');
  const hub=page.locator('#migration');

  await hub.getByLabel('旧手机使用的 Happy 后端').fill(server);
  await hub.getByRole('button',{name:'用旧手机授权'}).click();
  await expect(page.locator('#pair-url')).toContainText('happy:///account?');
  await page.locator('#cancel-pair').click(); await page.locator('#shell-back').click();
  await hub.getByLabel('Happy Harmony 加密账户备份').setInputFiles({name:'old.happybackup',mimeType:'application/octet-stream',buffer:Buffer.from(backup)});
  await hub.getByLabel('已有备份口令').fill(password);
  page.once('dialog',async d=>{expect(d.message()).toContain(server);await d.accept();});
  await hub.getByRole('button',{name:'导入加密账户备份'}).click();
  await expect(page.locator('#badge')).toHaveText('真实后端');
  await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#profile-screen [data-go=migration]').click();
  expect(challenge.publicKey).toBe(b64(nacl.sign.keyPair.fromSeed(secret).publicKey));
  await hub.getByLabel('新备份口令（至少 12 个字符）',{exact:true}).fill(password);
  await hub.getByLabel('再次输入新备份口令').fill(password);
  await hub.getByRole('button',{name:'导出加密账户备份'}).click();
  await expect(hub.getByRole('status')).toHaveText('已保存加密备份');
  const out=await page.evaluate(()=>window.__exported);
  expect(out.name.endsWith('.happybackup')).toBe(true);
  expect(await importBackup(Buffer.from(out.content,'base64').toString(),password)).toEqual({server,secret});
  const legacy='happy://terminal?'+'A'.repeat(43);
  await hub.getByLabel('桌面移动访问配对链接').fill(legacy);
  page.once('dialog',async d=>{expect(d.message()).toContain('经典 Happy');await d.dismiss();});
  await hub.getByRole('button',{name:'使用桌面配对链接'}).click();
  await expect(hub.getByLabel('桌面移动访问配对链接')).toBeEmpty();
});
