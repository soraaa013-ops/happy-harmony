import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import catalog from '../../client/src/locales.json' with { type: 'json' };

const languages = ['en','zh-Hant','ca','es','it','ja','pl','pt','ru'];

test('every authored label in the classic shell has nine translations',async({page})=>{
  const template=readFileSync(new URL('../../client/index.html',import.meta.url),'utf8');
  const labels=await page.evaluate(markup=>{
    const shell=new DOMParser().parseFromString(markup,'text/html');
    const texts=[];
    const walker=shell.createTreeWalker(shell.body,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) texts.push(walker.currentNode.textContent.trim());
    for (const element of shell.body.querySelectorAll('*')) {
      for (const attr of ['aria-label','title','placeholder','alt']) texts.push(element.getAttribute(attr) || '');
    }
    return [...new Set(texts.filter(text=>/\p{Script=Han}/u.test(text)))];
  },template);
  expect(labels.length).toBeGreaterThan(70);
  for (const source of labels) {
    expect(catalog[source],source).toHaveLength(languages.length);
    expect(catalog[source].every(label=>typeof label==='string' && label.trim()),source).toBeTruthy();
  }
});

for (const [index,language] of languages.entries()) {
  test(language+' pairing instructions, manual link and account recovery', async ({page})=>{
    const label=source=>catalog[source][index];
    await page.addInitScript(language=>localStorage.setItem('hh.interface.language',language),language);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang',language);
    await page.getByRole('button',{name:label('配对我的电脑'),exact:true}).click();
    await expect(page.getByText(label('首次登录选择 Mobile App，然后扫描终端上的二维码。'),{exact:true})).toBeVisible();
    await page.getByRole('button',{name:label('扫描服务器二维码'),exact:true}).click();
    await expect(page.getByLabel(label('服务器二维码下方的链接'),{exact:true})).toBeFocused();
    await expect(page.locator('#notice')).toHaveText(label('请粘贴二维码下方的终端链接，或在鸿蒙应用中打开扫码器'));
    await page.getByText(label('用账户恢复密钥登录'),{exact:true}).click();
    await page.getByPlaceholder(label('仅在本机输入，不要发到聊天里')).fill('invalid');
    await page.getByRole('button',{name:label('连接账户'),exact:true}).click();
    await expect(page.locator('#notice')).toHaveText(label('请输入 Happy 的 32 字节账户恢复密钥'));
  });
}

test('switching language updates chat search, actions and settings while preserving the message text',async({page})=>{
  await page.goto('/#device');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByLabel('应用语言 / Language').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.goto('/');
  await page.getByRole('button',{name:'Help',exact:true}).click();
  await page.locator('#demo').click();
  await page.locator('#classic-search').click();
  const filter=page.getByPlaceholder('Name or project directory');
  await filter.fill('no such fixture');
  await expect(page.getByText('No matching sessions',{exact:true})).toBeVisible();
  await filter.fill('');
  await page.getByRole('button',{name:/鸿蒙客户端 · 首次连接/}).click();
  await page.getByPlaceholder('Send a message…').fill('设置');
  await page.locator('#send').click();
  const sent=page.locator('.message.user').filter({hasText:'设置'}).last();
  await expect(sent.getByText('设置',{exact:true})).toBeVisible();
  await sent.getByText('Message details',{exact:true}).click();
  await expect(sent.getByRole('button',{name:'Copy message'})).toBeVisible();
  await page.locator('#tab-bar').getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('button',{name:/Privacy, data and support/}).click();
  await expect(page.getByText('Open-source licenses',{exact:true})).toBeVisible();
  await page.locator('#shell-back').click();
  await page.getByRole('button',{name:/Subscriptions/}).click();
  await expect(page.locator('#subscriptions')).toContainText('Happy Pro subscription');
});

test('system language is available before consent and after declining',async({browser})=>{
  const context=await browser.newContext({locale:'ja-JP'});
  try {
    const page=await context.newPage();
    await page.addInitScript(()=>{
      window.HarmonyRandom={eraseDeviceData() {}};
    });
    await page.goto('/');
    page.once('dialog',dialog=>dialog.accept());
    await page.getByLabel('应用语言 / Language').selectOption('auto');
    await expect(page.locator('html')).toHaveAttribute('lang','ja');
    await page.getByRole('button',{name:'同意せずオフラインで読む'}).click();
    await expect(page.getByRole('heading',{name:'オフラインのプライバシー説明'})).toBeVisible();
    await page.getByRole('button',{name:'同意して続ける'}).click();
    await expect(page.locator('#start-continue')).toBeVisible();
  } finally { await context.close(); }
});
