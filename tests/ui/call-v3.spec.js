import { test,expect } from '@playwright/test';
import { build } from 'esbuild';

test('v3 provider callbacks, device history, global call bar, focus and navigation',async ({ page }) => {
  // Use the production call controller with a local WebRTC provider substitute.
  const fixture=await build({stdin:{contents:`
    import {mountCallV3} from './client/src/call-v3.js';
    import {AccountCrypto} from './client/src/crypto.js';
    let focus=null;
    const session={id:'demo',active:true,metadata:{name:'Demo'}};
    const client={token:'fixture',crypto:new AccountCrypto(new Uint8Array(32).fill(9)),sessions:new Map([['demo',session]]),
      messages:async()=>[],prepareMessage:(id,text,meta)=>({id,text,meta}),sendPrepared:async m=>window.sent=m};
    const call=mountCallV3({getClient:()=>client,getFocus:()=>focus,goHome:()=>{focus=null},openSession:()=>{focus=session},
      startConversation:async options=>{
        window.callOptions=options;
        options.onMessage({source:'user',message:'only in voice history'});
        return {setMicMuted:on=>window.muted=on,sendContextualUpdate:()=>{},endSession:async()=>{}};
      }});
    call.update();
  `,resolveDir:process.cwd()},bundle:true,write:false,target:'es2020'});
  await page.route('**/v3-fixture',r=>r.fulfill({contentType:'text/html',body:'<div class="app"><header></header><section id="workspace"><div class="toolbar"></div></section></div><script src="/v3-fixture.js"></script>'}));
  await page.route('**/v3-fixture.js',r=>r.fulfill({contentType:'application/javascript',body:fixture.outputFiles[0].text}));
  await page.goto('/v3-fixture');
  await page.getByText('语音通话',{exact:true}).click();
  await page.getByRole('button',{name:'拨打语音电话'}).click();
  await expect(page.getByRole('status')).toContainText('v3 语音助手 ID');
  await page.locator('[data-call=agent]').fill('agent_fixture');
  await page.getByRole('button',{name:'拨打语音电话'}).click();
  await page.getByRole('button',{name:'静音麦克风'}).click();
  expect(await page.evaluate(()=>window.muted)).toBe(true);
  const result=await page.evaluate(async()=>{
    const t=window.callOptions.clientTools;
    const view=JSON.parse(window.callOptions.dynamicVariables.initialConversationContext).view;
    await t.navigate({to:'happy://conversation/s1',focusRevision:view.focus.focusRevision});
    return JSON.parse(await t.message({text:'test'}));
  });
  expect(result.status).toBe('queued');
  expect(await page.evaluate(()=>window.sent.id)).toBe('demo');
  await page.getByRole('button',{name:'结束通话'}).click();
  await page.getByRole('button',{name:'近期通话'}).click();
  await expect(page.locator('[data-call=history]')).toContainText('only in voice history');
  const store=await page.evaluate(()=>JSON.stringify(localStorage));
  expect(store).not.toContain('only in voice history');
  expect(store).toContain('hh-call-ledger');
});

test('Agent connection exposes task creation and authenticated agent send to v3 call',async ({page})=>{
  const fixture=await build({stdin:{contents:`
    import {mountAgentCall} from './client/src/agent-call.js';
    import {b64url} from './client/src/crypto.js';
    const sent=[];
    window.agentWrites=sent;
    const agent={credentials:{deviceToken:b64url(new Uint8Array(32).fill(4))},request:async(path,opt)=>{
      if(path==='/v0/tasks'){sent.push([path,opt.body]);return {task:{id:opt.body.id}}}
      if(path.endsWith('/bootstrap'))return {mode:{modelId:'test',providerId:'local',effort:'high'}};
      if(path.endsWith('/send')){sent.push([path,opt.body]);return {message:{id:opt.body.id}}}
      throw Error(path);
    }};
    const call=mountAgentCall(document.querySelector('#direct'),agent,item=>call.focus(item.id),()=>{},
      async config=>{window.callOptions=config;return {setMicMuted(){},sendContextualUpdate(){},endSession:async()=>{}};});
    call.update({tasks:[{id:'t0',name:'First',agent:{id:'a0',title:'Existing',canSendMessages:true}}]},
      {modes:[{modelId:'test',providerId:'local',name:'Test',efforts:['high'],defaultEffort:'high'}],defaults:{modelId:'test',providerId:'local'}});
  `,resolveDir:process.cwd()},bundle:true,write:false,target:'es2020'});
  await page.route('**/direct-call',r=>r.fulfill({contentType:'text/html',body:'<div class="app"><header></header><section id="direct"></section></div><script src="/direct-call.js"></script>'}));
  await page.route('**/direct-call.js',r=>r.fulfill({contentType:'application/javascript',body:fixture.outputFiles[0].text}));
  await page.goto('/direct-call');
  await page.getByText('语音通话',{exact:true}).click();
  await page.locator('[data-call=agent]').fill('agent_ownfixture');
  await page.getByRole('button',{name:'拨打语音电话'}).click();
  const r=await page.evaluate(async()=>{
    const input={to:'new-task:Verifier',text:'do work'};
    const t=window.callOptions.clientTools;
    const one=JSON.parse(await t.message(input)),again=JSON.parse(await t.message(input));
    return {one,again,rows:JSON.parse(await t.listConversations({})),writes:window.agentWrites};
  });
  expect(r.one).toEqual(r.again); expect(r.one.started).toBe('task');
  expect(r.rows.conversations).toHaveLength(2);
  expect(r.writes).toHaveLength(2);
  expect(r.writes[0][1].name).toBe('Verifier');
  expect(r.writes[1][1].mode.modelId).toBe('test');
  expect(r.writes[1][1].text).toBe('do work');
  await page.getByRole('button',{name:'结束通话'}).click();
});
