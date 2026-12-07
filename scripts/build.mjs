import {billingSettings} from './billing-settings.mjs';
import { publisherSettings } from './publisher.mjs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { mkdir, copyFile, cp, readFile, writeFile } from 'node:fs/promises';
const appInfo=JSON.parse(await readFile(new URL('../harmony/AppScope/app.json5',import.meta.url),'utf8')).app;
const version=appInfo.versionName+' ('+appInfo.versionCode+')';
const publisher = Object.fromEntries(Object.entries(publisherSettings(process.env)).map(([key,value]) => [key,JSON.stringify(value)]));
const output = new URL('../harmony/entry/src/main/resources/rawfile/', import.meta.url);
await mkdir(output, { recursive: true });
const {billingKey,billingLink,iapProduct,iapOrigin}=billingSettings(process.env, process.env.HAPPY_HARMONY_DISTRIBUTION === 'appgallery');
if (iapProduct) {
  const moduleProfile=JSON.parse(await readFile(new URL('../harmony/entry/src/main/module.json5',import.meta.url),'utf8'));
  if(!moduleProfile.module?.metadata?.some(field=>field.name==='client_id' && typeof field.value==='string' && field.value.trim()))
    throw Error('AppGallery IAP needs the registered client_id in the entry module metadata');
}
await build({ entryPoints: [fileURLToPath(new URL('../client/src/entry.js', import.meta.url))], outfile: fileURLToPath(new URL('app.js', output)), bundle: true, alias: { 'lib0/webcrypto': fileURLToPath(new URL('../client/src/document-random.js', import.meta.url)) }, define: { HAPPY_HARMONY_BUILD_VERSION: JSON.stringify(version), ...publisher, HAPPY_HARMONY_IAP_PRODUCT_ID: JSON.stringify(iapProduct), HAPPY_HARMONY_IAP_VERIFIER_ORIGIN: JSON.stringify(iapOrigin), HAPPY_HARMONY_REVENUECAT_WEB_KEY: JSON.stringify(billingKey), HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK: JSON.stringify(billingLink), HAPPY_CALL_AGENT_V3_ID: JSON.stringify(process.env.HAPPY_CALL_AGENT_V3_ID || '') }, platform: 'browser', target: 'es2020', format: 'iife', minify: true, legalComments: 'eof' });
for (const file of ['index.html', 'diagram.html', 'diagram.js']) await copyFile(new URL('../client/' + file, import.meta.url), new URL(file, output));

const styles = ['app.css','shell.css','secondary.css','classic.css','agent.css','messaging.css'];
const css = await Promise.all(styles.map(name => readFile(new URL('../client/' + name, import.meta.url), 'utf8')));
await writeFile(new URL('app.css',output),css.join('\n'));
await cp(new URL('../client/assets/',import.meta.url),new URL('assets/',output),{recursive:true});
const noticeFiles = [
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "docs/upstream-license.txt",
  "docs/licenses/debug-LICENSE.txt",
  "docs/licenses/diff-LICENSE.txt",
  "docs/licenses/elevenlabs-runtime.txt",
  "docs/licenses/engine.io-client-LICENSE.txt",
  "docs/licenses/engine.io-parser-LICENSE.txt",
  "docs/licenses/happy-start-scenes.txt",
  "docs/licenses/isomorphic.js-LICENSE.txt",
  "docs/licenses/lib0-LICENSE.txt",
  "docs/licenses/markdown-runtime.txt",
  "docs/licenses/mermaid-LICENSE.txt",
  "docs/licenses/ms-license.md.txt",
  "docs/licenses/noble_ciphers-LICENSE.txt",
  "docs/licenses/noble_hashes-LICENSE.txt",
  "docs/licenses/qrcode-generator-LICENSE.txt",
  "docs/licenses/socket.io-client-LICENSE.txt",
  "docs/licenses/socket.io-parser-LICENSE.txt",
  "docs/licenses/socket.io_component-emitter-LICENSE.txt",
  "docs/licenses/start-art-apache-2.0.txt",
  "docs/licenses/tailcat-runtime.txt",
  "docs/licenses/tweetnacl-LICENSE.txt",
  "docs/licenses/ws-LICENSE.txt",
  "docs/licenses/xmlhttprequest-ssl-LICENSE.txt",
  "docs/licenses/yjs-LICENSE.txt"
];
const notices = await Promise.all(noticeFiles.map(async file => {
  const body=await readFile(new URL('../'+file,import.meta.url),'utf8');
  return file+'\n\n'+body.trim();
}));
await writeFile(new URL('licenses.js',output),'window.happyLicenseNotices='+JSON.stringify(notices.join('\n\n────────────────\n\n'))+';\n');
console.log('Built bundled ArkWeb assets.');
