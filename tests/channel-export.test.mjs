import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {transformSync} from 'esbuild';

test('native file export stages privately, validates offsets and writes verified bytes through the picker',async t=>{
  const cacheDir=fs.mkdtempSync(path.join(tmpdir(),'channel-export-'));
  t.after(()=>fs.rmSync(cacheDir,{recursive:true,force:true}));
  const output=path.join(cacheDir,'saved');
  let picks=0,cancel=false;
  const fileIo={
    OpenMode:{READ_WRITE:fs.constants.O_RDWR,WRITE_ONLY:fs.constants.O_WRONLY,CREATE:fs.constants.O_CREAT,TRUNC:fs.constants.O_TRUNC},
    openSync:(path,mode)=>({fd:fs.openSync(path,mode)}),closeSync:fs.closeSync,unlinkSync:fs.unlinkSync,
    writeSync(fd,bytes,{offset}){return fs.writeSync(fd,Buffer.from(bytes),0,Math.min(2,bytes.byteLength),offset);},
    open:async name=>({fd:fs.openSync(name,'w')}),close:async file=>fs.closeSync(file.fd),
    async copyFile(from,to){fs.writeFileSync(to,fs.readFileSync(from));}
  };
  const picker={DocumentViewPicker:class {async save({newFileNames}){picks++;assert.deepEqual(newFileNames,['test.txt']);return cancel?[]:[output];}}};
  const util={Base64Helper:class{decodeSync(s){return Uint8Array.from(Buffer.from(s,'base64'));}}};
  const source=fs.readFileSync(new URL('../harmony/entry/src/main/ets/pages/ChannelFileExport.ets',import.meta.url),'utf8');
  const {code}=transformSync(source,{loader:'ts',format:'cjs'});
  const mod={};new Function('module','require',code)(mod,()=>({fileIo,picker,util}));
  const run=(method,fields={})=>mod.exports.channelFileExport.command({cacheDir},JSON.stringify({method,transfer:'abcdefgh12345678',...fields}));
  await assert.rejects(run('begin',{size:1,name:'../a'}));await run('begin',{size:5,name:'test.txt'});
  assert.deepEqual(fs.readdirSync(cacheDir),[]);await assert.rejects(run('begin',{size:0,name:'test.txt'}));
  await assert.rejects(run('write',{offset:1,content:'YQ=='}));await assert.rejects(run('finish'));assert.equal(picks,0);
  await run('write',{offset:0,content:Buffer.from('hello').toString('base64')});await run('finish');assert.equal(fs.readFileSync(output,'utf8'),'hello');
  await run('begin',{size:1,name:'test.txt'});await run('cancel');await assert.rejects(run('finish'));assert.equal(picks,1);
  cancel=true;await run('begin',{size:0,name:'test.txt'});await assert.rejects(run('finish'));assert.equal(picks,2);
  cancel=false;await run('begin',{size:0,name:'test.txt'});await run('finish');assert.equal(fs.statSync(output).size,0);
});
