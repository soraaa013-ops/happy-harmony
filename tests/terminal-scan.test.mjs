import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {transformSync} from 'esbuild';

test('native scanner expires unresolved requests and ignores sheets returning after a retry',async()=>{
  const source=readFileSync(new URL('../harmony/entry/src/main/ets/pages/TerminalScan.ets',import.meta.url),'utf8');
  const {code}=transformSync(source,{loader:'ts',format:'cjs'});
  const timers=new Map(),calls=[],notifications=[];
  let now=0,index=0;
  const setTimer=(fn,delay)=>{timers.set(++index,{fn,at:now+delay});return index;};
  const mod={};
  new Function('module','Date','setTimeout','clearTimeout',code)(mod,{now:()=>now},setTimer,id=>timers.delete(id));
  const scanner=new mod.exports.TerminalScan(
    ()=>new Promise((resolve,reject)=>calls.push({resolve,reject})),
    id=>notifications.push(id)
  );
  const first='a'.repeat(16),second='b'.repeat(16);
  assert.equal(scanner.start(first),true);
  assert.equal(scanner.start(second),false);
  const firstTimer=[...timers.values()][0];
  now=firstTimer.at;firstTimer.fn();
  assert.equal(calls.length,1); // Expiry alone must never open another system sheet.
  assert.equal(scanner.start(second),true);
  calls[0].resolve('old code');await Promise.resolve();
  assert.deepEqual(notifications,[]);
  assert.equal(scanner.take(first),'');
  assert.equal(scanner.take(second),'');
  assert.equal(scanner.start(first),false);
  calls[1].resolve('new code');await Promise.resolve();
  assert.deepEqual(notifications,[second]);
  assert.deepEqual(JSON.parse(scanner.take(second)),{url:'new code',error:''});
  assert.equal(scanner.take(second),'');
  assert.equal(timers.size,0);

  assert.equal(scanner.start(first),true);
  now+=300001; // A suspended timer can run after the next foreground interaction.
  assert.equal(scanner.start(first),true);
  calls[2].reject({code:1000500002});await Promise.resolve();
  assert.equal(scanner.take(first),''); // Even identical external IDs have distinct native invocations.
  scanner.abandon(second);assert.equal(scanner.start(second),false);
  scanner.abandon(first);assert.equal(scanner.start(second),true);
  calls[3].resolve('abandoned');await Promise.resolve();
  calls[4].reject({code:1000500002});await Promise.resolve();
  assert.deepEqual(notifications,[second,second]);
  assert.deepEqual(JSON.parse(scanner.take(second)),{url:'',error:'已取消扫码'});
});
