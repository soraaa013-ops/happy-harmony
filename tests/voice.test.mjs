import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceGrant, voiceTools } from '../client/src/voice.js';

test('relay voice credentials and quota response',async () => {
  const grant = await voiceGrant({request:async(path,opts) => {
    assert.equal(path,'/v1/voice/conversations');
    assert.equal(opts.method,'POST');
    assert.match(opts.body.agentId,/^agent_/);
    return {allowed:true,conversationToken:'token',elevenUserId:'anon'};
  }});
  assert.deepEqual(grant,{conversationToken:'token',userId:'anon'});
  await assert.rejects(voiceGrant({request:async()=>({allowed:false,reason:'voice_hard_limit_reached'})}),/额度/);
});
test('voice tools use only the active call and selected sessions',async () => {
  const sent = [], replies = [];
  const client = {
    sessions:new Map([['s',{id:'s',agentState:{requests:{ask:{tool:'Write'}}}}],['else',{id:'else',agentState:{requests:{other:{}}}}]]),
    prepareMessage:(...args)=>args,sendPrepared:m=>sent.push(m),rpc:(...args)=>replies.push(args)
  };
  let open = true;
  const tools = voiceTools(client,()=>open,id=>id==='s',()=>({model:'m'}));
  assert.equal(await tools.sendMessageToSession({sessionId:'s',message:'hello'}),'sent');
  assert.deepEqual(sent,[['s','hello',{model:'m'}]]);
  assert.match(await tools.sendMessageToSession({sessionId:'else',message:'no'}),/error/);
  assert.equal(await tools.processPermissionRequest({requestId:'ask',decision:'deny'}),'done');
  assert.deepEqual(replies,[['s','permission',{id:'ask',approved:false,decision:'denied'}]]);
  assert.match(await tools.processPermissionRequest({requestId:'other',decision:'allow'}),/error/);
  open=false;
  assert.match(await tools.sendMessageToSession({sessionId:'s',message:'closed'}),/error/);
});
