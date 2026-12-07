import {test,expect} from '@playwright/test';
import nacl from 'tweetnacl';
import {AccountCrypto,b64url,unb64} from '../../client/src/crypto.js';

test.use({viewport:{width:390,height:844},locale:'zh-CN'});
async function paired(page){
  const relay='https://delivery.example';
  const fixture={records:{a:[],b:[]},posts:[],reads:[],uploads:0,visible:()=>true};
  const scanUrl='happy://terminal?'+b64url(nacl.box.keyPair().publicKey);
  await page.addInitScript(url=>{
    window.HarmonyRandom={
      scanTerminal(){window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{url}}));},
      loadServer:()=>sessionStorage.getItem('qa-relay') || '',
      loadAccount:()=>sessionStorage.getItem('qa-key') || '',
      saveAccount(server,key){sessionStorage.setItem('qa-key',key);sessionStorage.setItem('qa-relay',server);return true;}
    };
  },scanUrl);
  await page.routeWebSocket('wss://delivery.example/**',()=>{});
  await page.route(relay+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const ok=json=>route.fulfill({json});
    if(path==='/v1/auth')return ok({token:'delivery-token'});
    expect(req.headers().authorization).toBe('Bearer delivery-token');
    if(path==='/v1/auth/request/status')return ok({status:'pending',supportsV2:true});
    if(path==='/v1/auth/response')return ok({success:true});
    if(path==='/v1/account/settings')return ok({settings:null,settingsVersion:0});
    if(path==='/v2/sessions'){
      if(!fixture.crypto)fixture.crypto=new AccountCrypto(unb64(await page.evaluate(()=>sessionStorage.getItem('qa-key'))));
      return ok({sessions:['a','b'].map(id=>({id,active:true,metadata:fixture.crypto.encrypt({name:id==='a'?'开发甲':'开发乙',flavor:'codex'},null)}))});
    }
    if(path.endsWith('/attachments/request-upload')){
      fixture.uploads++;
      return ok({ref:'qa-blob',uploadUrl:relay+'/uploads/qa-blob',method:'PUT'});
    }
    if(path==='/uploads/qa-blob'){await fixture.uploadGate;return route.fulfill({status:200,body:''});}
    const id=path.match(/^\/v3\/sessions\/([ab])\/messages$/)?.[1];
    if(!id)return ok([]);
    const rows=fixture.records[id];
    if(req.method()==='POST'){
      const parts=req.postDataJSON().messages;
      fixture.posts.push({id,parts});
      for(const part of parts){
        if(rows.some(r=>r.localId===part.localId))continue;
        rows.push({id:id+'-'+(rows.length+1),seq:rows.length+1,localId:part.localId,content:{t:'encrypted',c:part.content}});
      }
      const ack=parts.map(part=>rows.find(r=>r.localId===part.localId)).map(({id,seq,localId})=>({id,seq,localId}));
      return fixture.respond ? fixture.respond({id,route,ack,ok}) : ok({messages:ack});
    }
    const back=url.searchParams.has('before_seq'),seq=Number(url.searchParams.get(back?'before_seq':'after_seq'));
    fixture.reads.push({id,back,seq});
    const found=rows.filter(r=>(back?r.seq<seq:r.seq>seq) && fixture.visible(r));
    return ok({messages:back?found.slice(-100).reverse():found.slice(0,100),hasMore:found.length>100});
  });
  await page.goto('/');await page.locator('#start-continue').click();await page.locator('#setup-more').click();
  await page.getByLabel('Happy 后端地址').fill(relay);await page.locator('.connection-form [data-go=computer]').click();
  await page.getByRole('button',{name:'扫描服务器二维码'}).click();
  fixture.open=async name=>{await page.getByRole('button',{name:new RegExp('^开发'+name+' ·')}).click();};
  await fixture.open('甲');
  await expect.poll(()=>fixture.reads.some(r=>r.id==='a' && r.back)).toBe(true);
  return fixture;
}
const back=page=>page.getByRole('button',{name:'返回会话列表'}).click();
const online=page=>page.evaluate(()=>window.dispatchEvent(new Event('online')));

test('扫码后允许两场开发并行发送，迟到的回执只清原会话和原编号',async({page})=>{
  const f=await paired(page),draft=page.getByRole('textbox',{name:'发送消息',exact:true});
  let unblock;
  const waiting=new Promise(resolve=>{unblock=resolve;});
  f.respond=async({id,ack,ok})=>{if(id==='a')await waiting;return ok({messages:ack});};
  try{
    await draft.fill('甲窗口任务');await page.locator('#send').click();
    await expect.poll(()=>f.posts.length).toBe(1);
    await back(page);await f.open('乙');await expect(draft).toBeEnabled();
    await draft.fill('乙窗口任务');await page.locator('#send').click();await expect(draft).toHaveValue('');
    await draft.fill('乙下一条草稿');
    await back(page);await f.open('甲');await online(page);
    await expect(draft).toBeEnabled();await expect(draft).toHaveValue('');
    await draft.fill('甲下一条草稿');unblock();
    await expect(page.locator('#messages')).toContainText('甲窗口任务');
    await back(page);await f.open('乙');await expect(draft).toHaveValue('乙下一条草稿');
    await back(page);await f.open('甲');await expect(draft).toHaveValue('甲下一条草稿');
    expect(f.posts.map(row=>row.id)).toEqual(['a','b']);
  }finally{unblock();}
});

