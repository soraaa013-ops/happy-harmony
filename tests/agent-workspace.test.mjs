import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { b64, unb64 } from '../client/src/crypto.js';
import { openDocument } from '../client/src/agent-documents.js';
import { uploadVaultFile } from '../client/src/agent-workspace.js';

test('编辑一段文档会与另一处并发修改合并，并保留原标记、评论和新增段落', () => {
  const source = new Y.Doc(),
    fragment = source.getXmlFragment('document');
  const group = new Y.XmlElement('blockGroup'),
    block = new Y.XmlElement('blockContainer');
  const para = new Y.XmlElement('paragraph'),
    text = new Y.XmlText();
  source.getMap('threads').set('note', '保留评论');
  fragment.push([group]);
  group.push([block]);
  block.push([para]);
  para.push([text]);
  text.insert(0, 'Alpha 测试', { bold: {} });
  const mobile = openDocument({ update: b64(Y.encodeStateAsUpdate(source)) });
  text.insert(text.length, ' 🤝');
  mobile.replace(mobile.runs[0], 'Alpha 新测试');
  mobile.append('新段落');
  Y.applyUpdate(source, unb64(mobile.update()));
  Y.applyUpdate(source, unb64(mobile.update()));
  assert.equal(
    text
      .toDelta()
      .map((op) => op.insert)
      .join(''),
    'Alpha 新测试 🤝'
  );
  assert.deepEqual(text.toDelta()[0].attributes.bold, {});
  assert.equal(source.getMap('threads').get('note'), '保留评论');
  assert.equal(group.length, 2);
  mobile.close();
  source.destroy();
});

test('Vault 按服务器 Content-Range 上传二进制，拒绝错误偏移', async () => {
  const file = new Blob([new Uint8Array(1024 * 1024 + 3).fill(9)]);
  const calls = [];
  const agent = {
    async request(path, opts) {
      if (path === '/v0/vault-uploads') return { upload: { id: 'test', received: 0 } };
      assert.equal(opts.body[0], 9);
      calls.push(opts.headers['Content-Range']);
      return { upload: { id: 'test', received: calls.length === 1 ? 1024 * 1024 : file.size } };
    }
  };
  assert.equal(await uploadVaultFile(agent, file, () => {}), 'test');
  assert.deepEqual(calls, ['bytes 0-1048575/1048579', 'bytes 1048576-1048578/1048579']);
  await assert.rejects(
    uploadVaultFile({ request: async () => ({ upload: { id: 'test', received: 0 } }) }, file, () => {}),
    /上传进度/
  );
});

import { authorizedPage, readPlugins } from '../client/src/agent-admin.js';
test('区分 Host 与 Cloud 的插件目录，并保留普通成员已安装的个人功能', async () => {
  const missing = () => Object.assign(Error('missing'), { status: 404 });
  const host = await readPlugins(async (path) =>
    path.endsWith('/available')
      ? { plugins: [{ pluginId: 'skill' }], sources: [] }
      : { plugins: [{ id: 'install' }] }
  );
  assert.equal(host.cloud, false);
  assert.equal(host.installs[0].id, 'install');
  const cloud = await readPlugins(async (path) => {
    if (path.endsWith('/available')) throw missing();
    if (path.endsWith('/installations')) throw Object.assign(Error('forbidden'), { status: 403 });
    return { plugins: [{ kind: 'feature', id: 'pipelines', installed: true }] };
  });
  assert.equal(cloud.cloud, true);
  assert.equal(cloud.canManage, false);
  assert.equal(cloud.installs[0].plugin, 'pipelines');
  assert.equal(
    await readPlugins(async () => {
      throw missing();
    }),
    null
  );
  assert.equal(
    authorizedPage('https://login.example.com/start?state=opaque'),
    'https://login.example.com/start?state=opaque'
  );
  for (const input of ['javascript:alert(1)', 'http://example.com', 'https://foo@bar.com/'])
    assert.throws(() => authorizedPage(input));
});

