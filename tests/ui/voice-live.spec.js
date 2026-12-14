import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { HappyClient } from '../../client/src/happy-client.js';
import { unb64 } from '../../client/src/crypto.js';
import { listMachines, spawnSession, stopSession } from '../../client/src/machines.js';

const run = promisify(execFile);
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'] } });

test('relay voice grant, WebRTC microphone call, mute and hang up', {tag:'@live'}, async ({ page, context, baseURL }) => {
  test.skip(process.env.HH_VOICE_LIVE !== '1', 'Uses demo account voice allowance and synthetic microphone audio');
  test.setTimeout(100000);
  const account = JSON.parse(await readFile('.demo/account.json','utf8'));
  const client = new HappyClient(account.server);
  const dir = await mkdtemp(resolve('.demo','voice-smoke-'));
  let machine, id;
  try {
    await client.restore(unb64(account.secret));
    if (!client.socket.connected) await once(client.socket,'connect', { signal: AbortSignal.timeout(15000) });
    machine = (await listMachines(client)).find(m => m.active && m.metadata.cliAvailability?.codex);
    if (!machine) throw Error('An online demo Codex machine is required');
    const result = await spawnSession(client,machine,dir,'codex');
    id = result.sessionId;
    if (!id) throw Error('The demo machine did not return a new session ID');
    await context.grantPermissions(['microphone'],{ origin:baseURL });
    await page.goto('/'); await page.locator('#start-continue').click(); await page.locator('#setup-more').click();
    await page.locator('#pair').click();
    await expect(page.locator('#pair-url')).toContainText('happy:///account?', {timeout:15000});
    await run(process.execPath,['scripts/demo.mjs','pair', await page.locator('#pair-url').textContent()]);
    // An empty synthetic demo session avoids sending existing conversation contents to the voice service.
    const btn = page.getByRole('button').filter({hasText:dir});
    await expect(btn).toBeVisible({timeout:20000});
    await btn.click();
    await page.getByRole('button',{name:'实时语音',exact:true}).click();
    await page.getByRole('button',{name:'查询语音用量'}).click();
    await expect(page.getByText(/已使用.*分钟/)).toBeVisible();
    await page.getByRole('button',{name:'开始语音通话'}).click();
    await expect(page.getByRole('button',{name:'静音',exact:true})).toBeVisible({timeout:60000});
    await page.getByRole('button',{name:'静音',exact:true}).click();
    await expect(page.getByRole('button',{name:'取消静音'})).toBeVisible();
    await page.getByRole('button',{name:'挂断'}).click();
    await expect(page.getByRole('button',{name:'开始语音通话'})).toBeVisible();
  } finally {
    try { if (id) await stopSession(client,machine,{id,metadata:{machineId:machine.id}}); }
    finally { client.close(); await rm(dir,{recursive:true,force:true}); }
  }
});
