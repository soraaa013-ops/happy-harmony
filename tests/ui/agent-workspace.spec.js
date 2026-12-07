import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';

const source = buildSync({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
    import { mountAgentWorkspace } from './client/src/agent-workspace.js';
    mountAgentWorkspace(document.body, {request: async (path, options) => {
      const result=await window.fixtureAgent(path, options || {});
      if (result?.fixtureError) throw Object.assign(Error('HTTP '+result.fixtureError),{status:result.fixtureError});
      return result;
    }});
  `
  },
  bundle: true,
  write: false
}).outputFiles[0].text;

test('Cloud 插件按角色安装、配置并通过系统浏览器发起 OAuth，卸载先确认', async ({ page }) => {
  const catalog = {
    id: 'fixture',
    name: '测试服务',
    description: '只供本地测试',
    auth: {
      methods: [
        {
          id: 'key',
          label: '凭据',
          type: 'fields',
          fields: [{ key: 'token', label: '令牌', secret: true, required: true }]
        },
        { id: 'oauth', label: '登录', type: 'oauth', scopes: ['read'] }
      ]
    }
  };
  let installed = false,
    configured = false;
  await page.exposeFunction('fixtureAgent', async (path, opt) => {
    if (path === '/v0/plugins/available') return { fixtureError: 404 };
    if (path === '/v0/plugins') return { plugins: [catalog] };
    const base = '/v0/plugins/installations';
    if (path === base && opt.method === 'POST') {
      expect(opt.body).toEqual({ plugin: 'fixture' });
      installed = true;
      return { installation: { id: 'i1' } };
    }
    if (path === base)
      return {
        canManage: true,
        installations: installed
          ? [{ id: 'i1', plugin: 'fixture', status: configured ? 'active' : 'needsSetup' }]
          : []
      };
    if (path === base + '/i1/configure') {
      expect(opt.body).toEqual({ method: 'key', values: { token: 'test-only' } });
      configured = true;
      return {};
    }
    if (path === base + '/i1/connect') return { authorizeUrl: 'https://example.org/oauth' };
    if (path === base + '/i1' && opt.method === 'DELETE') {
      installed = false;
      return {};
    }
    if (path === base + '/i1') return { connections: [] };
    throw Error('Unrecognized fixture route');
  });
  await page.goto('about:blank');
  await page.evaluate(() => {
    window.HarmonyRandom = {
      openExternal: (url) => {
        window.openedExternal = url;
      }
    };
  });
  await page.addScriptTag({ content: source });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.getByText('Agent 工作区', { exact: true }).click();
  await button('插件').click();
  await button('测试服务').click();
  await button('安装插件').click();
  await button('测试服务 · needsSetup').click();
  await page.getByText('凭据', { exact: true }).click();
  await page.getByLabel('令牌').fill('test-only');
  await button('保存配置').click();
  await button('测试服务 · active').click();
  await page.getByText('登录', { exact: true }).click();
  await button('获取授权链接').click();
  await button('在系统浏览器中授权').click();
  expect(await page.evaluate(() => window.openedExternal)).toBe('https://example.org/oauth');
  await button('授权后刷新连接').click();
  await page.getByText('卸载插件', { exact: true }).click();
  expect(installed).toBe(true);
  await button('确认卸载插件').click();
  await expect(page.getByText('暂无已安装插件')).toBeVisible();
  expect(installed).toBe(false);
});

test('经典 Rig 机器按发布的项目新建工作区，重试使用同一请求并进入会话', async ({ page }) => {
  const script = buildSync({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
    import {mountMachines} from './client/src/machines-ui.js';
    const m={machineKind:'rig',capabilities:{worktrees:true,newSession:true},models:[{id:'model',providerId:'p',thinkingLevels:['low']}],operatingModes:[{code:'read_only'}]};
    let selected=null;
    const client={token:'fixture',sessions:new Map([['s',{metadata:{machineId:'machine',project:{id:'p1',name:'项目甲'},path:'/tmp/p1'}}]]),
      crypto:{dataKey:()=>null,decrypt:v=>v},
      request:async()=>[{id:'machine',active:true,metadata:m}],
      encryptedRpc:async(id,key,method,payload)=>{
        window.rigCalls.push({id,method,payload});
        return window.rigCalls.length===1?{type:'pending',clientRequestId:payload.clientRequestId,retryAfterMs:250}:{type:'success',sessionId:'new-session'};
      }};
    window.rigCalls=[];
    mountMachines({getClient:()=>client,getSession:()=>selected,refresh:async()=>{},notice:()=>{},openSession:async id=>{selected={id};window.openedSession=id;}}).update();
  `
    },
    bundle: true,
    write: false
  }).outputFiles[0].text;
  await page.goto('about:blank');
  await page.setContent(
    '<section id="workspace"><div class="toolbar"></div></section><section id="chat"><div class="chat-head"></div></section>'
  );
  await page.addScriptTag({ content: script });
  await page.getByText('机器与新会话', { exact: true }).click();
  await page.getByText('Happy Agent 项目与工作区', { exact: true }).click();
  await page.getByLabel('启动目标').selectOption({ label: '新工作区 · 项目甲' });
  await page.getByRole('button', { name: '启动工作区会话' }).click();
  await expect.poll(() => page.evaluate(() => window.openedSession)).toBe('new-session');
  const calls = await page.evaluate(() => window.rigCalls);
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(calls[1]);
  expect(calls[0].payload).toMatchObject({
    type: 'happy-agent-spawn',
    target: { kind: 'newWorkspace', projectId: 'p1' },
    agentConfiguration: {
      type: 'happy-agent',
      permissionMode: 'read_only',
      providerId: 'p',
      modelId: 'model',
      effort: 'low'
    }
  });
});
