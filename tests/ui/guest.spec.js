import {test,expect} from '@playwright/test';

test('访客独立兑换邀请，重试复用 localId，退出后撤销访客身份',async({page})=>{
  const origin='https://app.happy.engineering', sent=[];
  let revoked=false;
  await page.route(origin+'/**',async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(path==='/v1/bot-invites/redeem'){
      expect(req.headers().authorization).toBeUndefined();
      return route.fulfill({json:{sessionId:'session',sessionToken:'guest-only',botName:'示例',expiresAt:Date.now()+60000}});
    }
    expect(req.headers().authorization).toBe('Bearer guest-only');
    if(path.endsWith('/block'))revoked=true;
    if(path.endsWith('/messages') && req.method()==='POST'){
      sent.push(req.postDataJSON());
      if(sent.length===1)return route.fulfill({status:503,json:{}});
    }
    return route.fulfill({json:{messages:[],status:'online'}});
  });
  await page.goto('/#guest');
  const hub=page.locator('#guest-hub');

  await hub.getByLabel('邀请链接').fill(origin+'/bot/invite/abcdefghijklmnop');
  await hub.getByLabel('访客名称').fill('测试');
  await hub.getByRole('button',{name:'加入',exact:true}).click();
  await hub.getByLabel('消息',{exact:true}).fill('你好');
  await hub.getByRole('button',{name:'发送',exact:true}).click();
  await hub.getByRole('button',{name:'重试发送'}).click();
  await expect(hub.getByLabel('消息',{exact:true})).toHaveValue('');
  expect(sent).toHaveLength(2);expect(sent[0]).toEqual(sent[1]);
  await hub.getByLabel('会话操作').click();
  page.once('dialog',d=>d.accept());
  await hub.getByRole('button',{name:'退出访客会话'}).click();
  await expect(hub.getByRole('status')).toHaveText('已退出');
  expect(revoked).toBeTruthy();
});

test('访客兑换响应丢失重启后复用首次身份，已失效访客不能继续发送',async({page})=>{
  await page.addInitScript(()=>{window.HarmonyRandom={
    saveGuest:v=>(sessionStorage.setItem('guest',v),true),loadGuest:()=>sessionStorage.getItem('guest'),clearGuest:()=>(sessionStorage.removeItem('guest'),true)
  };});
  const requests=[],origin='https://app.happy.engineering';
  await page.route(origin+'/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/redeem')){
      const body=route.request().postDataJSON();
      expect(body.redeemNonce).toMatch(/^[A-Za-z0-9_-]{43}$/);requests.push(body);
      if(requests.length===1)return route.abort('failed');
      return route.fulfill({json:{sessionId:'g',sessionToken:'guest',expiresAt:Date.now()+60000,botName:'Test'}});
    }
    if(route.request().method()==='POST')return route.fulfill({status:403,json:{code:'read_only',error:'read only'}});
    return route.fulfill({json:{messages:[],status:'online'}});
  });
  const hub=page.locator('#guest-hub');await page.goto('/#guest');
  await hub.getByLabel('邀请链接').fill(origin+'/bot/invite/abcdefghijklmnop');await hub.getByLabel('访客名称').fill('Alice');
  await hub.getByRole('button',{name:'加入',exact:true}).click();
  await expect(hub.getByRole('button',{name:'取消待恢复的加入请求'})).toBeVisible();
  await page.reload();
  await hub.getByLabel('消息',{exact:true}).fill('test');
  await hub.getByRole('button',{name:'发送',exact:true}).click();
  await expect(hub.getByRole('button',{name:'发送',exact:true})).toBeDisabled();
  expect(requests).toHaveLength(2);expect(requests[0]).toEqual(requests[1]);
});
