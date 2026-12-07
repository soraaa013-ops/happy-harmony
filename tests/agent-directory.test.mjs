import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentDirectory} from '../client/src/agent-directory.js';

test('legacy v1, v2 and team credentials migrate and a closed connection stays closed',async()=>{
  for(const old of [{address:'tailcat-data',port:5544,deviceToken:'test'}, {origin:'https://one.example',deviceToken:'test'},
                    {origin:'https://team.example',oauth:{accessToken:'test'}}]) {
    let stored=old;
    const store={load:()=>stored,save:v=>{stored=structuredClone(v);return true;},clear:()=>{stored=null;return true;}};
    const first=new AgentDirectory(store);await first.ready;
    const id=stored.active;
    assert.equal(stored.version,1);assert.equal(first.entry().credentials.origin,old.origin);
    if(old.oauth)assert.match(first.entry().credentials.historyKey,/^[a-zA-Z0-9_-]{43}$/);
    await first.select(null);
    const restarted=new AgentDirectory(store);await restarted.ready;
    assert.equal(restarted.state.active,null);
    await restarted.select(id);
    assert.deepEqual(restarted.entry().credentials,first.entry(id).credentials);
    await restarted.remove(e=>e.id===id);assert.equal(stored,null);
  }
});

test('server switch and forget are serialized against an old credential refresh and storage errors',async()=>{
  let persisted, writable=true;
  const dir=new AgentDirectory({save:async v=>{await Promise.resolve();if(!writable)return false;persisted=structuredClone(v);return true;},clear:()=>true});
  const credentials={origin:'https://team.example',memberId:'alice',oauth:{accessToken:'old'}};
  const a=(await dir.add(credentials)).entry;
  const b=(await dir.add({...credentials,memberId:'bob'})).entry;
  assert.equal(persisted.entries.length,2);assert.notEqual(a.credentials.historyKey,b.credentials.historyKey);
  await Promise.all([dir.select(a.id),dir.update(b.id,{...credentials,oauth:{accessToken:'wrong'}})]);
  assert.equal(dir.entry(b.id).credentials.memberId,'bob');
  assert.equal(dir.entry(b.id).credentials.oauth.accessToken,'old');
  const next=(await dir.add({...credentials,oauth:{accessToken:'rotated'}})).entry;
  assert.equal(next.id,a.id);assert.equal(next.credentials.historyKey,a.credentials.historyKey);
  writable=false;
  await assert.rejects(dir.remove(e=>e.id===a.id),/未能移除/);
  assert.equal(dir.entry().id,a.id);
  writable=true;
  await dir.remove(e=>e.id===a.id);
  await dir.update(a.id,credentials);
  assert.equal(dir.state.active,null);assert.equal(persisted.entries.length,1);
});
