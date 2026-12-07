import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource} from '@zxing/library';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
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

test('手机扫描服务器 CLI 配对码后，通过 Codex 创建文件', async ({ page }) => {
  test.skip(process.env.HH_TERMINAL_LIVE !== '1', '需要本机 happy、已登录的 Codex、tmux 和线上 relay');
  test.setTimeout(240000);
  const root = process.cwd();
  const cli = process.env.HH_TERMINAL_CLI || 'happy';
  if (cli!=='happy' && (!path.isAbsolute(cli) || path.basename(cli)!=='happy')) throw Error('HH_TERMINAL_CLI must be the absolute path to the happy executable');
  // tmux may have started before this test, with a different PATH.
  const cliPath=(cli==='happy'?'':path.dirname(cli)+path.delimiter)+process.env.PATH;
  const state = path.join(root, '.demo');
  await mkdir(state, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(path.join(state, 'phone-test-'));
  const home = path.join(dir, 'happy');
  const workspace = path.join(dir, 'workspace');
  const terminal = 'hh-test-' + randomUUID();
  const marker = randomUUID();
  await mkdir(workspace);
  const capture = async () => (await run('tmux', ['capture-pane', '-p', '-t', terminal])).stdout;
  try {
    await run('tmux', ['new-session', '-d', '-s', terminal, '-x', '100', '-y', '50',
      'env', 'PATH='+cliPath, 'HAPPY_HARMONY_HOME=' + home, path.join(root, 'scripts/start-codex.sh'), workspace]);
    await expect.poll(capture, { timeout: 30000 }).toContain('Mobile App');
    await run('tmux', ['send-keys', '-t', terminal, '1']);
    await expect.poll(capture, { timeout: 30000 }).toContain('happy://terminal?');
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
    await page.locator('#draft').fill('请在当前工作目录创建 proof.txt。文件内容只写这一行：' + marker + '。完成后回复“文件已写入”。');
    await page.locator('#send').click();
    await expect.poll(async () => {
      const approve = page.getByRole('button', { name: '允许', exact: true }).first();
      if (await approve.isVisible()) await approve.click();
      return (await readFile(path.join(workspace, 'proof.txt'), 'utf8').catch(() => '')).trim();
    }, { timeout: 100000, intervals: [1000, 2000] }).toBe(marker);
    await expect(page.locator('.message.agent pre').filter({ hasText: '文件已写入' }).last()).toBeVisible({ timeout: 50000 });
  } finally {
    await run('tmux', ['kill-session', '-t', terminal]).catch(() => {});
    await run(cli, ['daemon', 'stop'], { env: { ...process.env, HAPPY_HOME_DIR: home }, timeout: 15000 }).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});
