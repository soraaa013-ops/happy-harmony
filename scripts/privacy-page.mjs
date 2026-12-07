import {readFile,writeFile,mkdir,rename,rm} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {publisherSettings} from './publisher.mjs';
import {billingSettings} from './billing-settings.mjs';
import {privacyDisclosure,policyVersion,filingLookupUrl} from '../client/src/privacy-policy.js';

const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const html=text=>text.replace(/[&<>"']/g,c=>entities[c]);

export function renderPrivacyPage(env,addendum='') {
  const {HAPPY_HARMONY_PUBLISHER_NAME:name,HAPPY_HARMONY_PRIVACY_URL:canonical,HAPPY_HARMONY_SUPPORT_URL:support,HAPPY_HARMONY_APP_FILING_NUMBER:filing}=publisherSettings(env,true);
  const {iapOrigin,billingKey}=billingSettings(env);
  const {introduction,sections}=privacyDisclosure({name,iapVerifier:iapOrigin,usesWebBilling:!!billingKey});
  const email=support.startsWith('mailto:');
  const contact=email?support.slice(7):support;
  const link=email?'mailto:'+encodeURIComponent(contact.slice(0,contact.lastIndexOf('@')))+contact.slice(contact.lastIndexOf('@')):contact;
  const supplement=addendum.trim() ? '<section><h2>发行方补充说明</h2>\n'+addendum.trim().split(/\r?\n\s*\r?\n/).map(p=>'<p class="supplement">'+html(p)+'</p>').join('\n')+'\n</section>\n' : '';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<link rel="canonical" href="${html(canonical)}"><title>Happy Harmony 隐私声明</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{max-width:43rem;margin:0 auto;padding:1.5rem 1rem 3rem;line-height:1.7;overflow-wrap:anywhere}h1,h2{line-height:1.35}h1{font-size:2rem}h2{font-size:1.25rem;margin:1.6rem 0 .4rem}p{margin:.5rem 0}time{font-size:.9rem}address{font-style:normal}.supplement{white-space:pre-line}@media print{body{max-width:none;padding:0}}
</style></head><body><main>
<h1>Happy Harmony 隐私声明</h1>
<time datetime="${policyVersion}">客户端数据说明更新于 ${policyVersion}</time>
<p>${html(introduction)}</p>
${filing?'<p>APP 备案号 '+html(filing)+'<br><a href="'+filingLookupUrl+'">工信部备案查询</a></p>':''}
${sections.map(({heading,text})=>'<section><h2>'+html(heading)+'</h2><p>'+html(text)+'</p></section>').join('\n')}
${supplement}<section><h2>运营者联系渠道</h2><address>${html(name)}<br><a href="${html(link)}">${html(contact)}</a></address>
<p>申请查阅、修正、删除数据或注销账户，请通过上述渠道联系运营者。</p></section>
</main></body></html>\n`;
}

async function main(args) {
  let output=fileURLToPath(new URL('../artifacts/store/privacy.html',import.meta.url)),addendum='';
  const usage='Usage: node scripts/privacy-page.mjs [--output output.html] [--addendum operator-text.txt]';
  if(args.length===1 && args[0]==='--help') {console.log(usage);return;}
  const seen=new Set();
  for(let i=0;i<args.length;i+=2) {
    const [key,value]=args.slice(i,i+2);
    if(!['--output','--addendum'].includes(key) || seen.has(key) || !value || value.startsWith('--')) throw Error(usage);
    seen.add(key);
    if(key==='--output') output=resolve(value);
    else addendum=resolve(value);
  }
  if(output===addendum) throw Error('The output and addendum must be different files.');
  const page=renderPrivacyPage(process.env,addendum?await readFile(addendum,'utf8'):'');
  await mkdir(dirname(output),{recursive:true});
  const temporary=output+'.'+randomUUID()+'.tmp';
  try {await writeFile(temporary,page,{flag:'wx'});await rename(temporary,output);}
  finally {await rm(temporary,{force:true});}
  console.log(output);
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
