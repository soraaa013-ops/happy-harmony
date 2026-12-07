import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callTools } from '../client/src/call-tools.js';
import { usageTime } from '../client/src/call-v3.js';

test('rolling allowance includes the overlap and preserves spans ahead of a rolled-back clock',()=>{
  const day = 86400000, now = 40*day;
  assert.equal(usageTime([[day,2*day],[9*day,11*day],[now+1000,now+4000]],now),day+3000);
});
test('v3 directory, turns, stable refs, focus checks, message deduplication and ended-call refusal',async()=>{
  let valid=true, focus=null;
  const s = {id:'id',active:true,metadata:{name:'Test',path:'/demo'},updatedAt:Date.now(),agentState:{}};
  const rows = [{seq:1,record:{role:'user',content:{type:'text',text:'hello'}}},
    {seq:2,record:{role:'session',content:{role:'agent',ev:{t:'text',text:'hi'}}}},
    {seq:3,record:{role:'session',content:{role:'agent',ev:{t:'tool-call-start',name:'hidden'}}}}];
  const sent = [];
  const c = {messages: async()=> rows,prepareMessage:(id,text,options)=>({id,text,options}),sendPrepared:async m=>sent.push(m)};
  const tk = callTools({client:c,getSessions:()=>[s],getFocus:()=>focus,openSession:async()=>{focus=s},goHome:async()=>{focus=null},isCurrent:()=>valid});
  async function tool(name, input) { return JSON.parse(await tk.tools[name](input)); }
  assert.equal((await tool('listConversations',{query:'tes'})).conversations[0].ref,'s1');
  assert.deepEqual((await tool('readConversation',{ref:'s1'})).turns,[{ref:'t:1',ended:true,user:'hello',assistant:'hi'}]);
  assert.equal((await tool('navigate',{to:'happy://conversation/s1',focusRevision:-99})).ok,false);
  const nav = await tool('navigate',{to:'happy://conversation/s1',focusRevision:tk.focus().focusRevision});
  assert.equal(nav.opened,true);
  assert.equal((await tool('message',{text:'new'})).status,'queued');
  assert.equal((await tool('message',{text:'new'})).status,'queued');
  assert.equal(sent.length,1);
  assert.equal(sent[0].options.source,'voice');
  s.agentState.requests = { req:{} };
  assert.equal((await tool('message',{text:'waiting'})).ok,false);
  await tool('navigate',{to:'happy://home',focusRevision:-1});
  assert.equal(tk.focus().ref,null);
  valid=false;
  assert.equal((await tool('listConversations',{})).reason,'Call ended.');
});
