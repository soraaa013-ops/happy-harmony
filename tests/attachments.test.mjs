import assert from 'node:assert/strict';
import test from 'node:test';
import { preparePicture, readPicture, fileEvent } from '../client/src/attachments.js';
import { AccountCrypto, random } from '../client/src/crypto.js';

for (const key of [null, random(32)]) {
  test('附件加密、消息和异域下载 ' + (key ? 'dataKey' : 'legacy'), async () => {
    let encrypted, uploadTicket;
    const client = {
      server:'https://relay.example', token:'local-token', crypto:new AccountCrypto(random(32)),
      session: () => ({ active:true, key }),
      request: async (url, {body}) => {
        if (url.endsWith('request-upload')) {
          uploadTicket = body;
          return {ref:'image',uploadUrl:'https://relay.example/blob',method:'PUT'};
        }
        return {downloadUrl:'https://store.example/temporary'};
      },
      fetcher: async (url, opts) => {
        if (opts.method === 'PUT') {
          assert.equal(opts.headers.Authorization, 'Bearer local-token');
          encrypted = opts.body; return new Response(null, {status:201});
        }
        assert.equal(opts.headers.Authorization, undefined);
        return new Response(encrypted);
      }
    };
    const file = new File([Uint8Array.of(1,2,3)], 'a.png', {type:'image/png'});
    const message = await preparePicture(client,'s',file);
    assert.equal(uploadTicket.size,43);
    const ev = fileEvent(client.crypto.decrypt(message.content,key));
    assert.equal(ev.name, file.name);
    assert.deepEqual(new Uint8Array(await (await readPicture(client,'s',ev)).arrayBuffer()), Uint8Array.of(1,2,3));
    encrypted[30] ^= 1;
    await assert.rejects(readPicture(client,'s',ev), /校验失败/);
  });
}

const maxBytes=10*1024*1024;
const signed='https://storage.example/image?Expires=123&Signature=opaque%2Bvalue';
function fixture(fetcher) {
  return {
    server:'https://relay.example',token:'private',crypto:new AccountCrypto(random(32)),
    session:()=>({active:true,key:null}),
    request:async url=>url.endsWith('request-upload')?
      {ref:'picture',method:'POST',uploadUrl:signed,formFields:{policy:'signed-policy'}}:{downloadUrl:signed},
    fetcher
  };
}

test('无长度或长度报小的流超过 10 MiB 时立即取消读取',async()=>{
  for(const headers of [{},{'Content-Length':'1'}]) {
    let pulls=0, canceled=false;
    const chunk=new Uint8Array(1024*1024);
    const c=fixture(async()=>new Response(new ReadableStream({
      pull(controller){pulls++;controller.enqueue(chunk);},
      cancel(){canceled=true;}
    },{highWaterMark:0}),{headers}));
    await assert.rejects(readPicture(c,'s',{ref:'pic'}),/附件过大/);
    assert.equal(canceled,true);assert.equal(pulls,11);
  }
  let canceled=false,reads=0;
  const oversized=fixture(async()=>new Response(new ReadableStream({
    pull(){reads++;},cancel(){canceled=true;}
  },{highWaterMark:0}),{headers:{'Content-Length':String(maxBytes+1)}}));
  await assert.rejects(readPicture(oversized,'s',{ref:'pic'}),/附件过大/);
  assert.equal(canceled,true);assert.equal(reads,0);
});

test('签名表单上传和无长度分段下载支持恰好 10 MiB 密文，下载中断后可重试',async()=>{
  let encrypted,fail=true,tickets=0;
  const client=fixture(async(url,options)=>{
    assert.equal(url,signed);
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,undefined);
    if(options.method==='POST') {
      assert.equal(options.headers['Content-Type'],undefined);
      assert.equal(options.body.get('policy'),'signed-policy');
      encrypted=new Uint8Array(await options.body.get('file').arrayBuffer());
      assert.equal(encrypted.length,maxBytes);return new Response(null,{status:204});
    }
    tickets++;
    let offset=0;
    return new Response(new ReadableStream({pull(controller) {
      if(fail && offset){fail=false;controller.error(Error('stream interrupted'));return;}
      if(offset>=encrypted.length){controller.close();return;}
      const end=Math.min(offset+256*1024,encrypted.length);
      controller.enqueue(encrypted.subarray(offset,end));offset=end;
    }}));
  });
  const plain=new Uint8Array(maxBytes-40);plain[0]=43;plain[plain.length-1]=12;
  const msg=await preparePicture(client,'s',new File([plain],'x.png',{type:'image/png'}));
  const ev=fileEvent(client.crypto.decrypt(msg.content,null));
  await assert.rejects(readPicture(client,'s',ev),/stream interrupted/);
  const result=await readPicture(client,'s',ev);
  assert.equal(tickets,2);assert.equal(result.type,'image/png');assert.equal(result.size,maxBytes-40);
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()),plain);
});

test('上传和响应体读取均受总超时限制，调用方中止会取消未完成的读取',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const operation of ['upload','download','abort']) {
    let ready,stopped=false;
    const began=new Promise(resolve=>{ready=resolve;});
    const c=fixture(async(_url,{signal})=>{
      if(operation==='upload')return new Promise((_,reject)=>{
        signal.addEventListener('abort',()=>{stopped=true;reject(Error('aborted'));},{once:true});ready();
      });
      return new Response(new ReadableStream({
        pull(){ready();},cancel(){stopped=true;}
      },{highWaterMark:0}));
    });
    const action=new AbortController();
    const pending=operation==='upload'?
      preparePicture(c,'s',new File(['x'],'x.png',{type:'image/png'}),action.signal):
      readPicture(c,'s',{ref:'image'},action.signal);
    await began;
    if(operation==='abort')action.abort();else t.mock.timers.tick(120001);
    await assert.rejects(pending,operation==='abort'?/取消/:/超时/);
    assert.equal(stopped,true);
  }
});

test('取消等待签名地址的传输后，即使服务器晚到也不会开始上传',async()=>{
  const c=fixture(()=>assert.fail('started transfer after cancellation'));
  let started,finish;
  const ready=new Promise(resolve=>{started=resolve;});
  c.request=async(_url,options)=>new Promise(resolve=>{finish=resolve;started(options.signal);});
  const controller=new AbortController();
  const pending=preparePicture(c,'s',new File(['a'],'a.png',{type:'image/png'}),controller.signal);
  const signal=await ready;
  controller.abort();await assert.rejects(pending,/取消/);assert.equal(signal.aborted,true);
  finish({ref:'x',uploadUrl:signed,method:'PUT'});
  await Promise.resolve();
});
