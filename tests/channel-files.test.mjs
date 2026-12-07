import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {uploadChannelFile, writeChannelFile, validChannelFile} from '../client/src/channel-files.js';

const route='/v0/messaging/channels/test';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const meta=bytes=>({name:'hello.txt',kind:'document',mime:'text/plain',size:bytes.length,digest:digest(bytes)});
const active=()=>true;

test('channel upload resumes noncontiguous acknowledgments and uses the processed digest',async()=>{
  const b=Buffer.from('abcdefghij'),f=new File([b],'hello #.txt',{type:'text/plain'}),merged=meta('processed');
  const ranges=[];
  const client={async request(path,{method,headers,body}){
    assert.equal(path,route+'/uploads/'+digest(b)+'?name=hello%20%23.txt');assert.equal(method,'PUT');
    ranges.push(headers['Content-Range']);
    if(ranges.length===1)return {upload:{digest:digest(b),total:10,received:[[4,6],[0,1]]}};
    if(ranges.length===2){assert.equal(Buffer.from(body).toString(),'cd');return {upload:{digest:digest(b),total:10,received:[[0,6]]}};}
    assert.equal(Buffer.from(body).toString(),'hij');return {file:merged};
  }};
  assert.deepEqual(await uploadChannelFile(client,route,f,active),{digest:merged.digest,name:f.name});
  assert.deepEqual(ranges,['bytes */10','bytes 2-3/10','bytes 7-9/10']);
});

test('empty channel files, invalid held ranges, cancellation and size bounds',async()=>{
  const f=new File([],'empty'), file=meta('');
  assert.equal((await uploadChannelFile({request:async(_,o)=>{assert.equal(o.headers['Content-Range'],undefined);return {file};}},route,f,active)).digest,file.digest);
  await assert.rejects(uploadChannelFile({request:async()=>({upload:{digest:digest('x'),total:1,received:[[0,4]]}})},route,new File(['x'],'x'),active),/区间/);
  await assert.rejects(uploadChannelFile({},route,f,()=>false),/离开/);
  assert.equal(validChannelFile({...file,size:2**30+1}),false);
});

test('channel file export checks chunk boundaries and integrity before committing the sink',async()=>{
  const input=Buffer.alloc(1048583,103), file=meta(input),ranges=[];
  const client={async request(path,{headers}){
    assert.equal(path,route+'/files/'+file.digest);
    const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(headers.Range);
    ranges.push([+a,+b]);return input.subarray(+a,+b+1);
  }};
  function writer(){return {blocks:[],async write(bytes,offset){this.blocks.push({bytes,offset});},async close(){this.closed=true;},async abort(){this.aborted=true;}};}
  const sink=writer();await writeChannelFile(client,route,file,sink,active);
  assert.equal(sink.closed,true);assert.equal(sink.blocks[1].offset,1048576);
  assert.deepEqual(ranges,[[0,1048575],[1048576,input.length-1]]);
  assert.deepEqual(Buffer.concat(sink.blocks.map(x=>x.bytes)),input);
  for(const [bad,enabled] of [[input.subarray(1),active],[Buffer.alloc(input.length),active],[input,()=>false]]){
    const rejected=writer();await assert.rejects(writeChannelFile({request:async()=>bad.subarray(0,1048576)},route,file,rejected,enabled));
    assert.equal(rejected.closed,undefined);assert.equal(rejected.aborted,true);
  }
  const corrupt=writer();await assert.rejects(writeChannelFile({request:async()=>Buffer.from('abc')},route,meta('bad'),corrupt,active),/校验/);assert.equal(corrupt.aborted,true);
  const empty=writer();await writeChannelFile({},route,meta(''),empty,active);assert.equal(empty.closed,true);
});

test('a lost upload acknowledgement re-probes without retransmitting accepted bytes',async()=>{
  const f=new File(['accepted'],'note'),metaFile=meta('accepted');
  let count=0;
  const client={async request(_,options){
    count++;
    if(count===1)return {upload:{total:f.size,digest:metaFile.digest,received:[]}};
    if(count===2)throw TypeError('disconnected');
    assert.equal(options.headers['Content-Range'],'bytes */8');
    return {file:metaFile};
  }};
  assert.deepEqual(await uploadChannelFile(client,route,f,active),{digest:metaFile.digest,name:'note'});
  assert.equal(count,3);
});