test('回执丢失后重启可在最近百条以外识别已发送的原文，不需要再次投递',async({page})=>{
  const f=await paired(page),draft=page.locator('#draft');
  f.visible=()=>false;
  f.respond=({route})=>route.abort('failed');
  await draft.fill('只执行一次的任务');await page.locator('#send').click();
  await expect(page.getByRole('button',{name:'重试发送 ↑'})).toBeEnabled();
  await expect(draft).toBeDisabled();
  const key=await page.evaluate(()=>Object.keys(localStorage).find(k=>k.startsWith('hh.draft.v1.')));
  expect(key).toBeTruthy();expect(await page.evaluate(k=>localStorage.getItem(k),key)).not.toContain('只执行一次的任务');
  for(let i=0;i<110;i++){
    const rows=f.records.a;
    rows.push({id:'reply'+i,seq:rows.length+1,content:{t:'encrypted',c:f.crypto.encrypt({role:'agent',content:{text:'更新 '+i}},null)}});
  }
  // Older relay history may contain the original ciphertext with no localId.
  delete f.records.a[0].localId;
  f.visible=()=>true;f.reads.length=0;
  await page.reload();await f.open('甲');
  await expect(page.locator('#messages')).toContainText('更新 109');
  await expect(draft).toBeEnabled();await expect(draft).toHaveValue('');
  expect(f.reads.some(r=>!r.back && r.seq===0)).toBe(true);expect(f.posts).toHaveLength(1);
});

test('图文批次收到部分回执保留待发，再投递复用两条密文及上传结果',async({page})=>{
  const f=await paired(page),draft=page.locator('#draft');
  f.visible=()=>false;
  f.respond=({ok,ack})=>ok({messages:f.posts.length===1 ? ack.slice(-1) : ack});
  await draft.fill('审核截图');
  await page.getByRole('button',{name:'添加',exact:true}).click();
  await page.locator('#picture').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAwMCAO+/sO8AAAAASUVORK5CYII=','base64')});
  await page.locator('#send').click();
  const retry=page.getByRole('button',{name:'重试发送 ↑'});
  await expect(retry).toBeEnabled();await expect(draft).toHaveValue('审核截图');
  await back(page);await f.open('乙');await back(page);await f.open('甲');await expect(retry).toBeEnabled();
  await retry.click();await expect(draft).toHaveValue('');await expect(draft).toBeEnabled();
  expect(f.posts[0].parts).toHaveLength(2);expect(f.posts[1]).toEqual(f.posts[0]);expect(f.uploads).toBe(1);
});

test('空回执不能清除草稿，相同文字的其他记录也不能确认，用户可停止重试',async({page})=>{
  const f=await paired(page),draft=page.locator('#draft');
  f.visible=()=>false;f.respond=({ok})=>ok({messages:[]});
  await draft.fill('检查发布');await page.locator('#send').click();
  await expect(page.getByRole('button',{name:'重试发送 ↑'})).toBeEnabled();
  const original=f.records.a[0];
  f.records.a=[{id:'other',seq:1,localId:original.localId,content:{t:'encrypted',c:f.crypto.encrypt({role:'user',content:{text:'检查发布'}},null)}}];
  f.visible=()=>true;await online(page);await expect(page.locator('#messages')).toContainText('检查发布');
  await expect(draft).toBeDisabled();
  const stop=page.getByRole('button',{name:'保留文字并停止重试'});
  page.once('dialog',d=>d.dismiss());await stop.click();await expect(draft).toBeDisabled();
  page.once('dialog',d=>d.accept());await stop.click();
  await expect(draft).toBeEnabled();await expect(draft).toHaveValue('检查发布');expect(f.posts).toHaveLength(1);
});


test('一场会话上传图片期间可在另一场开发，完成后图文只落在原会话',async({page})=>{
  const f=await paired(page),draft=page.locator('#draft');
  let finish;
  f.uploadGate=new Promise(resolve=>{finish=resolve;});
  try{
    await draft.fill('甲的图文');await page.getByRole('button',{name:'添加',exact:true}).click();
    await page.locator('#picture').setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('test-image')});
    await page.locator('#send').click();await expect.poll(()=>f.uploads).toBe(1);
    await back(page);await f.open('乙');await draft.fill('乙的任务');await page.locator('#send').click();
    await expect(draft).toHaveValue('');await draft.fill('乙的第二条');
    finish();await expect.poll(()=>f.posts.length).toBe(2);await expect(draft).toHaveValue('乙的第二条');
    await back(page);await f.open('甲');await expect(draft).toBeEnabled();
    await expect(page.locator('#messages')).toContainText('甲的图文');
    expect(f.posts.map(p=>[p.id,p.parts.length])).toEqual([['b',1],['a',2]]);
  }finally{finish();}
});
