import { t } from './locale.js';
import { mountRigWorkspaces } from './rig-workspaces.js';
import { listMachines, spawnSession, resumeSession, stopSession, forkSource, forkSession, rewindPoints, patchMetadata, messageOptions, removeMachine, disposeSession, stopDaemon } from './machines.js';

const agents = ['codex', 'claude', 'gemini', 'openclaw'];
const codexModes = [['default','默认审批'],['read-only','只读'],['safe-yolo','工作区自动执行'],['yolo','完全访问']];
const claudeModes = [['default','默认审批'],['acceptEdits','允许编辑'],['plan','计划'],['bypassPermissions','跳过审批']];
const agyModes = [['default','默认审批'],['bypassPermissions','跳过审批']];

export function mountMachines({ getClient, getSession, refresh, openSession, notice }) {
  const manager = document.createElement('details');
  manager.className = 'terminal-panel';
  manager.innerHTML = `<summary>机器与新会话</summary>
    <label>服务器 <select data-id="machine"></select></label><button data-id="reload">刷新机器</button>
    <p data-id="machine-info" class="hint"></p>
    <label>机器名称 <input data-id="name" maxlength="120"></label><button data-id="rename">保存名称</button>
    <button data-id="stop-daemon">停止机器服务</button><button data-id="remove-machine">删除离线机器</button>
    <label>开发目录 <input data-id="path" placeholder="/home/ubuntu/project" spellcheck="false"></label>
    <label>开发助手 <select data-id="agent"></select></label><button data-id="spawn">新建会话</button><details data-id="rig-projects" hidden></details>`;
  document.querySelector('#workspace .toolbar').after(manager);
  const panel = document.createElement('details');
  panel.innerHTML = `<summary>会话设置</summary>
    <label>会话名称 <input data-id="session-name" maxlength="160"></label>
    <label>模型 <input data-id="model" list="hh-machine-models" placeholder="使用服务器默认模型" spellcheck="false"></label>
    <datalist id="hh-machine-models"></datalist>
    <label>推理强度 <input data-id="effort" list="hh-efforts" placeholder="跟随模型默认值"></label>
    <datalist id="hh-efforts"><option value="low"><option value="medium"><option value="high"><option value="xhigh"></datalist>
    <label>权限 <select data-id="mode"></select></label><button data-id="save">保存会话设置</button>
    <button data-id="resume">恢复会话</button><button data-id="end">结束会话进程</button>
    <button data-id="archive">归档会话</button><button data-id="remove-session">永久删除会话</button>
    <div data-id="fork-tools"><button data-id="load-points">获取历史节点</button>
    <select data-id="points" aria-label="分支起点"></select><button data-id="fork">创建分支会话</button></div>`;
  document.querySelector('#chat .chat-head').after(panel);
  const field = id => manager.querySelector('[data-id="' + id + '"]') || panel.querySelector('[data-id="' + id + '"]');
  const select = field('machine');
  let rows = [], currentSession, activeOps = new Set(), generation = 0, pointsSession;
  const displayRig = mountRigWorkspaces(field('rig-projects'), { getClient, chosen, onOpen:open });
  let ask = null;
  function confirmAction(host, text, label, action) {
    ask?.remove();
    const box = document.createElement('div');
    const message = document.createElement('p'), yes = document.createElement('button'), no = document.createElement('button');
    message.textContent = text; yes.textContent = label; no.textContent = t('取消');
    box.append(message, yes, no); host.append(box); ask = box;
    yes.onclick = () => { box.remove(); ask = null; void action(); };
    no.onclick = () => { box.remove(); ask = null; };
  }
  function operation(id, handler) {
    const run = async () => {
      const client = getClient(), button = field(id), epoch = generation, busy = activeOps;
      if (!client?.token || busy.has(id)) return;
      busy.add(id); button.disabled = true;
      const valid = () => client === getClient() && epoch === generation;
      try { await handler(client, valid); }
      catch (e) { if (valid()) notice(e.message || '操作失败'); }
      finally { busy.delete(id); if (valid()) { button.disabled = false; controls(); } }
    };
    field(id).onclick = run;
    return run;
  }
  function chosen() { return rows.find(m => m.id === select.value); }
  function controls() {
    const machine = chosen();
    field('rename').disabled = !machine || machine.locked || activeOps.has('rename');
    field('stop-daemon').hidden = !machine?.active || !!machine?.locked;
    field('remove-machine').hidden = !machine || !!machine.active;
    field('spawn').disabled = !machine?.active || machine.locked || !field('agent').value || activeOps.has('spawn');
  }
  function displayMachine() {
    const machine = chosen(), meta = machine?.metadata || {};
    field('machine-info').textContent = machine ? [machine.locked ? '无法解密' : machine.active ? '在线' : '离线',meta.platform,meta.happyCliVersion,meta.host].filter(Boolean).join(' · ') : '尚未发现机器。请在服务器启动 Happy。';
    field('name').value = meta.displayName || '';
    const available = agents.filter(a => !meta.cliAvailability || meta.cliAvailability[a] === true);
    if (meta.cliAvailability?.agy === true) available.push('agy');
    field('agent').replaceChildren(...available.map(s => new Option(s === 'agy' ? 'Antigravity' : s, s)));
    displayRig();
    controls();
  }
  async function load(client, valid) {
    const latest = await listMachines(client);
    if (!valid()) return;
    const previous = select.value;
    rows = latest;
    select.replaceChildren(...rows.map(m => new Option((m.active ? '● ' : '○ ') + (m.metadata?.displayName || m.metadata?.host || m.id), m.id)));
    if (rows.some(m => m.id === previous)) select.value = previous;
    else if (rows.some(m => m.active && !m.locked)) select.value = rows.find(m => m.active && !m.locked).id;
    displayMachine();
  }
  const reload = operation('reload', load);
  manager.ontoggle = () => { if (manager.open) void reload(); };
  select.onchange = () => { ask?.remove(); displayMachine(); };
  operation('rename', async (c, valid) => {
    await patchMetadata(c, chosen(), 'machine', { displayName: field('name').value.trim() || null });
    if (valid()) { await load(c, valid); notice('机器名称已保存'); }
  });
  async function open(result, valid) {
    if (!valid()) return;
    if (result.type !== 'success') throw Error('服务器未启动会话');
    for (let attempt = 0; attempt < 4 && valid(); attempt++) {
      await refresh();
      if (!valid()) return;
      await openSession(result.sessionId);
      if (getSession()?.id === result.sessionId) return;
      await new Promise(resolve => setTimeout(resolve, 700));
    }
    if (valid()) notice('会话已启动，请在列表刷新后选择新会话');
  }
  let approved = null;
  const spawn = operation('spawn', async (c, valid) => {
    const m = chosen(), path = field('path').value.trim(), agent = field('agent').value;
    const approval = approved; approved = null;
    const result = await spawnSession(c, m, path, agent, approval?.id === m.id && approval.path === path && approval.agent === agent);
    if (!valid()) return;
    if (result.type === 'requestToApproveDirectoryCreation') {
      confirmAction(manager, '将在 ' + (m.metadata.host || m.id) + ' 创建目录 ' + result.directory, '创建目录并启动', () => {
        if (valid()) { approved = { id: m.id, path, agent }; return spawn(); }
      });
    } else await open(result, valid);
  });
  async function ownMachine(c, session) {
    if (!session?.metadata?.machineId) throw Error('会话未提供所属机器');
    const list = await listMachines(c);
    const m = list.find(m => m.id === session.metadata.machineId);
    if (!m || m.locked || !m.active) throw Error('会话所属机器未连接');
    return m;
  }
  operation('save', async (c, valid) => {
    const session = getSession();
    await patchMetadata(c, session, 'session', { name: field('session-name').value.trim() || null, modelMode: field('model').value.trim() || null,
      permissionMode: field('mode').value || null, effortLevel: field('effort').value.trim() || null });
    if (valid()) { notice('会话设置已保存，下次发送时生效'); await refresh(); }
  });
  operation('resume', async (c, valid) => {
    const s = getSession(), m = await ownMachine(c, s);
    if (!valid()) return;
    await open(await resumeSession(c, m, s, messageOptions(s)), valid);
  });
  operation('end', async (c, valid) => {
    const s = getSession();
    confirmAction(panel, '结束此会话在服务器上的进程？', '结束进程', async () => {
      try {
        if (!valid() || getSession()?.id !== s.id) return;
        const m = await ownMachine(c, s);
        if (!valid()) return;
        await stopSession(c, m, s);
        if (valid()) { notice('机器已接收结束进程请求'); await refresh(); }
      } catch (e) { if (valid()) notice(e.message); }
    });
  });
  operation('load-points', async (c, valid) => {
    const s = getSession(), m = await ownMachine(c, s);
    const points = await rewindPoints(c, m, s);
    if (valid() && s.id === getSession()?.id) {
      pointsSession = s.id;
      field('points').replaceChildren(new Option('当前完整历史',''), ...points.map(p => new Option(p.text, p.id)));
    }
  });
  operation('fork', async (c, valid) => {
    const s = getSession(), cut = pointsSession === s.id && field('points').value, m = await ownMachine(c, s);
    if (valid()) await open(await forkSession(c, m, s, cut), valid);
  });
  function confirmMutation(button, host, getTarget, describe, mutate) {
    operation(button, async (client, valid) => {
      const target = getTarget();
      if (!target) return;
      confirmAction(host, describe(target), field(button).textContent, async () => {
        if (!valid() || getTarget()?.id !== target.id || activeOps.has(button)) return;
        activeOps.add(button); field(button).disabled = true;
        try {
          await mutate(client, target);
          if (valid()) {
            await refresh();
            if (host === manager) await load(client, valid);
            notice('服务器已确认操作');
          }
        } catch (e) { if (valid()) notice(e.message); }
        finally { if (valid()) { activeOps.delete(button); field(button).disabled = false; controls(); } }
      });
    });
  }
  confirmMutation('stop-daemon', manager, chosen, m => '停止 ' + (m.metadata.host || m.id) + ' 的 Happy 服务？再次启动需要登录服务器。', stopDaemon);
  confirmMutation('remove-machine', manager, chosen, m => '从账户删除机器 ' + (m.metadata.host || m.id) + '？', removeMachine);
  confirmMutation('archive', panel, getSession, () => '将这个会话在服务器中标记为非活动？', (c,s) => disposeSession(c,s,false));
  confirmMutation('remove-session', panel, getSession, () => '永久删除此会话的消息与记录？', (c,s) => disposeSession(c,s,true));
  function update() {
    const s = getSession(), loggedIn = !!getClient()?.token;
    manager.hidden = !loggedIn; panel.hidden = !s || !loggedIn;
    if (!s || !loggedIn) { currentSession = null; return; }
    field('resume').hidden = s.active; field('end').hidden = !s.active;
    field('fork-tools').hidden = !forkSource(s);
    if (currentSession === s.id && panel.open) return;
    if (currentSession !== s.id) {
      ask?.remove(); ask = null; panel.open = false; pointsSession = null;
      field('points').replaceChildren(new Option('当前完整历史', ''));
    }
    currentSession = s.id;
    const metadata = s.metadata;
    field('session-name').value = metadata.name || '';
    field('model').value = metadata.modelMode || '';
    field('effort').value = metadata.effortLevel || '';
    panel.querySelector('#hh-machine-models').replaceChildren(...(Array.isArray(metadata.models) ? metadata.models : []).filter(m => typeof m.code === 'string').map(m => new Option(m.value || m.code,m.code)));
    let modes = claudeModes;
    if (metadata.flavor === 'codex') modes = codexModes;
    if (metadata.flavor === 'agy') modes = agyModes;
    field('mode').replaceChildren(new Option('跟随服务器',''), ...modes.map(([value,label]) => new Option(label,value)));
    if (metadata.permissionMode && !modes.some(([key]) => key === metadata.permissionMode)) {
      field('mode').add(new Option(metadata.permissionMode,metadata.permissionMode));
    }
    field('mode').value = metadata.permissionMode || '';
  }
  function reset() {
    generation++; currentSession = null; pointsSession = null; rows = []; approved = null;
    ask?.remove(); ask = null; manager.open = false; panel.open = false; activeOps = new Set();
    for (const input of [...manager.querySelectorAll('input'), ...panel.querySelectorAll('input')]) input.value = '';
    for (const b of [...manager.querySelectorAll('button'), ...panel.querySelectorAll('button')]) b.disabled = false;
    select.replaceChildren(); field('points').replaceChildren(); panel.querySelector('#hh-machine-models').replaceChildren(); displayMachine();
    manager.hidden = true; panel.hidden = true;
  }
  reset();
  return { update, reset, messageOptions: () => messageOptions(getSession()) };
}
