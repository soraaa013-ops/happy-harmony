import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource} from '@zxing/library';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

function readTerminalQr(screen) {
  // The CLI prints two pixel rows per block character, with a white side border.
  const rows=screen.split('\n').map(line=>line.trim()).filter(line=>/^█[█▀▄ ]+█$/.test(line));
  if (!rows.length) throw Error('终端没有显示二维码图案');
  const modules=rows[0].length-2, scale=6, margin=4;
  if (rows.length!==Math.ceil(modules/2) || rows.some(row=>row.length!==modules+2)) throw Error('终端二维码图案不完整');
  const width=(modules+2*margin)*scale;
  const pixels=new Uint8ClampedArray(width*width).fill(255);
  for(let y=0;y<modules;y++) for(let x=0;x<modules;x++) {
    const glyph=rows[Math.floor(y/2)][x+1];
    if(glyph!==' ' && glyph!==(y%2?'▀':'▄')) continue;
    const left=(margin+x)*scale, top=(margin+y)*scale;
    for(let i=0;i<scale;i++) pixels.fill(0,(top+i)*width+left,(top+i)*width+left+scale);
  }
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,width,width)))).getText();
}

async function verifyTerminal(page, engine) {
  test.setTimeout(240000);
  const root = process.cwd();
  const cli = process.env.HH_TERMINAL_CLI || 'happy';
  if (cli!=='happy' && (!path.isAbsolute(cli) || path.basename(cli)!=='happy')) throw Error('HH_TERMINAL_CLI must be the absolute path to the happy executable');
  const cliPath=(cli==='happy'?'':path.dirname(cli)+path.delimiter)+process.env.PATH;
  const dir = await mkdtemp(path.join(tmpdir(), 'happy-harmony-phone-'+engine+'-'));
  const home = path.join(dir, 'happy');
  const workspace = path.join(dir, 'workspace');
  const proofWorkspace = engine==='agy' ? path.join(dir, 'remote-workspace') : workspace;
  const terminal = 'hh-test-' + randomUUID();
  const marker = randomUUID();
  const expectedContent = marker + '\n';
  const tmux = (...args) => run('tmux', ['-L',terminal,...args]);
  const launcher = engine==='codex' ? [path.join(root,'scripts/start-codex.sh')] : [path.join(root,'scripts/start-engine.sh'),engine];
  await mkdir(workspace);
  if (engine==='agy') {
    await run('git',['init','--quiet',workspace]);
    await run('git',['init','--quiet',proofWorkspace]);
  }
  const isolatedCli = {env:{...process.env,HAPPY_HOME_DIR:home,PATH:cliPath},timeout:15000};
  let remoteSessionId;
  const capture = async () => (await tmux('capture-pane','-p','-t',terminal)).stdout;
  try {
    await tmux('new-session', '-d', '-s', terminal, '-x', '100', '-y', '50',
      'env', 'PATH='+cliPath, 'HAPPY_HARMONY_HOME=' + home, 'HAPPY_HARMONY_CLI='+cli, ...launcher, workspace);
    await expect.poll(async()=> (await capture()).includes('Mobile App'), { timeout:30000, message:'CLI offers Mobile App pairing' }).toBe(true);
    await tmux('send-keys', '-t', terminal, '1');
    await expect.poll(async()=> (await capture()).includes('happy://terminal?'), { timeout:30000, message:'CLI displays terminal QR' }).toBe(true);
    const screen=await capture();
    const url=readTerminalQr(screen);
    // Compare without putting a one-time pairing URL in test output.
    expect(url===screen.match(/happy:\/\/terminal\?[A-Za-z0-9_-]+/)?.[0]).toBeTruthy();
    await page.setViewportSize({ width: 390, height: 844 });
    // Inject the result at the same boundary as Huawei Scan Kit on the phone.
    await page.addInitScript(url => {
      let account, scanResult;
      window.HarmonyRandom = {
        eraseDeviceData() {},
        saveAccount(server,secret) {account={server,secret};return true;},
        loadServer() {return account?.server || '';},
        loadAccount(server) {return account?.server===server ? account.secret : '';},
        scanTerminal(id) {
          scanResult = { id, url };
          window.dispatchEvent(new CustomEvent('harmony-scan', { detail: { id } }));
          return true;
        },
        takeScanResult(id) {
          if (scanResult?.id !== id) return '';
          const result = scanResult;
          scanResult = null;
          return JSON.stringify({ url: result.url });
        }
      };
    }, url);
    await page.goto('/');
    await page.getByRole('button',{name:'同意并使用'}).click();
    await page.locator('#start-scan').click();
    await expect(page.locator('#badge')).toHaveText('真实后端', { timeout: 30000 });
    const session = page.getByRole('button', { name: /在线.*workspace/ }).first();
    await expect(session).toBeVisible({ timeout: 60000 });
    await session.click();
    await expect(page.locator('#session-detail')).toContainText(workspace);
    await expect(page.locator('#session-detail')).toContainText(engine);
    if (engine==='agy') {
      const prefix = marker.slice(0,8);
      await page.locator('#draft').fill('只回答两段拼接的字符串。第一段是 '+prefix+'，第二段是 HARMONY，无需调用工具。');
      await page.locator('#send').click();
      await expect(page.locator('.message.agent').filter({hasText:prefix+'HARMONY'}).last()).toBeVisible({timeout:90000});
      await page.locator('#classic-compose').click();
      const sheet = page.locator('#classic-sheet');
      const agent = sheet.locator('[data-id=agent]');
      await expect(agent.locator('option[value=agy]')).toHaveText('Antigravity');
      await agent.selectOption('agy');
      await sheet.locator('[data-id=path]').fill(proofWorkspace);
      await sheet.locator('[data-id=spawn]').click();
      await expect(page.locator('#session-detail')).toContainText(proofWorkspace,{timeout:60000});
      remoteSessionId = await page.locator('#sessions .session[aria-pressed="true"]').getAttribute('data-session-id');
      await expect(page.locator('#session-detail')).toContainText('agy');
      if (await sheet.isVisible()) await page.locator('#classic-dismiss').click();
    }
    const tool = engine==='claude' ? '仅使用 Write 工具。' : '';
    await page.locator('#draft').fill(tool+'请在当前工作目录创建 proof.txt。文件内容只写这一行：' + marker + '，并保留一个行末换行。完成后回复“文件已写入”。');
    await page.locator('#send').click();
    await expect.poll(async () => {
      if (engine==='claude') {
        const errors=page.locator('.message.agent pre');
        if(await errors.filter({hasText:/API Error[^\n]*\b(401|403)\b|token has been revoked/i}).count())
          throw Error('Claude Code reported an authentication failure to the phone; renew the server login and rerun.');
        if(await errors.filter({hasText:/API Error[^\n]*\b429\b|credit balance is too low/i}).count())
          throw Error('Claude Code reported a quota or billing limit to the phone.');
      }
      const approve = page.getByRole('button', { name: '允许', exact: true }).first();
      if (await approve.isVisible() && await approve.isEnabled()) {
        if (engine==='agy') throw Error('Unexpected permission request from Antigravity print mode');
        if (engine==='claude') {
          const permission=page.locator('#permissions .permission').filter({has:approve});
          const name=await permission.locator('summary').textContent();
          const data=JSON.parse(await permission.locator('pre').textContent());
          if(name!=='Write' || data.file_path!==path.join(workspace,'proof.txt') || data.content!==expectedContent)
            throw Error('Claude requested a tool or write outside this test task');
        }
        await approve.click();
      }
      return readFile(path.join(proofWorkspace, 'proof.txt'), 'utf8').catch(() => '');
    }, { timeout: 100000, intervals: [1000, 2000] }).toBe(expectedContent);
    await expect(page.locator('.message.agent pre').filter({ hasText: '文件已写入' }).last()).toBeVisible({ timeout: 50000 });
  } finally {
    if (remoteSessionId) await run(cli,['daemon','stop-session',remoteSessionId],isolatedCli).catch(()=>{});
    await tmux('kill-server').catch(() => {});
    await run(cli, ['daemon', 'stop'], isolatedCli).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}

test('手机扫描服务器 CLI 配对码后，通过 Codex 创建文件', {tag:'@live'}, async ({ page }) => {
  test.skip(process.env.HH_TERMINAL_LIVE !== '1', '需要本机 happy、已登录的 Codex、tmux 和线上 relay');
  await verifyTerminal(page,'codex');
});

test('手机扫描服务器 CLI 配对码后，通过 Claude Code 创建文件', {tag:'@live'}, async ({ page }) => {
  test.skip(process.env.HH_CLAUDE_TERMINAL_LIVE !== '1', '需要本机 happy、已登录的 Claude Code、tmux 和线上 relay');
  await verifyTerminal(page,'claude');
});

test('手机从 CLI 配对 Antigravity，在机器上远程新建会话并写入文件', {tag:'@live'}, async ({page}) => {
  test.skip(process.env.HH_AGY_TERMINAL_LIVE !== '1', '需要支持 agy 的 Happy CLI、已登录的 Antigravity CLI、tmux 和线上 relay');
  await verifyTerminal(page,'agy');
});
