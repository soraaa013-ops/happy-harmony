import test from 'node:test';
import assert from 'node:assert/strict';
import {botPatch,updateBot} from '../client/src/bot-settings.js';
import {cloudCustom} from '../client/src/cloud-providers.js';

test('bot edits validate UTF-8 limits and retry only changed fields on a fresh bot version',async()=>{
  const previous={name:'First',instructions:'original',version:'v1'},calls=[];
  assert.deepEqual(botPatch(previous,' First ','new'),{instructions:'new'});
  assert.throws(()=>botPatch(previous,'',''));
  assert.throws(()=>botPatch(previous,'a','汉'.repeat(11000)));
  const client={request:async(path,options)=>{
    if(!options)return {bot:{...previous,version:'v2',name:'External rename'}};
    calls.push(options);
    if(calls.length===1)throw Object.assign(Error(),{status:409});
    return {bot:{id:'1',name:'External rename',instructions:'new',version:'v3'}};
  }};
  const result=await updateBot(client,'/v0/bots/1',previous,'','PATCH',{instructions:'new',mutationId:'repeat'},()=>true);
  assert.equal(result.name,'External rename');assert.deepEqual(calls.map(c=>c.headers['If-Match']),['v1','v2']);
  assert.equal(calls[0].body,calls[1].body);
});
test('custom cloud definitions require a valid HTTPS endpoint and deduplicate models',()=>{
  const raw=cloudCustom('test','my-api','https://example.org/api','one,two one','fixture');
  assert.deepEqual(raw.models,[{id:'one'},{id:'two'}]);assert.equal(raw.protocol,'openai_responses');
  assert.throws(()=>cloudCustom('test','a','https://example.org','x','fixture'));
  assert.throws(()=>cloudCustom('test','my-api','https://user:pass@example.org/','x','fixture'));
});
