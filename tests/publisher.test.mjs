import assert from 'node:assert/strict';
import test from 'node:test';
import {checkPublicPages,publisherSettings} from '../scripts/publisher.mjs';

test('商店构建需发行资料，本地构建可省略；联系方式拒绝本机地址和附带凭据的链接',()=>{
  assert.equal(publisherSettings({}).HAPPY_HARMONY_SUPPORT_URL,'');
  assert.throws(()=>publisherSettings({},true),/HAPPY_HARMONY_PUBLISHER_NAME/);
  const fields={HAPPY_HARMONY_PUBLISHER_NAME:'Test Publisher',HAPPY_HARMONY_PRIVACY_URL:'https://publisher.dev/privacy',HAPPY_HARMONY_SUPPORT_URL:'mailto:help@publisher.dev'};
  assert.deepEqual(publisherSettings(fields,true),fields);
  for (const url of ['http://publisher.dev','https://host.internal','https://127.0.0.1','https://10.1.2.3','https://[::1]','https://help.example.com','https://a:b@publisher.dev']) {
    assert.throws(()=>publisherSettings({...fields,HAPPY_HARMONY_PRIVACY_URL:url},true));
  }
  for (const url of ['mailto:test@localhost','mailto:a@foo..bar','mailto:x@publisher.dev?bcc=a@other.dev']) {
    assert.throws(()=>publisherSettings({...fields,HAPPY_HARMONY_SUPPORT_URL:url},true));
  }
});

import {billingSettings} from '../scripts/billing-settings.mjs';

test('鸿蒙发行构建拦截网页收银台配置，支持免费和华为订阅构建',()=>{
  const web = {HAPPY_HARMONY_REVENUECAT_WEB_KEY:'rcb_test',HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK:'https://pay.rev.cat/example'};
  assert.equal(billingSettings(web).billingKey, 'rcb_test');
  assert.throws(()=>billingSettings(web,true), /AppGallery/);
  assert.equal(billingSettings({},true).iapProduct,'');
  const native = {HAPPY_HARMONY_IAP_PRODUCT_ID:'monthly',HAPPY_HARMONY_IAP_VERIFIER_ORIGIN:'https://iap.example.org'};
  assert.equal(billingSettings(native,true).iapProduct,'monthly');
});

test('大陆正式构建要求 APP 备案号，开发预览及其他区域可以省略',()=>{
  const settings={HAPPY_HARMONY_PUBLISHER_NAME:'测试发行方',HAPPY_HARMONY_PRIVACY_URL:'https://publisher.dev/privacy',HAPPY_HARMONY_SUPPORT_URL:'https://publisher.dev/support'};
  const mainland={...settings,HAPPY_HARMONY_RELEASE_REGION:'CN'};
  assert.throws(()=>publisherSettings(mainland,true),/FILING_NUMBER/);
  assert.doesNotThrow(()=>publisherSettings(mainland));
  assert.doesNotThrow(()=>publisherSettings({...settings,HAPPY_HARMONY_RELEASE_REGION:'SG'},true));
  const field='HAPPY_HARMONY_APP_FILING_NUMBER';
  assert.equal(publisherSettings({...mainland,[field]:'京ICP备00000000号-1A'},true)[field],'京ICP备00000000号-1A');
  assert.throws(()=>publisherSettings({...mainland,[field]:'https://example.invalid'},true),/FILING_NUMBER/);
});

test('提审地址以匿名 GET 校验状态和公开 HTTPS 跳转，邮箱留给运营者自行核验',async()=>{
  const fields={HAPPY_HARMONY_PUBLISHER_NAME:'本地测试',HAPPY_HARMONY_PRIVACY_URL:'https://publisher.dev/privacy',HAPPY_HARMONY_SUPPORT_URL:'mailto:qa@publisher.dev'};
  const seen=[];
  const result=await checkPublicPages(fields,async(url,{redirect,credentials})=>{
    seen.push(url);assert.equal(redirect,'manual');assert.equal(credentials,'omit');
    return seen.length===1?new Response(null,{status:302,headers:{location:'/policy'}}):new Response('ok');
  });
  assert.equal(seen.length,2);assert.equal(result.length,2);
  await assert.rejects(checkPublicPages(fields,async()=>new Response(null,{status:403})),/HTTP 403/);
  await assert.rejects(checkPublicPages(fields,async()=>new Response(null,{status:302,headers:{location:'https://127.0.0.1/private'}})),/public HTTPS/);
});
