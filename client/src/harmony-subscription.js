import { b64url, random } from './crypto.js';

export function storeRequest(bridge, command) {
  return new Promise((resolve,reject)=>{
    const id=b64url(random(12));
    // The system sheet may remain open while the user switches apps. On timeout, query the store again.
    const timer=setTimeout(()=>end(Error('商店响应超时，请恢复购买以核对订单')),command.action==='purchase'?300000:60000);
    function end(error,value) {
      clearTimeout(timer);
      window.removeEventListener('harmony-iap',receive);
      if(error)reject(error);else resolve(value);
    }
    function receive(event) {
      const result=event.detail;
      if(result?.id!==id)return;
      if(result.code===0)return end(null,result.value);
      const descriptions={
        1001860000:'已取消购买',
        1001860005:'华为商店网络不可用，请稍后恢复购买',
        1001860050:'请先登录华为账号',
        1001860051:'商店提示已持有订阅，请恢复购买',
        1001860054:'当前华为账号所在地区不支持购买'
      };
      const error=Error(descriptions[result.code] || '华为商店暂时无法完成操作，请稍后重试');
      error.code=result.code;end(error);
    }
    window.addEventListener('harmony-iap',receive);
    try {bridge.iapRequest(id,JSON.stringify(command));}catch(e){end(e);}
  });
}

export async function merchantRequest(origin, path, body) {
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),20000);
  try {
    const response=await fetch(origin+'/v1/harmony-iap/'+path,{
      method:body?'POST':'GET', credentials:'omit', cache:'no-store', redirect:'error',
      referrerPolicy:'no-referrer', signal:controller.signal,
      headers:body?{'Content-Type':'application/json'}:undefined, body:body?JSON.stringify(body):undefined
    });
    if(!response.ok)throw Error('发行方验单服务未确认，请稍后恢复购买');
    return await response.json();
  } finally {clearTimeout(timer);}
}

export class HarmonySubscription {
  constructor({product,request,merchant,clock=()=>performance.now(),wall=Date.now}) {
    this.product=product;this.store=command=>request({product,...command});this.merchant=merchant;this.clock=clock;this.wall=wall;
  }
  async catalog() {
    const [product,service]=await Promise.all([this.store({action:'product'}),this.merchant('catalog')]);
    if(product?.id!==this.product || !product.price || service?.product!==this.product ||
       typeof product.sandbox!=='boolean' || service.environment!==(product.sandbox?'SANDBOX':'NORMAL'))throw Error('商店与发行方的商品配置不一致');
    return {...product, sandbox:service.environment==='SANDBOX'};
  }
  elapsed(grant) {
    // Monotonic time survives wall-clock adjustments. Wall time also counts time spent suspended.
    return Math.max(0,this.clock()-grant.requested,this.wall()-grant.wallStart);
  }
  period() {
    if(!this.grant)return null;
    const elapsed=this.elapsed(this.grant);
    if(elapsed>=300000 || this.grant.checked+elapsed>=this.grant.end)return null;
    return {product:this.product,start:this.grant.start,end:this.grant.end};
  }
  timeLeft() {return this.remaining(this.grant);}
  remaining(grant) {
    return grant?Math.max(0,grant.end-grant.checked-this.elapsed(grant)):0;
  }
  async receipts(action) {
    const receipts=[], cursors=new Set();
    let cursor='';
    do {
      if(cursors.has(cursor)||cursors.size>=128)throw Error('商店未能完成分页查询');
      cursors.add(cursor);
      const page=await this.store({action,cursor});
      if(!Array.isArray(page?.receipts) || typeof page.cursor!=='string')throw Error('商店订单响应无效');
      receipts.push(...page.receipts);
      cursor=page.cursor;
    } while(cursor);
    return receipts;
  }
  refresh(extra=[]) {
    if(this.pending)return extra.length?this.pending.catch(()=>{}).then(()=>this.refresh(extra)):this.pending;
    this.pending=this.reconcile(extra).finally(()=>{this.pending=null;});
    return this.pending;
  }
  async reconcile(extra) {
    this.grant=null;this.needsFinish=false;
    const receipts=new Set([...extra,...await this.receipts('current'),...await this.receipts('unfinished')]);
    let best=null;
    const finishes=new Map();
    for(const receipt of receipts) {
      if(typeof receipt!=='string' || !receipt || receipt.length>196608)throw Error('商店订单无效');
      // The verifier timestamps the check before its upstream query. Network time consumes that lease.
      const requested=this.clock(),wallStart=this.wall();
      const result=await this.merchant('verify',{receipt});
      if(result?.product!==this.product || !Number.isSafeInteger(result.checked) || result.checked<=0)throw Error('验单响应无效');
      if(result.start==null && result.end==null && !result.finish)continue;
      if(!Number.isSafeInteger(result.start) || !Number.isSafeInteger(result.end) || !(0<result.start && result.start<=result.checked && result.checked<result.end))throw Error('验单时间无效');
      const grant={...result,requested,wallStart};
      if(this.remaining(grant)<=0)continue;
      if(!best || result.end>best.end)best=grant;
      if(result.finish) {
        const {purchaseToken,purchaseOrderId}=result.finish;
        if(typeof purchaseToken!=='string'||!purchaseToken||purchaseToken.length>256||
           typeof purchaseOrderId!=='string'||!purchaseOrderId||purchaseOrderId.length>256)throw Error('验单订单号无效');
        finishes.set(purchaseOrderId,{order:{purchaseToken,purchaseOrderId},grant});
      }
    }
    // The benefit is a non-additive local calling limit. Restore never credits extra minutes.
    this.grant=best;
    for(const {order,grant} of finishes.values()) {
      if(!this.period() || !this.remaining(grant))continue;
      try {await this.store({action:'finish',...order});}
      catch {this.needsFinish=true;}
    }
    return this.period();
  }
  async purchase() {
    if(this.purchasing)throw Error('正在处理商店订单');
    this.purchasing=true;
    try {
      // Re-check before opening a cashier, including after a lost purchase callback.
      if(await this.refresh())return this.period();
      await this.catalog();
      let receipts;
      try { receipts=await this.store({action:'purchase'}); }
      catch(e){if(e.code===1001860051)return this.refresh();throw e;}
      if(!Array.isArray(receipts)||!receipts.length)throw Error('购买结果尚未确认，请恢复购买');
      return this.refresh(receipts);
    }finally{this.purchasing=false;}
  }
}
