import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {chromium} from '@playwright/test';
import {parseAgentLink} from '../../client/src/agent-connection.js';

const binary=process.argv[2];
if(!binary)throw Error('请提供官方 Happy Agent 可执行文件路径');
const root=new URL('../../harmony/entry/src/main/resources/rawfile/',import.meta.url);
const runtime=await readFile(new URL('tailcat-runtime.js',root));
const hash=createHash('sha256').update(runtime).digest('hex');
const dir=await mkdtemp(join(tmpdir(),'hh-tailcat-'));
const state=join(dir,'.happy'),socket=join(state,'agent','server.sock');
const proc=spawn(resolve(binary),['run'],{cwd:dir,env:{HOME:dir,HAPPY_HOME_DIR:state,PATH:process.env.PATH},stdio:'ignore'});
const stopped=once(proc,'exit').catch(()=>{});
const mime={'.js':'text/javascript','.html':'text/html; charset=utf-8','.css':'text/css','.png':'image/png','.webp':'image/webp'};
let desktopToken,browser,runtimeServed=false;
const staticServer=http.createServer(async(req,res)=>{
  const asset=new URL(req.url,'http://localhost').pathname.slice(1) || 'index.html';
  if(!/^(?:index\.html|app\.(?:js|css)|licenses\.js|tailcat-runtime\.js|assets\/start\/[a-z0-9-]+\.(?:png|webp))$/.test(asset))return res.writeHead(404).end();
  try{
    const body=asset==='tailcat-runtime.js'?runtime:await readFile(new URL(asset,root));
    if(asset==='tailcat-runtime.js')runtimeServed=true;
    res.writeHead(200,{'content-type':mime[asset.slice(asset.lastIndexOf('.'))]});res.end(body);
  }catch{res.writeHead(500).end();}
});
function desktop(path,body){
  return new Promise((ok,bad)=>{
    const request=http.request({socketPath:socket,path,method:body?'POST':'GET',headers:{Authorization:'Bearer '+desktopToken,'Content-Type':'application/json'}},res=>{
      const chunks=[];res.on('data',part=>chunks.push(part));res.on('error',bad);res.on('end',()=>{
        if(res.statusCode>=300)return bad(Error('本机 API 返回 HTTP '+res.statusCode));
        try{ok(JSON.parse(Buffer.concat(chunks).toString()));}catch{bad(Error('本机 API 响应格式不正确'));}
      });
    });
    request.on('error',bad);request.setTimeout(10000,()=>request.destroy(Error('本机 API 超时')));
    request.end(body && JSON.stringify(body));
  });
}
let stage='启动隔离 Agent';
try{
  let ready=false;
  for(let attempt=0;attempt<100;attempt++){
    if(proc.exitCode!==null)break;
    try{desktopToken=(await readFile(join(state,'agent/token'),'utf8')).trim();ready=(await desktop('/v0/health')).ready;}catch{}
    if(ready)break;
    await delay(250);
  }
  if(!ready)throw Error();
  const task='手机传输验证 '+randomBytes(6).toString('hex');
  await desktop('/v0/tasks',{name:task});
  stage='签发私网配对码';
  const {mobileConnector}=await desktop('/v0/mobile-connector/pairing',{});
  const pairing=mobileConnector?.pairing;
  if(!pairing?.qr || !parseAgentLink(pairing.qr).address)throw Error();
  stage='载入发行包';
  staticServer.listen(0,'127.0.0.1');await once(staticServer,'listening');
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN'});
  await page.addInitScript(qr=>{
    let saved='';
    window.HarmonyRandom={
      scanTerminal(){window.dispatchEvent(new CustomEvent('harmony-scan',{detail:{url:qr}}));},
      loadAgent(){return saved;},saveAgent(value){saved=value;return true;}
    };
  },pairing.qr);
  await page.goto('http://127.0.0.1:'+staticServer.address().port+'/#agent');
  if(await page.locator('#privacy-start').isVisible())await page.getByRole('button',{name:'同意并使用'}).click();
  const hub=page.locator('#agent-hub');
  stage='从扫码入口发起 WASM 握手';
  await hub.getByRole('button',{name:'扫描 Agent 二维码'}).click();
  const approve=hub.getByRole('button',{name:'表情一致，确认配对'});
  await approve.waitFor({timeout:70000});
  stage='核对双方四枚表情';
  const current=(await desktop('/v0/mobile-connector')).mobileConnector?.pairing;
  const phone=(await hub.locator('.agent-content > p').filter({hasText:'　'}).innerText()).split('　');
  if(current?.id!==pairing.id || !Array.isArray(current.emoji) || phone.length!==4 || JSON.stringify(phone)!==JSON.stringify(current.emoji))throw Error();
  stage='双方确认并通过 WASM 读取团队首页';
  const click=approve.click();
  await desktop('/v0/mobile-connector/pairing/confirm',{pairingId:pairing.id});
  await click;
  await hub.getByRole('button',{name:task,exact:true}).waitFor({timeout:60000});
  if(!runtimeServed || !(await page.evaluate(()=>typeof window.happyTailcatRequest==='function')))throw Error();
  console.log('通过：发行包 Chromium 扫码 → Tailcat WASM → 四枚表情一致 → 双方确认 → 在手机首页读回本次创建的 Agent 任务。');
  console.log('tailcat-runtime.js SHA-256 '+hash);
}catch{
  // Browser errors can contain field values and relay addresses.
  console.error('验证中断：'+stage);process.exitCode=1;
}finally{
  await browser?.close();
  if(staticServer.listening){staticServer.closeAllConnections();await new Promise(done=>staticServer.close(done));}
  if(proc.exitCode===null && proc.signalCode===null)proc.kill('SIGTERM');
  let timer;
  await Promise.race([stopped,new Promise(done=>{timer=setTimeout(done,5000);})]);clearTimeout(timer);
  if(proc.exitCode===null && proc.signalCode===null){proc.kill('SIGKILL');await stopped;}
  desktopToken=null;await rm(dir,{recursive:true,force:true});
}
