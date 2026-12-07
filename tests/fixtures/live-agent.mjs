import http from 'node:http';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { checkDiscovery } from './discovery-check.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
const binary = process.argv[2]?.includes('/') ? path.resolve(process.argv[2]) : process.argv[2],
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'hh-live-agent-check-')),
  state = path.join(home, '.happy');
const discovery = process.argv.includes('--discovery');
let calls = 0,
  published;
let stylesheet = 'p { color: red }';
let appScript = 'window.fixtureVersion = 1;';
const site = http.createServer((req, res) => {
  if (req.headers.authorization || req.headers.cookie) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (req.url === '/style.css') {
    res.setHeader('Content-Type', 'text/css');
    res.end(stylesheet);
    return;
  }
  if (req.url === '/app.js') {
    res.setHeader('Content-Type', 'text/javascript');
    res.end(appScript);
    return;
  }
  if (req.url !== '/') { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', 'text/html');
  res.end('<title>isolated development fixture</title><link rel="icon" href="data:,">' +
    '<link rel="stylesheet" href="/style.css"><script src="/app.js"></script><p>Preview</p><input id="draft">');
});
site.listen(0, '127.0.0.1');
await once(site, 'listening');
const url = 'http://127.0.0.1:' + site.address().port + '/';
const llm = http.createServer(async (req, res) => {
  try {
    const buffers = [];
    for await (const c of req) buffers.push(c);
    if (req.url === '/v1/models') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }));
    }
    const body = JSON.parse(Buffer.concat(buffers));
    calls++;
    const tool = body.tools?.find((x) => x?.function?.name === 'create_artifact');

    const args = JSON.stringify(discovery
      ? { type: 'markdown', title: 'Discovery fixture', content: '# Message index fixture' }
      : { type: 'html', title: 'Fixture', url });
    const call = {
      index: 0,
      id: 'call_fixture',
      type: 'function',
      function: { name: 'create_artifact', arguments: args }
    };
    const first = tool && !body.messages.some((m) => m.role === 'tool');
    const data = first
      ? { role: 'assistant', tool_calls: [call] }
      : { role: 'assistant', content: 'Finished.' };
    if (body.stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      const chunk = (delta, reason) =>
        'data: ' +
        JSON.stringify({
          id: 'chatcmpl-fixture',
          object: 'chat.completion.chunk',
          created: 1750000000,
          model: 'fixture',
          choices: [{ index: 0, delta, finish_reason: reason }]
        }) +
        '\n\n';
      res.end(chunk(data, null) + chunk({}, first ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n');
    } else {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          id: 'chatcmpl-fixture',
          object: 'chat.completion',
          created: 1750000000,
          model: 'fixture',
          choices: [{ index: 0, message: data, finish_reason: first ? 'tool_calls' : 'stop' }],
          usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 }
        })
      );
    }
  } catch (e) {
    console.log('fixture endpoint', e.message);
    res.end();
  }
});
llm.listen(0, '127.0.0.1');
await once(llm, 'listening');
await fs.mkdir(path.join(home, 'happy/config'), { recursive: true });
await fs.writeFile(
  path.join(home, 'happy/config/happy.toml'),
  '[providers.fixture]\ntype="openai_compatible"\nname="Local test"\nenabled=true\nbase_url="http://127.0.0.1:' +
    llm.address().port +
    '/v1"\napi_key="test"\nmodels=["fixture"]\n'
);
const proc = spawn(binary, ['run'], {
  cwd: home,
  env: { PATH: process.env.PATH, HOME: home, HAPPY_HOME_DIR: state },
  stdio: 'ignore'
});
let token,
  socket = path.join(state, 'agent/server.sock');
const read = (route, body, method = body ? 'POST' : 'GET') =>
  new Promise((ok, bad) => {
    const req = http.request(
      {
        socketPath: socket,
        path: route,
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
      },
      (res) => {
        const b = [];
        res.on('data', (c) => b.push(c));
        res.on('end', () => {
          try {
            const obj = JSON.parse(Buffer.concat(b));
            if (res.statusCode >= 300) {
              bad(Object.assign(Error(route + ' ' + res.statusCode + ' ' + JSON.stringify(obj).slice(0, 280)), {status:res.statusCode}));
              return;
            }
            ok(obj);
          } catch (e) {
            bad(e);
          }
        });
      }
    );
    req.on('error', bad);
    req.end(body && JSON.stringify(body));
  });
