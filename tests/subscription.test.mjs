import assert from 'node:assert/strict';
import {test} from 'node:test';
import { Subscription,proPeriod } from '../client/src/subscription.js';

test('entitlements follow RevenueCat time, month boundaries, grace and expiry',()=>{
  const data={request_date:'2024-02-29T09:00:00Z',subscriber:{entitlements:{pro:{
    product_identifier:'annual',purchase_date:'2024-01-31T10:00:00Z',expires_date:'2025-01-31T10:00:00Z'}},subscriptions:{}}};
  const hour=3600000;
  assert.equal(proPeriod(data).start,Date.parse('2024-01-31T10:00:00Z'));
  assert.equal(proPeriod(data,hour).start,Date.parse('2024-02-29T10:00:00Z'));
  assert.equal(proPeriod(data,hour).end,Date.parse('2024-03-31T10:00:00Z'));
  data.subscriber.subscriptions.annual={expires_date:'2024-02-29T10:00:00Z',grace_period_expires_date:'2024-03-04T10:00:00Z'};
  assert.equal(proPeriod(data,hour).start,Date.parse('2024-01-31T10:00:00Z'));
  assert.equal(proPeriod(data,hour).end,null);
  assert.equal(proPeriod(data,86400000),null);
  data.subscriber.entitlements.pro.expires_date='2024-02-28T00:00:00Z';
  assert.equal(proPeriod(data),null);
  delete data.subscriber.entitlements.pro.expires_date;
  assert.equal(proPeriod(data),null);
});
test('checkout and entitlement queries share only the persisted install id and never grant on return',async()=>{
  let id,reads=0;
  const link='https://pay.rev.cat/TestOffer',key='rcb_test',base={key,link,read:()=>id,write:v=>{id=v;},now:()=>1};
  const billing=new Subscription({...base,transport:async req=>{
    reads++;assert.equal(req.bearer,key);assert.match(req.path,/^\/v1\/subscribers\/%24RCAnonymousID%3A[a-f0-9]{32}$/);
    return {request_date:'2024-02-15T00:00:00Z',subscriber:{entitlements:{}}};
  }});
  assert.equal(billing.checkout(),link+'/'+encodeURIComponent(id));
  assert.equal(billing.period(),null);assert.equal(reads,0);
  await Promise.all([billing.refresh(),billing.refresh()]);assert.equal(reads,1);assert.equal(billing.period(),null);
  assert.throws(()=>new Subscription({...base,key:'sk_wrong'}));
  assert.throws(()=>new Subscription({...base,link:'https://pay.rev.cat.evil/offering'}));
});
