import { test, expect } from '@playwright/test';
import nacl from 'tweetnacl';
import { b64, b64url, unb64, openBox, AccountCrypto } from '../../client/src/crypto.js';

test('首次扫码关联、冷启动恢复同一账户、备份及退出', async ({ page }) => {
  const relay = 'https://relay.example.org';
  const terminal = nacl.box.keyPair();
  const url = 'happy://terminal?' + b64url(terminal.publicKey);
  const logins = [], approvals = [];
  await page.addInitScript(url => {
    window.HarmonyRandom = {
      scanTerminal() { window.dispatchEvent(new CustomEvent('harmony-scan', { detail: { url } })); },
      loadServer() { return sessionStorage.getItem('test-server') || ''; },
      loadAccount(server) { return this.loadServer() === server ? sessionStorage.getItem('test-key') : ''; },
      saveAccount(server, key) {
        sessionStorage.setItem('test-server', server);
        sessionStorage.setItem('test-key', key);
        return true;
      },
      clearAccount() { sessionStorage.clear(); return true; }
    };
  }, url);
  await page.route(relay + '/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const headers = { 'access-control-allow-origin': '*' };
    if (path === '/v1/auth') {
      const challenge = route.request().postDataJSON();
      expect(nacl.sign.detached.verify(unb64(challenge.challenge), unb64(challenge.signature), unb64(challenge.publicKey))).toBeTruthy();
      logins.push(challenge.publicKey);
      return route.fulfill({ headers, json: { token: 'test' } });
    }
    expect(route.request().headers().authorization).toBe('Bearer test');
    if (path === '/v1/auth/request/status') {
      expect(new URL(route.request().url()).searchParams.get('publicKey')).toBe(b64(terminal.publicKey));
      return route.fulfill({ headers, json: { status: 'pending', supportsV2: true } });
    }
    if (path === '/v1/auth/response') {
      approvals.push(route.request().postDataJSON());
      return route.fulfill({ headers, json: { success: true } });
    }
    if (path === '/v1/account/settings') return route.fulfill({ headers, json: { settings: null, settingsVersion: 0 } });
    if (path === '/v1/account/settings') return route.fulfill({ headers, json: {settings: null, settingsVersion: 0} });
    expect(path).toBe('/v2/sessions');
    return route.fulfill({ headers, json: { sessions: [], hasNext: false } });
  });
  await page.routeWebSocket('wss://relay.example.org/**', () => {});
  await page.goto('/'); await page.locator('#start-continue').click();
  await page.locator('#setup-more').click(); await page.locator('#server').fill(relay);
  await page.locator('.connection-form [data-go=computer]').click();
  await page.locator('#scan-terminal').click();
  await expect(page.locator('#notice')).toContainText('终端关联成功');
  await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#profile-screen [data-go=backup]').click();
  await page.locator('#show-backup').click();
  const backup = unb64(await page.locator('#backup-secret').innerText());
  expect(logins).toEqual([b64(nacl.sign.keyPair.fromSeed(backup).publicKey)]);
  expect(approvals).toHaveLength(1);
  const payload = openBox(unb64(approvals[0].response), terminal.secretKey);
  expect(payload[0]).toBe(0);
  expect(payload.slice(1)).toEqual(new AccountCrypto(backup).content.publicKey);

  await page.reload();
  await expect(page.locator('#workspace')).toBeVisible();
  expect(logins).toEqual([logins[0], logins[0]]);
  await expect(page.locator('#backup-secret')).toBeHidden();
  await page.locator('#tab-bar [data-go=settings]').click(); await page.locator('#logout').click();
  await page.reload();
  await expect(page.locator('#welcome-screen')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('无效或取消的二维码保持登录页，不向后端发出授权请求', async ({ page }) => {
  const requests = [];
  page.on('request', r => { if (r.url().startsWith('https:')) requests.push(r.url()); });
  await page.addInitScript(() => {
    window.HarmonyRandom = {
      scanTerminal() { window.dispatchEvent(new CustomEvent('harmony-scan', { detail: { error: '已取消扫码' } })); }
    };
  });
  await page.goto('/'); await page.locator('#start-continue').click();
  await page.locator('#scan-terminal').click();
  await expect(page.locator('#notice')).toContainText('已取消扫码');
  await page.locator('#setup-more').click(); await page.locator('#manual-terminal summary').click();
  await page.locator('#first-terminal').fill('https://example.org');
  await page.locator('#connect-terminal').click();
  await expect(page.locator('#notice')).toContainText('Happy CLI');
  await expect(page.locator('[data-screen=connection]')).toBeVisible();
  expect(requests).toEqual([]);
});

test('过期终端码留在配对页，重扫复用已安全保存的身份',async({page})=>{
  const key=nacl.box.keyPair(), identities=[];
  await page.addInitScript(url=>{
    let stored;
    window.HarmonyRandom={
      loadServer:()=>'', loadAccount:()=>stored?.secret || '',
      saveAccount:(server,secret)=>{stored={server,secret};return true;},
      scanTerminal:()=>window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{url}}))
    };
  },'happy://terminal?'+b64url(key.publicKey));
  let statusChecks=0, approvals=0;
  await page.route('https://api.cluster-fluster.com/**',route=>{
    const path=new URL(route.request().url()).pathname;
    let json;
    if(path==='/v1/auth') {identities.push(route.request().postDataJSON().publicKey);json={token:'test'};}
    else if(path==='/v1/auth/request/status') json={status:++statusChecks===1?'expired':'pending',supportsV2:true};
    else if(path==='/v1/auth/response') {approvals++;json={success:true};}
    else if(path==='/v1/account/settings') json={settings:null,settingsVersion:0};
    else json={sessions:[],hasNext:false};
    return route.fulfill({json});
  });
  await page.routeWebSocket('wss://api.cluster-fluster.com/**',()=>{});
  await page.goto('/#computer');
  await page.locator('#scan-terminal').click();
  await expect(page.locator('#notice')).toContainText('已失效');
  await expect(page.locator('#scan-terminal')).toBeVisible();
  await expect(page.locator('#workspace')).toBeHidden();
  expect(approvals).toBe(0);
  await page.locator('#scan-terminal').click();
  await expect(page.locator('#workspace')).toBeVisible();
  expect(approvals).toBe(1);
  expect(identities).toHaveLength(2);
  expect(identities[1]).toBe(identities[0]);
});