try {
  for (let i = 0; i < 120; i++) {
    try {
      token = (await fs.readFile(path.join(state, 'agent/token'), 'utf8')).trim();
      if ((await read('/v0/health')).ready) break;
    } catch {}
    await pause(250);
  }

  const task = (await read('/v0/tasks', { name: 'Synthetic Preview' })).task;
  const agent = task.agentId || task.agent?.id;
  const marker = 'harmonymessage'+randomBytes(10).toString('hex');
  const sent = await read('/v0/agents/' + agent + '/send', {
    text: discovery ? marker : 'Publish exactly the test live artifact',
    delivery: 'steer',
    mode: {
      providerId: 'fixture',
      modelId: 'fixture',
      effort: 'medium',
      permissionMode: 'full_access',
      serviceTier: null
    }
  });

  if (discovery) {
    await checkDiscovery(read, agent, sent.message.id, marker);
  } else {
    for (let i = 0; i < 50; i++) {
      const x = await read('/v0/artifacts');
      published = x.artifacts?.find((a) => a.live);
      if (published) break;
      await pause(400);
    }
    if (!published) throw Error('测试模型未能发布实时 HTML 作品');
    const v = (await read('/v0/artifacts/' + published.id + '/versions/1')).version;
    if (v.live?.url !== url || !v.live.networkId) throw Error('发布版本未指向测试网站');
    async function getThroughAgent(page) {
      const ws = new WebSocket(
        'ws+unix://' + socket + ':/v0/artifacts/' + published.id + '/proxy/websocket',
        { headers: { Authorization: 'Bearer ' + token } }
      );
      const parts = [];
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          ws.terminate();
          reject(Error('作品 WebSocket 超时'));
        }, 10000);
        const stop = (err) => {
          clearTimeout(timer);
          if (err) reject(err);
          else resolve();
        };
        ws.on('error', () => stop(Error('作品 WebSocket 连接失败')));
        ws.on('close', (code) => stop(code === 1000 ? null : Error('作品 WebSocket 关闭 ' + code)));
        ws.on('open', () => {
          ws.send(
            Buffer.from(
              'GET ' +
                page +
                ' HTTP/1.1\r\nHost: ' +
                new URL(url).host +
                '\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n'
            )
          );
        });
        ws.on('message', (bytes, binary) => {
          if (!binary) return stop(Error('预览预期二进制帧'));
          if (bytes.length) parts.push(bytes);
          else ws.send(Buffer.alloc(0), () => ws.close(1000));
        });
      });
      return Buffer.concat(parts).toString();
    }
    const html = await getThroughAgent(url);
    if (!html.includes('isolated development fixture')) throw Error('作品隧道未返回测试页面');
    const { liveResourceHarness, updateStyleScript } = await import('./live-resources.mjs');
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch();
    const page = await browser.newPage();
    let delivered = Promise.resolve(), navigation = Promise.resolve(), reloads = 0;
    const h = liveResourceHarness((key, resourcePath) => {
      delivered = getThroughAgent(new URL(resourcePath, url).href).then(raw => {
        const end = raw.indexOf('\r\n\r\n');
        const status = /^HTTP\/1\.1 (\d{3}) /.exec(raw);
        const mime = /^content-type: ([\w.+/-]+)/im.exec(raw.slice(0, end));
        if (end < 0 || !status) throw Error('作品隧道的 HTTP 响应无效');
        h.respond(key, Number(status[1]), mime?.[1] || 'text/plain', raw.slice(end + 4));
      });
    });
    try {
      const origin = h.resources.origin();
      await page.route('**/*', async route => {
        const address = new URL(route.request().url());
        if (address.origin !== origin) return route.abort();
        const response = h.request(address.pathname + address.search, route.request().isNavigationRequest());
        if (!response.ready) await delivered;
        const headers = Object.fromEntries(response.headers.map(header => [header.headerKey, header.headerValue]));
        await route.fulfill({ status: response.status, contentType: response.mime, headers, body: Buffer.from(response.bytes) });
      });
      await page.goto(origin + '/');
      const draft = page.locator('#draft');
      await draft.fill('unsent fixture text');
      await draft.focus();
      await page.evaluate(() => { window.fixtureCounter = 17; });
      h.resources.setAutoRefresh(() => { reloads++; navigation = page.reload(); },
        (source, previous, next) => page.evaluate(updateStyleScript(source, previous, next)));
      async function cycle(check) {
        for (let i = 0; i < 12; i++) {
          h.tick();
          await delivered;
          await navigation;
          if (await check()) return;
          await pause(50);
        }
        throw Error('预览页未应用远端资源变更');
      }
      for (let i = 0; i < 3; i++) { h.tick(); await delivered; }
      assert.equal(reloads, 0);
      stylesheet = 'p { color: tan }';
      await cycle(() => page.evaluate(() => getComputedStyle(document.querySelector('p')).color === 'rgb(210, 180, 140)'));
      assert.equal(reloads, 0);
      assert.equal(await draft.inputValue(), 'unsent fixture text');
      assert.equal(await page.evaluate(() => document.activeElement.id === 'draft' && window.fixtureCounter === 17), true);
      console.log('官方作品 WebSocket 隧道 CSS 热更新通过，计算色值已变更，输入、焦点和 JS 计数保持。');
      appScript = 'window.fixtureVersion = 2;';
      await cycle(() => page.evaluate(() => window.fixtureVersion === 2));
      assert.equal(reloads, 1);
      assert.equal(await page.evaluate(() => 'fixtureCounter' in window), false);
      console.log('同一作品隧道的 JavaScript 变更触发一次整页刷新，页面执行第二版脚本。');
    } finally {
      h.resources.close();
      await browser.close();
    }
    const go = spawn(
      process.env.HH_LIVE_GO || 'go',
      ['test', '-run', 'TestPublishedAgentVersion', '-v', 'live.go', 'live_official_test.go'],
      {
        cwd: fileURLToPath(new URL('../../client/tailcat/', import.meta.url)),
        stdio: 'inherit',
        env: {
          ...process.env,
          HH_TEST_SOCKET: socket,
          HH_TEST_TOKEN: token,
          HH_TEST_SITE: site.address().port + '',
          HH_TEST_ARTIFACT: published.id
        }
      }
    );
    const [code] = await once(go, 'exit');
    if (code !== 0) throw Error('Go official transport failed');
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  site.close();
  llm.close();
  proc.kill('SIGTERM');
  await Promise.race([once(proc, 'exit'), pause(1500)]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
  await fs.rm(home, { recursive: true, force: true });
}
