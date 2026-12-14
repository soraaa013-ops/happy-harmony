import * as Y from 'yjs';
import { b64, unb64 } from '../../client/src/crypto.js';
import { test, expect } from '@playwright/test';
import { buildSync } from 'esbuild';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { uploadAgentFile } from '../../client/src/agent-media.js';

function localTransport(state, token) {
  return (route, { method = 'GET', body, headers = {}, responseType } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          socketPath: path.join(state, 'agent/server.sock'),
          path: route,
          method,
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...headers }
        },
        (res) => {
          const parts = [];
          res.on('data', (p) => parts.push(p));
          res.on('error', reject);
          res.on('end', () => {
            const bytes = Buffer.concat(parts);
            if (res.statusCode >= 300)
              return reject(Object.assign(Error('Agent HTTP ' + res.statusCode), { status: res.statusCode }));
            try {
              resolve(responseType === 'bytes' ? bytes : bytes.length ? JSON.parse(bytes) : {});
            } catch (e) {
              reject(e);
            }
          });
        }
      );
      req.on('error', reject);
      req.end(body instanceof Uint8Array ? body : body === undefined ? undefined : JSON.stringify(body));
    });
}

test('真实 Happy Agent 的文档、待办、Vault、日历、监控和分段附件', {tag:'@live'}, async ({ page }) => {
  const binary = process.env.HH_WORKSPACE_AGENT_BINARY;
  test.skip(!binary || process.platform === 'win32', '提供 Happy Agent 官包的绝对可执行路径以运行此项');
  test.setTimeout(150000);
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'happy-workspace-live-'));
  const state = path.join(fixture, '.happy');
  const proc = spawn(path.resolve(binary), ['run'], {
    cwd: fixture,
    stdio: 'ignore',
    env: { ...process.env, HAPPY_HOME_DIR: state }
  });
  const exited = once(proc, 'exit').catch(() => {});
  try {
    let read;
    await expect
      .poll(
        async () => {
          try {
            const token = (await readFile(path.join(state, 'agent/token'), 'utf8')).trim();
            read = localTransport(state, token);
            return (await read('/v0/health')).ready;
          } catch {
            return false;
          }
        },
        { timeout: 35000 }
      )
      .toBe(true);
    let loseDocumentAck=false,deleteBlockBeforePost=false,deletedBlockId,documentPath;
    const docWrites=[];
    const browserRequest=async (route, options) => {
      if (options.bytesBase64) {
        options.body = Buffer.from(options.bytesBase64, 'base64');
        delete options.bytesBase64;
      }
      try {
        if(deleteBlockBeforePost && route.endsWith('/updates') && options.method==='POST'){
          deleteBlockBeforePost=false;
          documentPath=route.slice(0,-'/updates'.length);
          const latest=await read(documentPath+'/state'), remote=new Y.Doc();
          try {
            Y.applyUpdate(remote,unb64(latest.update));
            const group=remote.getXmlFragment('document').get(0);
            deletedBlockId=group.get(0).getAttribute('id');
            const vector=Y.encodeStateVector(remote);
            group.delete(0);
            await read(route,{method:'POST',body:{mutationId:'h'+randomBytes(12).toString('hex').slice(1),update:b64(Y.encodeStateAsUpdate(remote,vector))}});
          }finally{remote.destroy();}
        }
        const r = await read(route, options);
        if(route.endsWith('/updates') && options.method==='POST'){
          docWrites.push({body:options.body,seq:r.seq});
          if(loseDocumentAck){loseDocumentAck=false;return {wireError:'模拟回执断线'};}
        }
        return options.responseType === 'bytes' ? { wireBytes: Buffer.from(r).toString('base64') } : r;
      } catch (e) {
        return { wireError: e.message, status: e.status };
      }
    };
    await page.exposeFunction('workspaceAgent',browserRequest);
    const source = buildSync({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
      import { mountAgentWorkspace } from './client/src/agent-workspace.js';
      import { b64,unb64 } from './client/src/crypto.js';
      import { mountChatWorkspace } from './client/src/agent-chat-files.js';
      const agent = {request:async(path,options={})=>{
        if(options.body instanceof Uint8Array) options={...options,bytesBase64:b64(options.body),body:undefined};
        const result=await window.workspaceAgent(path,options);
        if(result?.wireError)throw Object.assign(Error(result.wireError),{status:result.status});
        return result?.wireBytes?unb64(result.wireBytes):result;
      }};
      mountAgentWorkspace(document.body,agent);
      window.openTestWorkspace=id=>{
        const draft=document.createElement('textarea');draft.id='workspace-draft';document.body.append(draft);
        mountChatWorkspace(document.body,agent,id,draft,()=>true);
      };
    `
      },
      bundle: true,
      write: false
    }).outputFiles[0].text;
    await page.goto('about:blank');
    await page.addScriptTag({ content: source });
    const button = (name) => page.getByRole('button', { name, exact: true });
    await page.getByText('Agent 工作区', { exact: true }).click();
    await button('文稿与清单').click();
    await button('新建文档').click();
    await page.getByLabel('标题', { exact: true }).fill('文稿验证');
    await page.getByLabel('初始 Markdown').fill('原文');
    await button('创建').click();
    await button('文稿验证 · rich_document').click();
    await expect(page.locator('pre')).toContainText('原文');
    await button('编辑当前文档').click();
    const textBox = page.getByLabel('段落', { exact: true }).first();
    await textBox.focus();
    await textBox.evaluate((el) => el.setSelectionRange(0, 2));
    await button('粗体').click();
    await expect(page.locator('strong')).toHaveText('原文');
    await page.getByLabel('新块类型').selectOption('heading2');
    await page.getByLabel('追加新段落').fill('新增段落');
    await button('保存文档').click();
    await expect(page.locator('pre')).toContainText('## 新增段落');
    await expect(page.locator('pre')).toContainText('**原文**');
    await button('编辑当前文档').click();
    await page.getByLabel('新块类型').selectOption('table');
    await button('插入块').click();
    await page.getByLabel('第 1 行第 1 格').fill('交付项');
    await page.getByLabel('第 2 行第 1 格').fill('表格回归');
    await button('保存文档').click();
    await expect(button('编辑当前文档')).toBeVisible();
    await button('编辑当前文档').click();
    await expect(page.getByLabel('第 2 行第 1 格')).toHaveValue('表格回归');
    await expect(page.getByLabel('第 1 行第 1 格')).toHaveValue('交付项');
    // The Agent socket stays reachable without a default internet route.
    await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
    const peer=await page.context().newPage();
    try {
      await peer.exposeFunction('workspaceAgent',browserRequest);
      await peer.goto('about:blank');await peer.addScriptTag({content:source});
      const peerButton=name=>peer.getByRole('button',{name,exact:true});
      await peer.getByText('Agent 工作区',{exact:true}).click();await peerButton('文稿与清单').click();
      await peerButton('文稿验证 · rich_document').click();await peerButton('编辑当前文档').click();
      await textBox.fill('原文 手机');await textBox.evaluate(el=>el.setSelectionRange(0,2));
      await peer.getByLabel('段落',{exact:true}).first().fill('协作者：原文');
      await peerButton('保存文档').click();await expect(peerButton('编辑当前文档')).toBeVisible();
      await page.bringToFront();
      await expect(textBox).toHaveValue('协作者：原文 手机',{timeout:12000});
      await expect(textBox).toBeFocused();
      expect(await textBox.evaluate(el=>[el.selectionStart,el.selectionEnd])).toEqual([4,6]);
      await page.getByLabel('新块类型').selectOption('paragraph');
      await page.getByLabel('新块位置').selectOption('before');await page.getByLabel('追加新段落').fill('引言');
      await button('插入块').click();
      await expect(page.getByLabel('段落',{exact:true}).first()).toHaveValue('引言');
      loseDocumentAck=true;
      await button('保存文档').click();await expect(page.getByText('模拟回执断线',{exact:true})).toBeVisible();
      await button('保存文档').click();await expect(button('编辑当前文档')).toBeVisible();
      expect(docWrites.at(-1)).toEqual(docWrites.at(-2));
      await peerButton('编辑当前文档').click();
      await expect(peer.getByLabel('段落',{exact:true}).nth(1)).toHaveValue('协作者：原文 手机');
      await expect(peer.getByLabel('第 2 行第 1 格')).toHaveValue('表格回归');
      await button('编辑当前文档').click();await textBox.fill('仅本机写好的引言');
      deleteBlockBeforePost=true;await button('保存文档').click();
      await expect(page.getByLabel('本机保留的文字')).toHaveValue('仅本机写好的引言');
      await expect(page.getByLabel('段落',{exact:true}).first()).toHaveValue('协作者：原文 手机');
      await button('追加为新段落').click();await button('保存文档').click();
      await expect(button('编辑当前文档')).toBeVisible();
      const verify=new Y.Doc();
      try {
        Y.applyUpdate(verify,unb64((await read(documentPath+'/state')).update));
        const top=verify.getXmlFragment('document').get(0).toArray();
        expect(top.some(node=>node.getAttribute('id')===deletedBlockId)).toBe(false);
        expect(top.at(-1).get(0).get(0).toString()).toBe('仅本机写好的引言');
      }finally{verify.destroy();}
    }finally{await peer.close();}
    await read('/v0/artifacts', {
      method: 'POST',
      body: {
        id: 'h7k2m9q4w1e5t8y3u6i0o2p5',
        type: 'gen_ui',
        title: '卡片验证',
        files: [
          {
            path: 'index.genui.json',
            text: JSON.stringify({
              genui: 1,
              fallback: 'Revenue card',
              root: { type: 'stat', id: 'revenue', label: 'Revenue', value: '123' }
            })
          }
        ]
      }
    });
    await button('文稿与清单').click();
    await button('卡片验证 · gen_ui').click();
    await button('版本 1').click();
    await button('打开交互预览').click();
    await expect(page.getByRole('dialog').getByText('Revenue', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('123', { exact: true })).toBeVisible();
    await button('关闭').click();
    await button('文稿与清单').click();
    await button('新建待办清单').click();
    await page.getByLabel('标题', { exact: true }).fill('清单验证');
    await button('创建').click();
    await button('清单验证 · todo').click();
    await page.getByLabel('新事项').fill('待办测试');
    await button('添加').click();
    await page.getByText('待办测试', { exact: true }).first().click();
    await button('标记完成').click();
    await button('已完成').click();
    await expect(page.getByText('待办测试', { exact: true }).first()).toBeVisible();
    await button('Vault').click();
    await page.getByLabel('Vault 名称').fill('Vault 验证');
    await button('新建 Vault').click();
    await button('Vault 验证').click();
    await page
      .getByLabel('选择上传文件')
      .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('verify vault') });
    await button('上传文件').click();
    await page.getByText('notes.txt', { exact: true }).click();
    await button('查看文件与版本').click();
    await button('预览 v1').click();
    await expect(page.locator('pre')).toContainText('verify vault');
    await button('文稿与清单').click();
    await button('新建日历').click();
    await page.getByLabel('标题', { exact: true }).fill('日历验证');
    await button('创建').click();
    await button('日历验证 · calendar').click();
    await button('新建日程').click();
    const now = new Date(),
      day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), '15'].join('-');
    await page.getByLabel('日程标题').fill('测试会议');
    await page.getByLabel('开始时间').fill(day + 'T09:15');
    await page.getByLabel('结束时间').fill(day + 'T10:15');
    await button('创建日程').click();
    await expect(page.getByRole('button', { name: /测试会议/ })).toBeVisible();
    await button('服务器监控').click();
    const setup = button('启用监控面板');
    await expect(setup.or(page.locator('h4'))).toBeVisible();
    if (await setup.isVisible()) await setup.click();
    await expect(page.locator('h4')).toBeVisible();
    const repo = path.join(fixture, 'example');
    await mkdir(repo);
    execFileSync('git', ['init', '--quiet', '-b', 'main'], { cwd: repo });
    await writeFile(path.join(repo, 'example.txt'), 'before\n');
    execFileSync('git', ['add', 'example.txt'], { cwd: repo });
    execFileSync(
      'git',
      ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'fixture'],
      { cwd: repo }
    );
    await writeFile(path.join(repo, 'example.txt'), 'after\n');
    const { project } = await read('/v0/projects', { method: 'POST', body: { path: repo } });
    await expect
      .poll(async () => {
        try {
          return (await read('/v0/workspaces/' + project.id + '/file-tree?limit=50')).entries.some(
            (e) => e.path === 'example.txt'
          );
        } catch {
          return false;
        }
      })
      .toBe(true);
    await page.evaluate((id) => window.openTestWorkspace(id), project.id);
    await page.getByText('会话工作区文件', { exact: true }).click();
    await button('浏览工作区文件').click();
    await button('example.txt').click();
    await expect(page.locator('pre').filter({ hasText: 'after' }).first()).toBeVisible();
    await button('引用到消息').click();
    await expect(page.locator('#workspace-draft')).toHaveValue('./example.txt');
    await button('工作区 Git 变更').click();
    const { git } = await read('/v0/workspaces/' + project.id + '/git');
    if (git.comparison === 'ready') {
      await button('修改 · example.txt').click();
      await expect(page.getByRole('table', { name: '统一差异' })).toContainText('-before');
      await expect(page.getByRole('table', { name: '统一差异' })).toContainText('+after');
      await button('切换并排 / 统一').click();
      await expect(page.getByRole('table', { name: '并排差异' })).toBeVisible();
    } else {
      await expect(page.getByText('服务器无法比较此仓库', { exact: true })).toBeVisible();
    }

    await page
      .getByLabel('上传到会话工作区')
      .setInputFiles({ name: 'mobile.txt', mimeType: 'text/plain', buffer: Buffer.from('手机文件') });
    await button('上传并引用到消息').click();
    await expect(page.locator('#workspace-draft')).toHaveValue(
      /example.txt \.\/\.happy-uploads\/.+\/1-mobile.txt/
    );
    const sentPath = (await page.locator('#workspace-draft').inputValue()).split(' ')[1].slice(2);
    expect(await readFile(path.join(repo, sentPath), 'utf8')).toBe('手机文件');
    const boot = await read('/v0/bootstrap/desktop'),
      agentPath = '/v0/agents/' + boot.bots[0].agent.id;
    for (const fallback of [false, true]) {
      const bytes = randomBytes(2 * 1024 * 1024 + 131);
      const partHeaders = [];
      const client = {
        request: async (url, opt) => {
          if (fallback && url.includes('/attachments/'))
            throw Object.assign(Error('旧版本没有分段接口'), { status: 404 });
          partHeaders.push(opt.headers?.['Content-Range']);
          return read(url, opt);
        }
      };
      const sent = await uploadAgentFile(
        client,
        agentPath,
        new File([bytes], '测试附件.txt', { type: 'text/plain' }),
        () => true
      );
      const restored = await read(agentPath + '/attachments/' + sent.attachment, { responseType: 'bytes' });
      expect(restored.equals(bytes)).toBe(true);
      expect(partHeaders.length).toBe(fallback ? 1 : 4);
    }
  } finally {
    proc.kill('SIGTERM');
    let timeout;
    await Promise.race([
      exited,
      new Promise((resolve) => {
        timeout = setTimeout(resolve, 10000);
      })
    ]);
    clearTimeout(timeout);
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill('SIGKILL');
      await exited;
    }
    await rm(fixture, { recursive: true, force: true });
  }
});