test('原生扫码通知丢失仍能取回结果并继续终端授权',async({page})=>{
  const key=nacl.box.keyPair(),url='happy://terminal?'+b64url(key.publicKey);
  let approvals=0;
  await page.addInitScript(url=>{
    let result;
    window.HarmonyRandom={
      scanTerminal(id){
        result={id,value:JSON.stringify({url})};
        return true;
      },
      takeScanResult(id){
        if(result?.id!==id)return '';
        const value=result.value;result=null;return value;
      },
      saveAccount:()=>true
    };
  },url);
  await page.route('https://api.cluster-fluster.com/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/v1/auth')return route.fulfill({json:{token:'scan-test'}});
    if(path==='/v1/auth/request/status')return route.fulfill({json:{status:'pending',supportsV2:true}});
    if(path==='/v1/auth/response'){approvals++;return route.fulfill({json:{success:true}});}
    if(path==='/v1/account/settings')return route.fulfill({json:{settings:null,settingsVersion:0}});
    return route.fulfill({json:{sessions:[],hasNext:false}});
  });
  await page.routeWebSocket('wss://api.cluster-fluster.com/**',()=>{});
  await page.goto('/');await page.locator('#start-scan').click();
  await expect(page.locator('#workspace')).toBeVisible();
  expect(approvals).toBe(1);
});

test('扫码等待超时能再次打开；旧结果不能完成新一轮扫码',async({page})=>{
  await page.clock.install();
  await page.addInitScript(()=>{
    let active;
    window.scanIds=[];window.scanValues={};
    window.HarmonyRandom={
      scanTerminal(id){
        if(active)return false;
        active=id;window.scanIds.push(id);return true;
      },
      abandonScan(id){if(id===active)active=null;},
      takeScanResult(id){
        const result=window.scanValues[id] || '';delete window.scanValues[id];return result;
      }
    };
  });
  await page.goto('/');await page.locator('#start-scan').click();
  await page.clock.fastForward(301000);
  await expect(page.locator('#notice')).toHaveText('请求失败，请重试。');
  await page.locator('#scan-terminal').click();
  const ids=await page.evaluate(()=>{
    const [old,current]=window.scanIds;
    window.scanValues[old]=JSON.stringify({url:'old'});
    window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{id:old}}));
    return [old,current];
  });
  expect(ids[0]).toMatch(/^[A-Za-z0-9_-]{16}$/);expect(ids[1]).not.toBe(ids[0]);
  await expect(page.locator('#login')).toHaveJSProperty('inert',true);
  await page.evaluate(()=>{
    const id=window.scanIds[1];window.scanValues[id]=JSON.stringify({error:'已取消扫码'});
    window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{id}}));
  });
  await expect(page.locator('#notice')).toHaveText('已取消扫码');
  await expect(page.locator('#login')).toHaveJSProperty('inert',false);
});
