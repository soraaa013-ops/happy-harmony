// Render the bundled client with local demo data. The browser has no external transport.
import { chromium } from '@playwright/test';
import { mkdir,readFile,copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

process.env.HAPPY_HARMONY_DISTRIBUTION='appgallery';
await import('./build.mjs');

const out=fileURLToPath(new URL('../artifacts/store/',import.meta.url));
const raw=new URL('../harmony/entry/src/main/resources/rawfile/',import.meta.url);
await mkdir(out,{recursive:true});
const browser=await chromium.launch();
try {
  const targets=[
    {width:360,height:640,scale:2}, // Local phone preview.
    {width:360,height:640,scale:3}, // AppGallery phone screenshot.
    {width:960,height:640,scale:2}  // AppGallery tablet screenshot.
  ];
  for(const {width,height,scale} of targets) {
    const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:scale,locale:'zh-CN',colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'});
    const errors=[];
    await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url()), path=u.pathname.slice(1)||'index.html';
      if(u.origin!=='http://127.0.0.1' || !/^(index\.html|app\.(css|js)|assets\/start\/[a-z-]+\.(webp|png))$/.test(path)) {
        errors.push('Unexpected screenshot request');return route.abort();
      }
      const types={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',webp:'image/webp',png:'image/png'};
      return route.fulfill({contentType:types[path.split('.').at(-1)],body:await readFile(new URL(path,raw))});
    });
    const page=await ctx.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    const directory=out+'/'+(width*scale)+'x'+(height*scale);
    await mkdir(directory,{recursive:true});
    async function capture(name,element) {
      await page.locator(element).first().waitFor();
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:directory+'/'+name+'.jpg',type:'jpeg',quality:94,animations:'disabled'});
    }
    await page.goto('http://127.0.0.1/');
    const consent=page.getByRole('button',{name:'同意并使用'});
    if(await consent.isVisible()) await consent.click();
    await capture('01-welcome','#slide-title:not(:empty)');
    await page.locator('#start-continue').click();
    await capture('02-connect','#scan-terminal');
    await page.locator('#shell-back').click();
    await page.locator('#start-help').click();await page.locator('#demo').click();
    await capture('03-sessions','#sessions button');
    await page.getByRole('button',{name:/开发任务 · 工具审批演示/}).click();
    await capture('04-chat','#messages article');
    if(errors.length) throw Error(errors.join('\n'));
    await ctx.close();
  }
  const icon=await browser.newPage({viewport:{width:216,height:216},deviceScaleFactor:1});
  const svg=await readFile(new URL('../harmony/AppScope/resources/base/media/app_icon.svg',import.meta.url),'utf8');
  await icon.setContent('<style>html,body{margin:0}svg{width:216px;height:216px;display:block}</style>'+svg);
  await icon.screenshot({path:out+'/icon.png',omitBackground:true});
  await copyFile(new URL('../docs/store-listing.md',import.meta.url),out+'/store-listing.md');
} finally {await browser.close();}
