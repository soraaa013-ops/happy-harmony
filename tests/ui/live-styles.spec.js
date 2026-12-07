import {test,expect} from '@playwright/test';
import {liveResourceHarness,updateStyleScript} from '../fixtures/live-resources.mjs';

async function preview(page, html, css) {
  const requests=[];
  const files=new Map([
    ['/app/', ['text/html',html]],
    ['/app/theme.css?v=1',['text/css',css]],
    ['/app/base.css',['text/css','body{color:green}']],
    ['/app/session.js',['application/javascript','window.sessionValue=1;']]
  ]);
  const h=liveResourceHarness((key,path)=>{
    requests.push(path);
    const file=files.get(path);
    h.respond(key,file?200:404,...(file || ['text/plain','Missing']));
  });
  const origin=h.resources.origin();
  await page.route(origin+'/**',async route=>{
    const url=new URL(route.request().url());
    const response=h.request(url.pathname+url.search,route.request().isNavigationRequest());
    const headers=Object.fromEntries(response.headers.map(item=>[item.headerKey,item.headerValue]));
    await route.fulfill({status:response.status,headers,contentType:response.mime,body:Buffer.from(response.bytes)});
  });
  await page.goto(origin+'/app/');
  let reloads=0;
  const navigations=[];
  h.resources.setAutoRefresh(()=>{
    reloads++;
    navigations.push(page.reload());
  },(source,previous,next)=>page.evaluate(updateStyleScript(source,previous,next)));
  return {
    h,files,requests,
    reloads:()=>reloads,
    async cycleUntil(check) {
      await expect.poll(async()=>{h.tick(); await Promise.all(navigations); return check();},{intervals:[50,100]}).toBeTruthy();
    }
  };
}

const markup='<link rel="stylesheet" href="theme.css?v=1"><script src="session.js"></script><input id="note">';
test('native CSS revisions preserve the focused form, JS state and stylesheet references on successive edits',async({page})=>{
  const site=await preview(page,markup,'body{color:green}');
  try {
    const field=page.locator('#note');
    await field.fill('unfinished draft');
    await field.focus();
    await page.evaluate(()=>{window.sessionValue=42;window.currentLink=document.querySelector('link');});
    for(const [css,color] of [['body{color:red}','rgb(255, 0, 0)'],['body{color:blue}','rgb(0, 0, 255)']]) {
      site.files.set('/app/theme.css?v=1',['text/css',css]);
      await site.cycleUntil(()=>page.evaluate(expected=>getComputedStyle(document.body).color===expected,color));
      await expect(field).toHaveValue('unfinished draft');
      await expect(field).toBeFocused();
      expect(await page.evaluate(()=>window.currentLink===document.querySelector('link') && window.sessionValue===42)).toBe(true);
    }
    expect(site.reloads()).toBe(0);
    expect(site.requests.every(path=>!path.includes('__hh_style='))).toBe(true);
    site.files.set('/app/session.js',['application/javascript','window.sessionValue=17;']);
    await site.cycleUntil(()=>site.reloads()===1);
    expect(await page.evaluate(()=>window.sessionValue)).toBe(17);
    await expect(field).toHaveValue('');
  } finally { site.h.resources.close(); }
});

test('imported CSS and CSS loaded without a matching stylesheet link fall back to full refresh',async({page})=>{
  for(const imported of [true,false]) {
    const html=imported?markup:markup+'<script>fetch("base.css")</script>';
    const site=await preview(page,html,imported?'@import "base.css"; body{background:white}':'body{background:white}');
    try {
      await expect.poll(()=>site.requests.includes('/app/base.css')).toBe(true);
      site.files.set('/app/base.css',['text/css','body{color:blue}']);
      await site.cycleUntil(()=>site.reloads()===1);
    } finally {
      site.h.resources.close();
      await page.unrouteAll({behavior:'wait'});
    }
  }
});
