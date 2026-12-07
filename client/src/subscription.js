import { t } from './locale.js';
import { random } from './crypto.js';
import { HarmonySubscription, merchantRequest, storeRequest } from './harmony-subscription.js';

const day=86400000;
const customerPattern=/^\$RCAnonymousID:[a-f0-9]{32}$/;
const api='https://api.revenuecat.com';

function instant(value) {
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\dT/.test(value))return NaN;
  return Date.parse(value);
}
function month(purchased,n){
  const d=new Date(purchased),date=d.getUTCDate();
  d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(last,date));return d.getTime();
}
export function proPeriod(data,elapsed=0) {
  const checked=instant(data?.request_date),at=checked+elapsed;
  if(!Number.isFinite(checked) || !data.subscriber || elapsed<0 || elapsed>=day)return null;
  const grant=data.subscriber.entitlements?.pro;
  if(!grant || typeof grant.product_identifier!=='string' || !grant.product_identifier)return null;
  const start=instant(grant.purchase_date),expires=grant.expires_date===null?Infinity:instant(grant.expires_date);
  if(!Number.isFinite(start) || !(start<=at && at<expires))return null;
  const purchase=new Date(start),now=new Date(at);
  let months=(now.getUTCFullYear()-purchase.getUTCFullYear())*12+now.getUTCMonth()-purchase.getUTCMonth();
  if(month(start,months)>at)months--;
  const record=data.subscriber.subscriptions?.[grant.product_identifier];
  const expiry=record?.expires_date==null ? null : instant(record.expires_date);
  const graceUntil=record?.grace_period_expires_date==null ? null : instant(record.grace_period_expires_date);
  if(Number.isNaN(expiry) || Number.isNaN(graceUntil)) return null;
  const grace=expiry!==null && expiry<=at && graceUntil!==null && at<graceUntil;
  return {start:month(start,grace?Math.max(0,months-1):months),end:grace?null:month(start,months+1),product:grant.product_identifier};
}
export class Subscription {
  constructor({key='',link='',transport,read,write,now=Date.now}) {
    if(key && !/^rcb_[A-Za-z0-9]+$/.test(key))throw Error('订阅配置需要 RevenueCat Web 公开 SDK 密钥');
    if(link && (!key || !/^https:\/\/pay\.rev\.cat\/[A-Za-z0-9_-]+$/.test(link)))throw Error('订阅结账链接配置无效');
    this.key=key;this.link=link;this.transport=transport;this.read=read;this.write=write;this.now=now;
  }
  customer() {
    if(!this.key)throw Error('此版本未配置订阅服务');
    let id=this.read();
    if(id && !customerPattern.test(id))throw Error('无法读取本机购买身份');
    if(!id){
      id='$RCAnonymousID:'+Array.from(random(16),b=>b.toString(16).padStart(2,'0')).join('');
      this.write(id);
      if(this.read()!==id)throw Error('无法保存本机购买身份');
    }
    return id;
  }
  checkout() {
    if(!this.link)throw Error('此版本未配置购买渠道');
    return this.link+'/'+encodeURIComponent(this.customer());
  }
  async refresh() {
    if(!this.pending)this.pending=this.get().finally(()=>{this.pending=null;});
    return this.pending;
  }
  async get() {
    const data=await this.transport({origin:api,path:'/v1/subscribers/'+encodeURIComponent(this.customer()),method:'GET',bearer:this.key});
    if(!Number.isFinite(instant(data?.request_date)) || !data?.subscriber)throw Error('权益服务未确认当前状态');
    this.checked=this.now();this.data=data;
    return this.period();
  }
  timeLeft(period) {
    const grant=this.data.subscriber.entitlements.pro;
    const expiry=grant.expires_date===null?Infinity:instant(grant.expires_date);
    const checked=instant(this.data.request_date)+this.now()-this.checked;
    return Math.max(0,Math.min(expiry,period.end??Infinity)-checked);
  }
  period(){return this.data ? proPeriod(this.data,this.now()-this.checked) : null;}
}
let current,refreshPaid;
export async function refreshVoiceSubscription() {
  // Store and merchant lookups are initiated by the billing panel, or a returning purchaser's call.
  if(refreshPaid) await refreshPaid().catch(()=>{});
}
export function voiceAllowance(rows,now) {
  const pro=current?.period(),start=pro?.start ?? now-30*day,limit=(pro?120:20)*60000;
  const used=rows.reduce((n,[from,to])=>n+Math.max(0,to-Math.max(start,from)),0);
  const untilRenewal=pro?current.timeLeft(pro):Infinity;
  return {pro:!!pro,used,limit,remaining:Math.max(0,Math.min(limit-used,untilRenewal))};
}
export function mountSubscription(host,{key,link,product='',verifier='',transport,bridge}){
  refreshPaid=null;
  current=product?null:new Subscription({key,link,transport,
    read:()=>bridge?.callRead ? bridge.callRead('billing-install') : localStorage.getItem('hh-billing-install'),
    write:id=>bridge?.callWrite ? bridge.callWrite('billing-install',id) : localStorage.setItem('hh-billing-install',id)});
  const panel=document.createElement('details'),title=document.createElement('summary'),info=document.createElement('p');
  panel.className='secondary-panel subscription-page';
  const group=document.createElement('div'), heading=document.createElement('h3');
  group.className='secondary-group subscription-plan';
  title.textContent=t('Happy Pro 订阅');
  heading.textContent='Happy Pro';
  group.append(heading,info);
  panel.append(title,group);host.append(panel);info.setAttribute('role','status');
  if(product) {
    title.textContent=t('鸿蒙客户端 Pro 订阅'); heading.textContent=t('鸿蒙客户端 Pro');
    if(!bridge?.iapRequest) {info.textContent=t('请在已安装的鸿蒙应用中查看华为商店订阅。');return;}
    const service=new HarmonySubscription({product,request:cmd=>storeRequest(bridge,cmd),merchant:(path,body)=>merchantRequest(verifier,path,body)});
    current=service;
    let inUse=false,viewed=false,catalog;
    const remember=()=>{try{return localStorage.getItem('hh-iap-restore')==='1';}catch{return false;}};
    const syncMarker=()=>{try{if(service.period())localStorage.setItem('hh-iap-restore','1');else localStorage.removeItem('hh-iap-restore');}catch{}};
    const description=document.createElement('p');
    description.textContent='订阅将本机 v3 语音上限提高至每计费月 120 分钟。语音服务由你配置的助手提供，服务商费用按其约定收取。华为账号按月自动续费，可在管理订阅中取消。';
    group.append(description);
    function add(label,run) {
      const b=document.createElement('button');b.type='button';b.textContent=t(label);group.append(b);
      b.onclick=()=>{void run();};return b;
    }
    function report() {
      const pro=service.period();
      info.textContent=pro?'订阅已生效，有效至 '+new Date(pro.end).toLocaleDateString()+'。':'当前华为账号没有已确认的订阅。';
      if(service.needsFinish) info.textContent+=' 权益已交付，下次恢复购买时会重试商店确认。';
    }
    async function run(job) {
      if(inUse)return;
      inUse=true;buy.disabled=restore.disabled=manage.disabled=true;
      info.textContent='正在核对商店与发行方的记录…';
      try {await job();}
      catch(e){catalog=null;info.textContent=e.message||'暂时无法确认订阅，请稍后恢复购买';}
      finally{inUse=false;buy.hidden=!!service.period()||!catalog;buy.disabled=!catalog;restore.disabled=manage.disabled=false;}
    }
    async function check() {
      const [item]=await Promise.all([service.catalog(),service.refresh()]);
      catalog=item;syncMarker();report();
      buy.textContent=(item.sandbox?'沙盒购买 · ':'')+item.name+' · '+item.price+' / 月';
    }
    const buy=add('购买月度订阅',()=>run(async()=>{
      const pro=await service.purchase();syncMarker();report();
      if(!pro)info.textContent='购买结果尚未确认，使用“恢复购买”可重新核对。';
    }));
    buy.hidden=true;
    const restore=add('恢复购买',()=>run(check));
    const manage=add('管理华为订阅',()=>run(async()=>{await service.store({action:'manage'});await check();}));
    panel.ontoggle=()=>{if(panel.open){viewed=true;void run(check);}};
    document.addEventListener('visibilitychange',()=>{if(!document.hidden && (viewed||remember()) && !inUse)void run(check);});
    refreshPaid=async()=>{if(!inUse && (viewed||remember())){await service.refresh();syncMarker();}};
    return;
  }
  if(!key){info.textContent=t('此版本未开通订阅服务。当前 v3 语音额度为最近 30 天 20 分钟。');return;}
  function action(label,doIt) {
    const b=document.createElement('button');b.type='button';b.textContent=t(label);group.append(b);
    b.onclick=async()=>{b.disabled=true;try{await doIt();}catch{info.textContent='订阅服务未能确认，请稍后再试';}finally{b.disabled=false;}};
    return b;
  }
  const buy=link? action('查看月度订阅并购买',()=>{
    const url=current.checkout();if(bridge?.openExternal)bridge.openExternal(url);else window.open(url,'_blank','noopener,noreferrer');
  }) : null;
  async function refresh(){
    if(buy)buy.disabled=true;
    const pro=await current.refresh();
    if(buy){buy.hidden=!!pro;buy.disabled=false;}
    info.textContent=pro?'Happy Pro 生效，本计费月含 120 分钟 v3 语音。':'当前安装没有生效的 Happy Pro。';
  }
  action('更新本机订阅权益',refresh);
  let viewed=false;
  function check(){void refresh().catch(()=>{info.textContent='暂时无法核对本机订阅权益';});}
  const known=()=>{try{return customerPattern.test(current.read()||'');}catch{return false;}};
  refreshPaid=()=>viewed||known()?current.refresh():Promise.resolve();
  panel.ontoggle=()=>{if(panel.open){viewed=true;check();}};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && (viewed||known()))check();});
}