test('富文本、嵌套块、重叠评论与并发编辑在 Yjs 合并后保持完整', () => {
  const source = new Y.Doc();
  const empty = () => ({ update: b64(Y.encodeStateAsUpdate(source)) });
  const initial = openDocument(empty());
  initial.append('A🌿BCD');
  initial.append('待核对', 'checkListItem');
  Y.applyUpdate(source, unb64(initial.update()));
  initial.close();
  const group = source.getXmlFragment('document').get(0);
  const unknown = new Y.XmlElement('blockContainer'),
    custom = new Y.XmlElement('customBlock'),
    raw = new Y.XmlText();
  group.push([unknown]);
  unknown.push([custom]);
  custom.push([raw]);
  raw.insert(0, '扩展块内容', { privateStyle: { n: 1 } });
  const team = openDocument(empty(), 'team-a'),
    other = openDocument(empty(), 'team-b');
  assert.equal(team.runs.length, 2);
  assert.deepEqual(team.skipped, ['customBlock']);
  team.format(team.runs[0], 1, 3, 'bold');
  team.format(team.runs[0], 3, 4, 'link', 'https://example.org/');
  team.comments.create(team.runs[0], 0, 3, '评论一');
  other.comments.create(other.runs[0], 1, 4, '评论二');
  other.replace(other.runs[0], 'A🌿BCD远端');
  team.append('子标题', 'heading', { level: 2, parent: team.runs[0] });
  team.runs.find(run=>run.type==='checkListItem').element.setAttribute('checked',true);
  for (const editor of [team, other]) {
    Y.applyUpdate(source, unb64(editor.update()));
    editor.close();
  }
  const merged = openDocument(empty(), 'team-a');
  assert.equal(merged.runs[0].value, 'A🌿BCD远端');
  assert.equal(merged.runs[1].value, '子标题');
  assert.equal(merged.runs[1].element.getAttribute('level'), 2);
  assert.equal(merged.runs[2].element.getAttribute('checked'), true);
  assert.deepEqual(raw.toDelta(), [{ insert: '扩展块内容', attributes: { privateStyle: { n: 1 } } }]);
  const emoji = merged.runs[0].node.toDelta().find((r) => r.insert === '🌿');
  assert.deepEqual(emoji.attributes.bold, {});
  assert.equal(Object.keys(emoji.attributes).filter((k) => /^comment--[A-Za-z0-9+/]{8}$/.test(k)).length, 2);
  const threads = merged.comments.list();
  assert.equal(threads.length, 2);
  const first = threads.find((t) => t.comments[0].text === '评论一');
  assert.equal(first.comments[0].author, 'team-a');
  merged.comments.reply(first.id, '我的回复');
  merged.comments.resolve(first.id, true);
  merged.format(merged.runs[0], 1, 3, 'bold');
  assert.equal(merged.runs[0].node.toDelta().find((r) => r.insert === '🌿').attributes.bold, undefined);
  Y.applyUpdate(source, unb64(merged.update()));
  const reader = openDocument(empty());
  const reopened = reader.comments.list().find((t) => t.id === first.id);
  assert.deepEqual(
    reopened.comments.map((c) => c.text),
    ['评论一', '我的回复']
  );
  assert.equal(reopened.resolved, true);
  assert.throws(() => reader.comments.reply(first.id, '无身份'), /团队用户/);
  for (const editor of [merged, reader]) editor.close();
  source.destroy();
});

