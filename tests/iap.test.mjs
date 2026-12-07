import test from 'node:test';
import assert from 'node:assert/strict';
import {HarmonySubscription} from '../client/src/harmony-subscription.js';

function fixture(){
  const product='pro.monthly', calls=[];
  let receipts=[], failAck=true, paid=false, time=1000;
  const app=new HarmonySubscription({product,clock:()=>time,wall:()=>time,request:async cmd=>{
    calls.push(cmd.action);
    if(cmd.action==='product')return {id:product,name:'Pro',price:'¥12.00',sandbox:false};
    if(cmd.action==='current')return {cursor:'',receipts};
    if(cmd.action==='unfinished')return {cursor:'',receipts};
    if(cmd.action==='purchase'){receipts=['order'];return receipts;}
    if(cmd.action==='finish'){assert.equal(cmd.purchaseOrderId,'1');if(failAck)throw Error('network');}
  },merchant:async (path,data)=>{
    calls.push(path);
    if(path==='catalog')return {product,environment:'NORMAL'};
    assert.equal(data.receipt,'order');
    return paid?{product,checked:5000,start:4900,end:400000,finish:{purchaseToken:'tok',purchaseOrderId:'1'}}:{product,checked:5000};
  }});
  return {app,calls,setPaid(v,owned=true){paid=v;receipts=owned?['order']:[];},ack(){failAck=false;},tick(){time+=300000;}};
}

test('购买回调不能授予 Pro，迟到的支付可用同一华为账号恢复，交付确认可重试',async()=>{
  const f=fixture();
  assert.deepEqual(await f.app.catalog(),{id:'pro.monthly',name:'Pro',price:'¥12.00',sandbox:false});
  assert.equal(await f.app.purchase(),null);
  assert.equal(f.calls.filter(v=>v==='purchase').length,1);assert.ok(!f.calls.includes('finish'));
  f.setPaid(true);
  assert.deepEqual(await f.app.refresh(),{product:'pro.monthly',start:4900,end:400000});
  assert.equal(f.app.needsFinish,true);assert.equal(f.app.timeLeft(),395000);f.ack();
  await f.app.purchase();
  assert.equal(f.calls.filter(v=>v==='purchase').length,1);
  assert.equal(f.app.needsFinish,false);f.tick();assert.equal(f.app.period(),null);
  f.setPaid(false);await f.app.refresh();assert.equal(f.app.period(),null);
});

test('权益分页、重复订单和并发恢复，异常页不沿用旧权益',async()=>{
  let cycle=false,queries=0;
  const b=new HarmonySubscription({product:'sku',clock:()=>0,wall:()=>0,request:async({action,cursor})=>{
    if(action==='unfinished')return{cursor:'',receipts:[]};
    if(action==='current'&&!cursor)return {cursor:'next',receipts:['proof']};
    if(action==='current')return {cursor:cycle?'next':'',receipts:['proof']};
  },merchant:async()=>{queries++;return {product:'sku',checked:5,start:1,end:6};}});
  await Promise.all([b.refresh(),b.refresh()]);
  assert.equal(queries,1);assert.ok(b.period());
  cycle=true;await assert.rejects(b.refresh(),/分页/);assert.equal(b.period(),null);
});

test('验单服务或商品配置不可用时不会启动收银台',async()=>{
  let bought=false;
  const b=new HarmonySubscription({product:'sku',request:async({action})=>{
    if(action==='current'||action==='unfinished')return {cursor:'',receipts:[]};
    if(action==='product')return {id:'other',name:'Other',price:'USD 10'};
    if(action==='purchase')bought=true;
  },merchant:async()=>({product:'sku',environment:'NORMAL'})});
  await assert.rejects(b.purchase(),/配置/);assert.equal(bought,false);
});

test('沙盒验单端与正式收银台不匹配时在扣款前阻止购买',async()=>{
  const actions=[];
  const b=new HarmonySubscription({product:'sku',request:async cmd=>{
    actions.push(cmd.action);
    if(cmd.action==='current'||cmd.action==='unfinished')return {cursor:'',receipts:[]};
    if(cmd.action==='product')return {id:'sku',price:'¥12.00',sandbox:false};
  },merchant:async()=>({product:'sku',environment:'SANDBOX'})});
  await assert.rejects(b.purchase(),/配置/);assert.ok(!actions.includes('purchase'));
});

test('恢复订单时验单耗时计入期限，网络中到期不授予也不确认交付',async()=>{
  let monotonic=50,wall=5000,delay=3000;const finishes=[];
  const service=new HarmonySubscription({product:'sku',clock:()=>monotonic,wall:()=>wall,
    request:async cmd=>{
      if(cmd.action==='finish')finishes.push(cmd);
      else return {cursor:'',receipts:['real-store-proof']};
    },merchant:async()=>{
      monotonic+=delay;wall+=delay;
      return {product:'sku',checked:1000,start:1,end:3500,finish:{purchaseOrderId:'oid',purchaseToken:'tok'}};
    }});
  assert.equal(await service.refresh(),null);assert.equal(finishes.length,0);
  delay=1000;assert.ok(await service.refresh());assert.equal(service.timeLeft(),1500);
  wall-=5000;
  monotonic+=1499;assert.ok(service.period());
  monotonic++;assert.equal(service.period(),null);
  delay=100;assert.ok(await service.refresh());
  wall+=2400;assert.equal(service.period(),null);
});
