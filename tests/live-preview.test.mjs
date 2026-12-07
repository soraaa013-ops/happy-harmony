import test from 'node:test';
import assert from 'node:assert/strict';
import { openLivePreview, liveAddress } from '../client/src/live-preview.js';

test('live artifacts guard their pinned machine origin, route requests through the selected HTTP artifact only and drop closed views', async (t) => {
  const old = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    globalThis.window = old;
  });
  let live = { url: 'http://localhost:5173/app/?mode=dev', networkId: 'original' };
  let inView = true,
    token = 'test-token',
    id;
  const calls = [],
    results = [];
  const record = { number: 1, title: 'Preview', live };
  const agent = {
    credentials: { origin: 'https://paired.example', deviceToken: token },
    request: async (path) => {
      if (path === '/v0/artifacts/app') return { artifact: { id: 'app', live } };
      if (path === '/v0/health') return { capabilities: { webSocketTunnels: true } };
      throw Error(path);
    }
  };
  const bridge = {
    liveOpen: (session, title, path) => {
      id = session;
      assert.equal(path, '/app/?mode=dev');
    },
    liveRemote: (session, key, cfg) => calls.push([key, JSON.parse(cfg)]),
    liveFinish: (...args) => results.push(args)
  };
  await openLivePreview(agent, 'app', record, () => inView, bridge);
  const emit = (key, path) =>
    window.dispatchEvent(
      new CustomEvent('harmony-live', { detail: { id, request: JSON.stringify([key, path]) } })
    );
  emit('1', '/app.js');
  emit('2', '//unrelated.example');
  inView = false;
  emit('3', '/private');
  assert.deepEqual(calls, [
    [
      '1',
      {
        origin: 'https://paired.example',
        artifact: 'app',
        site: 'http://localhost:5173',
        bearer: token
      }
    ]
  ]);
  assert.deepEqual(
    results.map((e) => [e[1], e[2]]),
    [
      ['2', 502],
      ['3', 502]
    ]
  );
  window.dispatchEvent(new CustomEvent('harmony-live', { detail: { id, request: null } }));
  emit('4', '/never');
  assert.equal(results.length, 2);
  live = { ...live, url: 'http://localhost:8080/' };
  await assert.rejects(
    openLivePreview(agent, 'app', record, () => true, bridge),
    /地址已变更/
  );
  assert.throws(
    () => liveAddress({ url: 'http://demo:password@localhost/', networkId: 'n' }),
    /地址无效/
  );
  assert.throws(() => liveAddress({ url: 'https://localhost/', networkId: 'n' }), /HTTPS/);
});

test('native live refresh checks loaded code, handles network recovery and reloads once for an edit', async (t) => {
  const { liveResourceHarness } = await import('./fixtures/live-resources.mjs');
  const reads = [];
  const h = liveResourceHarness((key, path) => reads.push({ key, path }));
  const { resources } = h;
  t.after(() => resources.close());
  const load = (path, mime, body, main = false) => {
    const reply = h.request(path, main);
    assert.equal(reads.at(-1).path, path);
    h.respond(reads.at(-1).key, 200, mime, body);
    assert.equal(reply.ready, true);
    assert.equal(reply.status, 200);
  };
  load('/app/?mode=dev', 'text/html', '<link href="app.css">', true);
  load('/app/app.css', 'text/css', 'p{color:red}');
  load('/app/module.ts?v=1', 'application/javascript', 'export const n=1');
  load('/data.json', 'application/json', '{}');
  load('/data', 'text/html', '<p>XHR</p>');
  load('/logo.png', 'image/png', 'image');
  load('/large.js', 'text/javascript', Buffer.alloc(512 * 1024 + 1));
  assert.equal(h.request('https://outside.example').status, 403);
  assert.equal(h.request('/app/app.css', false, 'POST').status, 403);
  const initial = reads.length;
  h.tick();
  assert.equal(reads.length, initial);
  let reloads = 0;
  resources.setAutoRefresh(() => { reloads++; });
  const probe = (expected) => {
    const before = reads.length;
    h.tick();
    assert.equal(reads.length, before + 1);
    assert.equal(reads.at(-1).path, expected);
    return reads.at(-1).key;
  };
  const entry = probe('/app/?mode=dev');
  h.tick();
  assert.equal(reads.length, initial + 1);
  h.respond(entry, 200, 'text/html', '<link href="app.css">');
  h.respond(probe('/app/app.css'), 502, 'text/plain');
  h.respond(probe('/app/module.ts?v=1'), 200, 'application/javascript', 'export const n=1');
  h.respond(probe('/app/?mode=dev'), 200, 'text/html', '<link href="app.css">');
  assert.equal(reloads, 0);
  h.respond(probe('/app/app.css'), 200, 'text/css', 'p{color:tan}');
  assert.equal(reloads, 1);
  const beforeReload = reads.length;
  h.tick();
  assert.equal(reads.length, beforeReload);
});

