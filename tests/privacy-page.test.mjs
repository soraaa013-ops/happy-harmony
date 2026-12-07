import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {renderPrivacyPage} from '../scripts/privacy-page.mjs';
import {privacyDisclosure} from '../client/src/privacy-policy.js';

const sample={
  HAPPY_HARMONY_PUBLISHER_NAME:'A & B <QA>',
  HAPPY_HARMONY_PRIVACY_URL:'https://publisher.dev/privacy',
  HAPPY_HARMONY_SUPPORT_URL:'mailto:rights+support@publisher.dev'
};
test('公开隐私 HTML 与客户端共用披露、正确转义发行信息、根据实际构建选择付费渠道',()=>{
  const output=renderPrivacyPage(sample,'一段正文\n\n<script>reject()</script>');
  for(const {heading,text} of privacyDisclosure({name:sample.HAPPY_HARMONY_PUBLISHER_NAME}).sections) {
    assert.ok(output.includes(heading));assert.ok(output.includes(text));
  }
  assert.ok(output.includes('A &amp; B &lt;QA&gt;'));assert.ok(output.includes('&lt;script&gt;reject()&lt;/script&gt;'));
  assert.ok(output.includes('href="mailto:rights%2Bsupport@publisher.dev"'));
  assert.doesNotMatch(output,/<script|<iframe|<img|RevenueCat|验单服务/);
  assert.doesNotMatch(output,/beian\.miit/);
  assert.match(renderPrivacyPage({...sample,HAPPY_HARMONY_APP_FILING_NUMBER:'京ICP备00000000号-1A'}),/京ICP备00000000号-1A<br><a href="https:\/\/beian\.miit\.gov\.cn\/"/);
  assert.match(renderPrivacyPage({...sample,HAPPY_HARMONY_REVENUECAT_WEB_KEY:'rcb_123'}),/RevenueCat/);
  assert.match(renderPrivacyPage({...sample,HAPPY_HARMONY_IAP_PRODUCT_ID:'monthly',HAPPY_HARMONY_IAP_VERIFIER_ORIGIN:'https://billing.publisher.dev'}),/billing\.publisher\.dev 的验单服务/);
  assert.throws(()=>renderPrivacyPage({...sample,HAPPY_HARMONY_SUPPORT_URL:''}),/SUPPORT_URL/);
  assert.throws(()=>renderPrivacyPage({...sample,HAPPY_HARMONY_IAP_PRODUCT_ID:'monthly'}),/IAP/);
});
test('静态声明导出嵌入运营者补充文本，失败时保留以前的文件',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'happy-policy-'));
  try {
    const path=join(dir,'nested','policy.html'), addendum=join(dir,'terms.txt');
    const run=(fields)=>promisify(execFile)(process.execPath,['scripts/privacy-page.mjs','--output',path,'--addendum',addendum],{
      env:{...process.env,HAPPY_HARMONY_IAP_PRODUCT_ID:'',HAPPY_HARMONY_IAP_VERIFIER_ORIGIN:'',HAPPY_HARMONY_REVENUECAT_WEB_KEY:'',HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK:'',...fields}
    });
    await writeFile(addendum,'审阅后的保留期限');
    await run(sample);
    const content=await readFile(path,'utf8');
    assert.ok(content.includes('审阅后的保留期限'));
    await assert.rejects(run({...sample,HAPPY_HARMONY_PRIVACY_URL:'http://localhost'}));
    assert.equal(await readFile(path,'utf8'),content);
  } finally {await rm(dir,{recursive:true,force:true});}
});
