import { test,expect } from '@playwright/test';
import { AccountCrypto,b64url } from '../../client/src/crypto.js';

test('长会话先读最近一页，历史搜索跨页，断线后从最后序号恢复',async({page})=>{
  const relay='https://history.example', key=new Uint8Array(32).fill(13), crypto=new AccountCrypto(key);
  const session={id:'work',active:true,metadata:crypto.encrypt({name:'开发会话',path:'/qa'},null)};
  const rows=Array.from({length:220},(_,i)=>({id:'m'+(i+1),seq:i+1,content:{t:'encrypted',
    c:crypto.encrypt({role:'agent',content:{text:i===0?'最早的发布记录':'进度 '+(i+1)}},null)}}));
  const backwards=[],forwards=[];
  let offline=false;
  await page.addInitScript(({relay,secret})=>{
    window.HarmonyRandom={loadServer:()=>relay,loadAccount:()=>secret,saveAccount:()=>true};
  },{relay,secret:b64url(key)});
  await page.routeWebSocket('wss://history.example/**',()=>{});
  await page.route(relay+'/**',route=>{
    const u=new URL(route.request().url());
    let json;
    switch(u.pathname) {
      case '/v1/auth':json={token:'fixture'};break;
      case '/v1/account/settings':json={settings:null,settingsVersion:0};break;
      case '/v2/sessions':
        if(offline)return route.fulfill({status:503,json:{}});
        json={sessions:[session]};break;
      case '/v3/sessions/work/messages':{
        const back=u.searchParams.has('before_seq');
        const seq=Number(u.searchParams.get(back?'before_seq':'after_seq'));
        (back?backwards:forwards).push(seq);
        const matches=rows.filter(m=>back?m.seq<seq:m.seq>seq);
        json={messages:back?matches.slice(-100).reverse():matches.slice(0,100),hasMore:matches.length>100};break;
      }
      default:json=[];break;
    }
    return route.fulfill({json});
  });
  await page.goto('/');
  await page.getByRole('button',{name:/开发会话/}).click();
  await expect(page.locator('#messages article')).toHaveCount(100);
  const replies=page.locator('#chat > [role=status]');
  await expect(replies).toBeEmpty();
  expect(backwards).toEqual([2147483647]);
  await expect(page.locator('#messages')).toContainText('进度 220');
  await page.getByRole('button',{name:'加载更早的消息'}).click();
  await expect(page.locator('#messages article')).toHaveCount(200);
  await page.locator('#classic-info').click();
  await page.locator('#message-filter').fill('最早的发布记录');
  await expect(page.locator('#messages article')).toHaveCount(1);
  await expect(page.locator('#messages')).toContainText('最早的发布记录');
  expect(backwards).toEqual([2147483647,121,21]);
  await expect(replies).toBeEmpty();
  await page.locator('#message-filter').fill('');
  await page.locator('#classic-dismiss').click();
  await page.locator('#draft').fill('保留本机草稿');
  offline=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.locator('#notice')).toContainText('同步中断');
  offline=false;
  rows.push({id:'m221',seq:221,content:{t:'encrypted',c:crypto.encrypt({role:'agent',content:{text:'恢复后收到'}},null)}});
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(page.locator('#messages')).toContainText('恢复后收到');
  await expect(replies).toHaveText('恢复后收到');
  await expect(page.locator('#draft')).toHaveValue('保留本机草稿');
  await expect(page.locator('#notice')).toBeHidden();
  expect(forwards).toContain(220);
});