test('合入服务器向量差量时保留选区和并发评论，仅提交本机更新，可按原结构插入同级块',()=>{
  const server=new Y.Doc(), empty=()=>({update:b64(Y.encodeStateAsUpdate(server))});
  const seed=openDocument(empty());seed.append('共同段落');Y.applyUpdate(server,unb64(seed.update()));seed.close();
  const phone=openDocument(empty(),'phone'),peer=openDocument(empty(),'peer');
  try{
    phone.replace(phone.runs[0],'共同段落（本机）');
    phone.comments.create(phone.runs[0],0,2,'本机选区');
    const saved=phone.selectionAnchor(phone.runs[0],0,2);
    const outgoing=phone.update();
    peer.replace(peer.runs[0],'前置：共同段落');
    peer.comments.create(peer.runs[0],3,5,'远端意见');
    Y.applyUpdate(server,unb64(peer.update()));
    const diff={update:b64(Y.encodeStateAsUpdate(server,unb64(phone.stateVector())))};
    assert.equal(phone.applyServer(diff),true);
    assert.equal(phone.applyServer(diff),false);
    assert.equal(phone.update(),outgoing);
    const target=phone.runs[0];
    assert.equal(target.value,'前置：共同段落（本机）');
    assert.deepEqual(phone.selectionOffsets(target.node,saved),[3,5]);
    const overlap=target.node.toDelta().find(span=>span.insert==='共同');
    assert.equal(Object.keys(overlap.attributes).filter(key=>key.startsWith('comment--')).length,2);
    assert.equal(phone.comments.list().length,2);
    const original=target.container.getAttribute('id');
    phone.append('之前','paragraph',{position:'before',parent:target});
    phone.appendTable(1,2,target,'after');
    assert.deepEqual(phone.entries.map(entry=>entry.type),['paragraph','paragraph','table']);
    assert.equal(phone.runs[1].container.getAttribute('id'),original);
    Y.applyUpdate(server,unb64(phone.update()));phone.acknowledged();assert.equal(phone.dirty(),false);
    const reader=openDocument(empty());
    try{assert.equal(reader.runs[1].value,'前置：共同段落（本机）');assert.equal(reader.comments.list().length,2);}
    finally{reader.close();}
  }finally{phone.close();peer.close();server.destroy();}
});

import { chatFiles } from '../client/src/agent-chat-files.js';
test('会话工作区对比重命名和单侧变更，对重发的相同文件检查服务器摘要', async () => {
  const calls = [];
  const client = {
    request: async (route, options = {}) => {
      calls.push(route);
      if (route.includes('/file-revision?')) return { content: b64(new TextEncoder().encode('one\nsame\n')) };
      if (route.includes('/file?path='))
        return { content: b64(new TextEncoder().encode('two\nsame\n')), hash: 'bad' };
      if (options.method === 'PUT') {
        assert.equal(options.body.expectedHash, null);
        throw Object.assign(Error('exists'), { status: 409 });
      }
      throw Error('未知路由');
    }
  };
  const api = chatFiles(client, 'work');
  const { patch } = await api.diff('rev00', { path: 'new.txt', previousPath: 'old.txt', status: 'renamed' });
  assert.match(patch, /\n-one\n\+two\n same/);
  assert.equal(calls[0], '/v0/workspaces/work/file-revision?revision=rev00&path=old.txt');
  assert.equal(calls[1], '/v0/workspaces/work/file?path=new.txt');
  calls.length = 0;
  await api.diff('rev00', { path: 'added.txt', status: 'added' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0], '/v0/workspaces/work/file?path=added.txt');
  await assert.rejects(api.upload(new Blob(['data']), '.happy-uploads/msg/data.txt'), /其他内容/);
  await assert.rejects(api.readFile('../sensitive'), /当前项目/);
});

