import {test,expect} from '@playwright/test';
import {random,b64url} from '../../client/src/crypto.js';

test('访客管理仅向当前服务器的管理员 Bot 准备草稿，发送前不执行操作',async({page})=>{
  const server='https://guest-owner.example';
  await page.addInitScript(c=>{window.HarmonyRandom={loadAgent:()=>JSON.stringify(c)};},{name:'Test',origin:server,deviceToken:b64url(random(32))});
  const requests=[],writes=[];
  let allowed=true;
  const panel=page.locator('#agent-hub');
  await page.route(server+'/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    requests.push(path);if(req.method()!=='GET')writes.push(path);
    const json=path==='/v0/bootstrap/desktop'?{config:{defaults:{providerId:'codex',modelId:'demo'},providers:{codex:{models:[{id:'demo'}]}}},bots:[
      {id:'admin',isAdmin:true,systemKey:'chief_of_staff',name:'Chief',agent:{id:'admin-agent',title:'Admin chat'}},
      {id:'target',isAdmin:false,name:'Guest bot',agent:{id:'target-agent',title:'Bot chat'}}
    ]}:path==='/v0/permissions'?{owner:allowed,granted:['content.write']}:
    path.endsWith('/bootstrap')?{agent:{id:'admin-agent'},draft:{value:{text:'Earlier draft'}}}:
    path.endsWith('/messages')?{runs:[]}:path.endsWith('/question')?{question:null}:{};
    return route.fulfill({json});
  });
  await page.goto('/#agent');
  await panel.getByRole('button',{name:'服务器设置'}).click();
  const title=panel.getByText('管理 Bot 的访客邀请',{exact:true});await title.click();
  await panel.getByLabel('访客权限').selectOption('chat');
  await panel.getByLabel('最多参与人数').fill('3');
  await panel.getByRole('button',{name:'在管理员会话中准备请求'}).click();
  const draft=panel.getByLabel('消息',{exact:true});
  await expect(draft).toHaveValue(/Earlier draft\n\n.*Bot ID "target".*最多 3 人/);
  expect(requests.some(p=>p.includes('/admin-agent/bootstrap'))).toBeTruthy();
  expect(writes).toEqual([]);
  await panel.getByRole('button',{name:'返回上一级'}).click();
  await panel.getByLabel('访客操作').selectOption('revoke');
  await panel.getByLabel('待撤销邀请的管理编号').fill('invite-123');
  await panel.getByRole('button',{name:'在管理员会话中准备请求'}).click();
  await expect(draft).toHaveValue(/撤销管理编号 "invite-123"/);
  await panel.getByRole('button',{name:'返回上一级'}).click();
  await title.click();allowed=false;await title.click();
  await expect(panel.getByText('当前账户没有所有者管理权限')).toBeVisible();
  await expect(panel.getByRole('button',{name:'在管理员会话中准备请求'})).toHaveCount(0);
  expect(writes).toEqual([]);
});
