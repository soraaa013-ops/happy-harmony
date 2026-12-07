import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AgentClient} from '../client/src/agent-connection.js';
import {TeamClient} from '../client/src/team-auth.js';
import {CloudAccount} from '../client/src/cloud-account.js';
import {HappyClient} from '../client/src/happy-client.js';
import {random,b64url} from '../client/src/crypto.js';

test('server changes discard late responses from the old Agent, team and cloud account',async()=>{
  for(const type of ['agent','team','cloud']){
    let complete;
    const transport=()=>new Promise(done=>complete=done),origin='https://old.example';
    const client=type==='agent'?new AgentClient({origin,deviceToken:b64url(random(32))},transport):
      type==='team'?new TeamClient({origin,oauth:{accessToken:'example'}},{transport}):
      new CloudAccount({transport},{accessToken:'account',expiresAt:Date.now()+1000000});
    const request=client.request(type==='cloud'?'/v1/me':'/v0/health');
    if(type==='cloud')await client.logout();else client.disposed=true;
    complete({message:'old server data'});
    await assert.rejects(request,/已切换|已断开|已退出/);
  }
});
test('closing a classic account aborts pending network requests even if the transport ignores abort',async()=>{
  let complete,signal;
  const c=new HappyClient('https://old.example',{fetcher:async(_url,req)=>{
    signal=req.signal;return new Promise(done=>complete=done);
  }});
  c.token='old';const req=c.request('/v2/sessions');c.close();assert.equal(signal.aborted,true);
  complete({ok:true,json:async()=>({sessions:[]})});await assert.rejects(req,/已改变/);
});

test('调用者取消后即使传输返回数据也不会交付，后续请求仍可用',async()=>{
  let resolve;
  const c=new HappyClient('https://relay.example',{fetcher:()=>new Promise(done=>{resolve=done;})});
  const cancel=new AbortController();
  const request=c.request('/test',{signal:cancel.signal});
  cancel.abort();
  resolve({ok:true,json:async()=>({late:true})});
  await assert.rejects(request,/已取消/);
  assert.equal(c.requests.size,0);
  c.fetcher=async()=>({ok:true,json:async()=>({ok:true})});
  assert.deepEqual(await c.request('/test'),{ok:true});
  c.close();
});