import { rigCatalog, spawnRigWorkspace } from '../client/src/rig-workspaces.js';
test('经典 Rig 工作区使用机器目录与许可，等待服务器期间复用同一创建请求', async () => {
  const machine = {
    id: 'rig',
    metadata: {
      machineKind: 'rig',
      siblingMachineId: 'cli',
      capabilities: { newSession: true, worktrees: true },
      models: [{ providerId: 'p', id: 'm', thinkingLevels: ['low'] }],
      operatingModes: [{ code: 'restricted' }]
    }
  };
  const project = { id: 'proj', name: '演示' },
    workspace = { id: 'ws', name: '分支' };
  const sessions = [
    { metadata: { machineId: 'cli', path: '/checkout', project, workspace } },
    { metadata: { machineId: 'elsewhere', path: '/other', project: { id: 'private' } } },
    { metadata: { path: '/old', lifecycleState: 'archived', project: { id: 'old' } } }
  ];
  const { targets } = rigCatalog(machine, sessions);
  assert.deepEqual(
    targets.map((v) => v.target),
    [
      { kind: 'project', id: 'proj' },
      { kind: 'newWorkspace', projectId: 'proj' },
      { kind: 'workspace', id: 'ws' }
    ]
  );
  assert.equal(rigCatalog({ id: 'm', metadata: {} }, sessions), null);
  const request = {
    type: 'happy-agent-spawn',
    target: targets[1].target,
    clientRequestId: 'retry-id',
    agentConfiguration: {
      type: 'happy-agent',
      permissionMode: 'restricted',
      providerId: 'p',
      modelId: 'm',
      effort: 'low'
    }
  };
  let calls = 0;
  const client = {
    encryptedRpc: async (id, key, method, payload) => {
      assert.equal(method, 'spawn-happy-session');
      assert.equal(id, 'rig');
      assert.equal(payload, request);
      return ++calls === 1
        ? { type: 'pending', clientRequestId: 'retry-id', retryAfterMs: 120 }
        : { type: 'success', sessionId: 'new' };
    }
  };
  assert.deepEqual(
    await spawnRigWorkspace(
      client,
      machine,
      request,
      () => true,
      async (delay) => assert.equal(delay, 250)
    ),
    { type: 'success', sessionId: 'new' }
  );
  assert.equal(calls, 2);
});

test('表格单元格保留合并属性与格式，并合并另一位编辑者的更新',()=>{
  const source=new Y.Doc();
  const state=()=>({update:b64(Y.encodeStateAsUpdate(source))});
  const first=openDocument(state());
  assert.throws(()=>first.appendTable(21,1), /行数和列数/);
  const table=first.appendTable(2,2);
  first.replace(table.rows[0][0].content[0],'名称');
  first.replace(table.rows[1][0].content[0],'内容');
  first.format(table.rows[1][0].content[0],0,2,'bold');
  table.rows[0][0].element.setAttribute('colspan',2);
  Y.applyUpdate(source,unb64(first.update()));
  const a=openDocument(state()), b=openDocument(state());
  a.replace(a.entries[0].rows[1][0].content[0],'新内容');
  b.replace(b.entries[0].rows[0][1].content[0],'备注');
  for(const editor of [a,b,a]) Y.applyUpdate(source,unb64(editor.update()));
  const roundtrip=openDocument(state()), rows=roundtrip.entries[0].rows;
  assert.equal(rows[0][0].element.nodeName,'tableHeader');
  assert.equal(rows[0][0].element.getAttribute('colspan'),2);
  assert.equal(rows[0][1].content[0].value,'备注');
  assert.equal(rows[1][0].content[0].value,'新内容');
  assert.deepEqual(rows[1][0].content[0].node.toDelta().at(-1).attributes.bold,{});
  for(const editor of [first,a,b,roundtrip]) editor.close();
  source.destroy();
});

import {configurationChanges} from '../client/src/run-configuration.js';
test('运行配置变化按记录展示，用目录名称并隐藏首条与已淘汰的等价权限',()=>{
  const base={modelId:'a',providerId:'p',providerType:'codex',effort:'medium',permissionMode:'workspace_write',account:{id:'one',label:'工作'}};
  const modes=[{modelId:'a',providerId:'p',modelName:'A1',tiers:[{id:null,label:'标准'},{id:'fast',label:'快速'}]}];
  assert.deepEqual(configurationChanges({before:null,after:base},modes),[]);
  assert.deepEqual(configurationChanges({before:base,after:{...base,permissionMode:'auto'}},modes),[]);
  assert.deepEqual(configurationChanges({before:base,after:{...base,account:{id:'two',label:'个人'},permissionMode:'full_access',serviceTier:'fast'}},modes),['账户 工作 → 个人','权限 自动 → 完全访问','速度 标准 → 快速']);
  assert.deepEqual(configurationChanges({before:base,after:{...base,modelId:'b',providerType:'other',providerId:'two'}},modes),['模型 A1 → b']);
});
