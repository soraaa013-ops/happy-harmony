import { operationId } from './agent-documents.js';

function supported(machine) {
  const meta = machine?.metadata;
  return (
    !!meta &&
    (meta.machineKind === 'rig' ||
      meta.rigOnly === true ||
      meta.client?.id === 'rig' ||
      meta.cliAvailability?.rig === true) &&
    meta.capabilities?.newSession === true
  );
}

export function rigCatalog(machine, sessions) {
  if (!supported(machine)) return null;
  const meta = machine.metadata,
    models = [],
    projects = new Map(),
    workspaces = new Map();
  const ids = new Set([machine.id, meta.siblingMachineId].filter(Boolean));
  for (const model of meta.models || []) {
    const providerId = model.providerId || model.provider?.id,
      modelId = model.id || model.code;
    if (providerId && modelId)
      models.push({
        providerId,
        modelId,
        label: (model.name || model.value || modelId) + ' · ' + providerId,
        levels: model.thinkingLevels || [],
        defaultEffort: model.defaultThinkingLevel
      });
  }
  for (const { metadata: m } of sessions) {
    if (
      !m?.project?.id ||
      !m.path ||
      m.task ||
      m.bot ||
      m.lifecycleState === 'archived' ||
      (m.machineId && !ids.has(m.machineId))
    )
      continue;
    projects.set(m.project.id, m.project);
    if (m.workspace?.id) workspaces.set(m.workspace.id, { ...m.workspace, projectId: m.project.id });
  }
  const targets = [];
  for (const [id, p] of projects) {
    targets.push({ label: '项目 · ' + (p.name || id), target: { kind: 'project', id } });
    if (meta.capabilities.worktrees)
      targets.push({
        label: '新工作区 · ' + (p.name || id),
        target: { kind: 'newWorkspace', projectId: id }
      });
    for (const w of workspaces.values())
      if (w.projectId === id)
        targets.push({ label: '工作区 · ' + (w.name || w.id), target: { kind: 'workspace', id: w.id } });
  }
  return {
    models,
    targets,
    modes: (meta.operatingModes || []).filter((m) => m.code),
    defaults: meta.defaults || {}
  };
}

export async function spawnRigWorkspace(
  client,
  machine,
  payload,
  alive,
  wait = (ms) => new Promise((r) => setTimeout(r, ms))
) {
  for (let i = 0; i <= 20; i++) {
    if (!alive()) return null;
    const result = await client.encryptedRpc(machine.id, machine.key, 'spawn-happy-session', payload);
    if (result?.type === 'success' && result.sessionId) return result;
    if (result?.type !== 'pending' || result.clientRequestId !== payload.clientRequestId)
      throw Error(result?.errorMessage || result?.error || '机器未返回有效的启动结果');
    if (i < 20)
      await wait(
        Math.max(
          250,
          Math.min(
            10000,
            result.retryAfterMs || machine.metadata?.sessionCreation?.pendingRetryAfterMs || 1000
          )
        )
      );
  }
  throw Error('机器仍在初始化，点击启动可继续等待同一会话');
}

export function mountRigWorkspaces(host, { getClient, chosen, onOpen }) {
  let request,
    epoch = 0;
  function draw() {
    const client = getClient(),
      machine = chosen(),
      catalog = rigCatalog(machine, client?.sessions?.values() || []);
    const current = ++epoch;
    host.replaceChildren();
    host.hidden = !catalog;
    if (!catalog) {
      request = null;
      return;
    }
    const title = document.createElement('summary');
    title.textContent = 'Happy Agent 项目与工作区';
    host.append(title);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    function select(caption, entries) {
      const control = document.createElement('select'),
        label = document.createElement('label');
      label.textContent = caption;
      control.replaceChildren(...entries.map(([value, name]) => new Option(name, value)));
      label.append(control);
      host.append(label);
      return control;
    }
    const { models, modes, defaults, targets } = catalog;
    const target = select(
      '启动目标',
      targets.map((t, i) => [i, t.label])
    );
    const model = select(
      '工作区模型',
      models.map((m, i) => [i, m.label])
    );
    const mode = select(
      '工作区权限',
      modes.map((m) => [m.code, m.value || m.code])
    );
    const effort = select('工作区推理强度', []);
    const defaultModel = models.findIndex(
      (m) => m.providerId === defaults.providerId && m.modelId === defaults.modelId
    );
    if (defaultModel >= 0) model.value = String(defaultModel);
    if (modes.some((m) => m.code === defaults.permissionMode)) mode.value = defaults.permissionMode;
    function levels() {
      const m = models[model.selectedIndex];
      effort.replaceChildren(...(m?.levels || []).map((v) => new Option(v, v)));
      if (m?.levels.includes(m.defaultEffort)) effort.value = m.defaultEffort;
    }
    levels();
    model.onchange = levels;
    const spawn = document.createElement('button');
    spawn.type = 'button';
    spawn.textContent = '启动工作区会话';
    spawn.disabled = !machine.active || machine.locked || !models.length || !modes.length || !targets.length;
    if (!targets.length) status.textContent = '这台机器的活动会话尚未发布项目';
    host.append(spawn, status);
    spawn.onclick = async () => {
      const alive = () => client === getClient() && epoch === current && chosen()?.id === machine.id;
      spawn.disabled = true;
      try {
        const selected = models[model.selectedIndex];
        if (!selected?.levels.includes(effort.value)) throw Error('机器没有发布可用的推理强度');
        const command = {
          type: 'happy-agent-spawn',
          target: targets[target.selectedIndex].target,
          agentConfiguration: {
            type: 'happy-agent',
            modelId: selected.modelId,
            providerId: selected.providerId,
            permissionMode: mode.value,
            effort: effort.value
          }
        };
        const signature = JSON.stringify([machine.id, command]);
        if (request?.signature !== signature)
          request = { signature, payload: { ...command, clientRequestId: operationId() } };
        status.textContent = '正在等待服务器启动…';
        const result = await spawnRigWorkspace(client, machine, request.payload, alive);
        if (result && alive()) {
          request = null;
          status.textContent = '会话已启动';
          await onOpen(result, alive);
        }
      } catch (e) {
        if (alive()) status.textContent = e.message;
      } finally {
        if (alive()) spawn.disabled = false;
      }
    };
  }
  return draw;
}