test('live refresh drops stale probes on navigation, pause and close, and detects deleted stylesheets', async (t) => {
  const { liveResourceHarness } = await import('./fixtures/live-resources.mjs');
  const reads = [];
  const h = liveResourceHarness((key, path) => reads.push({ key, path }));
  const { resources } = h;
  t.after(() => resources.close());
  let reloads = 0;
  const listen = () => resources.setAutoRefresh(() => { reloads++; });
  const startPage = (path) => {
    h.request(path, true);
    h.respond(reads.at(-1).key, 200, 'text/html', 'page');
  };
  const probe = () => { h.tick(); return reads.at(-1).key; };
  startPage('/one');
  listen();
  const first = probe();
  startPage('/two');
  h.respond(first, 404, 'text/plain');
  const second = probe();
  assert.equal(reads.at(-1).path, '/two');
  resources.setAutoRefresh();
  h.respond(second, 200, 'text/html', 'new');
  const pausedCount = reads.length;
  h.tick();
  assert.equal(reads.length, pausedCount);
  assert.equal(reloads, 0);
  listen();
  h.request('/styles.css');
  h.respond(reads.at(-1).key, 200, 'text/css', 'p{}');
  h.respond(probe(), 200, 'text/html', 'page');
  h.respond(probe(), 410, 'text/plain');
  assert.equal(reloads, 1);
  startPage('/three');
  const last = probe();
  resources.close();
  h.respond(last, 200, 'text/html', 'new');
  assert.equal(reloads, 1);
  const closedCount = reads.length;
  h.tick();
  assert.equal(reads.length, closedCount);
});

test('a delayed style update cannot refresh a new document or forward an expired revision to the tunnel',async t=>{
  const {liveResourceHarness}=await import('./fixtures/live-resources.mjs');
  const reads=[];
  const h=liveResourceHarness((key,path)=>reads.push({key,path}));
  t.after(()=>h.resources.close());
  h.request('/theme.css');
  h.respond(reads.at(-1).key,200,'text/css','body{}');
  let next,finish,reloads=0;
  h.resources.setAutoRefresh(()=>reloads++,(src,prev,url)=>{
    assert.equal(src,prev);
    next=url;
    return new Promise(resolve=>{finish=resolve;});
  });
  h.tick();
  h.respond(reads.at(-1).key,200,'text/css','body{color:red}');
  const before=reads.length;
  const revision=h.request(next);
  assert.equal(revision.status,200);
  assert.equal(new TextDecoder().decode(revision.bytes),'body{color:red}');
  assert.equal(h.request(next,false,'POST').status,403);
  assert.equal(h.request(next,true).status,410);
  assert.equal(reads.length,before);
  h.request('/new',true);
  h.respond(reads.at(-1).key,200,'text/html','<h1>new document</h1>');
  const after=reads.length;
  finish(false);
  await Promise.resolve();
  assert.equal(reloads,0);
  assert.equal(h.request(next).status,410);
  assert.equal(reads.length,after);
});
