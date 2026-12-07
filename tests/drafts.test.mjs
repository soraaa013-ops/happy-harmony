import test from 'node:test';
import assert from 'node:assert/strict';
import {draftsFor} from '../client/src/drafts.js';
import {AccountCrypto,random} from '../client/src/crypto.js';

test('草稿和待发编号加密保存，逐会话恢复、按账号清除',()=>{
  const map=new Map(), storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k),removeItem:k=>map.delete(k),key:i=>[...map.keys()][i],get length(){return map.size;}};
  const a={server:'https://relay.example',crypto:new AccountCrypto(random(32))};
  const b={...a,crypto:new AccountCrypto(random(32))};
  const first=draftsFor(a,storage),second=draftsFor(b,storage);
  first.put('s','private draft text',{id:'id-1'});
  second.put('s','other',null);
  assert.equal([...map.values()].some(v=>v.includes('private draft text')),false);
  assert.deepEqual(draftsFor(a,storage).get('s'),{text:'private draft text',pending:{id:'id-1'}});
  first.clear();assert.equal(first.get('s'),null);
  assert.equal(second.get('s').text,'other');
});
