import { b64 } from './crypto.js';

export async function listMachines(client) {
  const rows = await client.request('/v1/machines');
  if (!Array.isArray(rows)) throw Error('无法读取机器列表');
  return rows.map(row => {
    try {
      const key = client.crypto.dataKey(row.dataEncryptionKey);
      return { ...row, key, metadata: row.metadata ? client.crypto.decrypt(row.metadata, key) : {},
        daemon: row.daemonState ? client.crypto.decrypt(row.daemonState, key) : null };
    } catch {
      return { id: row.id, locked: true, metadata: {} };
    }
  });
}

async function machineCall(client, machine, method, params) {
  if (!machine || machine.locked) throw Error('无法读取机器密钥');
  // The relay stores presence at read time. RPC remains authoritative on a stale list.
  const answer = await client.encryptedRpc(machine.id, machine.key, method, params);
  if (answer?.error || answer?.type === 'error') throw Error(answer.error || answer.errorMessage || '机器操作失败');
  return answer;
}

function spawnResult(answer) {
  if (answer?.type === 'success' && answer.sessionId) return answer;
  if (answer?.type === 'requestToApproveDirectoryCreation' && answer.directory) return answer;
  throw Error('机器未返回有效会话');
}

export async function spawnSession(client, machine, directory, agent, approve = false) {
  if (!directory.trim()) throw Error('请输入服务器上的开发目录');
  return spawnResult(await machineCall(client, machine, 'spawn-happy-session', {
    type: 'spawn-in-directory', directory: directory.trim(), agent, approvedNewDirectoryCreation: approve
  }));
}

export async function resumeSession(client, machine, session, options = {}) {
  if (session.metadata?.machineId !== machine?.id) throw Error('请连接这个会话所属的机器');
  const payload = { sessionId: session.id };
  if (options.model) payload.model = options.model;
  if (options.permissionMode) payload.permissionMode = options.permissionMode;
  if (session.key) {
    payload.fallbackReason = 'ok';
    payload.fallback = { metadata: session.metadata, metadataVersion: session.metadataVersion,
      agentStateVersion: session.agentStateVersion, seq: session.seq, encryptionKey: b64(session.key), encryptionVariant: 'dataKey' };
  } else payload.fallbackReason = 'client-has-no-data-key';
  return spawnResult(await machineCall(client, machine, 'resume-happy-session', payload));
}

export async function stopSession(client, machine, session) {
  if (machine?.id !== session.metadata?.machineId) throw Error('请连接这个会话所属的机器');
  await machineCall(client, machine, 'stop-session', { sessionId: session.id });
}

export function forkSource(session) {
  const m = session?.metadata;
  if (!m?.machineId || !m.path) return null;
  if (m.codexThreadId) return { agent: 'codex', idField: 'codexThreadId', id: m.codexThreadId, pointField: 'itemId' };
  if (m.claudeSessionId) return { agent: 'claude', idField: 'claudeSessionId', id: m.claudeSessionId, pointField: 'uuid' };
  return null;
}

function forkParams(session, machine) {
  const source = forkSource(session);
  if (!source || machine?.id !== session.metadata.machineId) throw Error('该会话没有可用的本机历史记录');
  return { source, params: { directory: session.metadata.path, [source.idField]: source.id } };
}

export async function rewindPoints(client, machine, session) {
  const { source, params } = forkParams(session, machine);
  const result = await machineCall(client, machine, source.agent + '-list-rewind-points', params);
  if (result?.type !== 'success' || !Array.isArray(result.points)) throw Error('机器未返回历史节点');
  return result.points.filter(p => p?.[source.pointField]).map(p => ({ id: p[source.pointField], text: p.text || p[source.pointField] }));
}

export async function forkSession(client, machine, session, cutAfter) {
  const { source, params } = forkParams(session, machine);
  const codex = source.agent === 'codex';
  let method = codex ? 'codex-fork-thread' : 'claude-fork-session';
  if (cutAfter) {
    method = codex ? 'codex-duplicate-thread' : 'claude-duplicate-session';
    params[codex ? 'cutAfterItemId' : 'cutAfterUuid'] = cutAfter;
  }
  const copy = await machineCall(client, machine, method, params);
  const id = copy?.[codex ? 'newCodexThreadId' : 'newClaudeSessionId'];
  if (copy?.type !== 'success' || !id) throw Error('机器未返回分支编号');
  return spawnResult(await machineCall(client, machine, 'spawn-happy-session', {
    type: 'spawn-in-directory', directory: params.directory, agent: source.agent, parentSessionId: session.id,
    approvedNewDirectoryCreation: false, [codex ? 'resumeCodexThreadId' : 'resumeClaudeSessionId']: id
  }));
}

// Merge edits over the relay's current version so other clients' unrelated changes survive.
export async function patchMetadata(client, row, kind, patch) {
  if (!client.socket?.connected) throw Error('实时连接未建立');
  const machine = kind === 'machine';
  const event = machine ? 'machine-update-metadata' : 'update-metadata';
  let metadata = row.metadata, version = row.metadataVersion;
  for (let attempt = 0; attempt < 3; attempt++) {
    metadata = { ...metadata, ...patch };
    const answer = await client.socket.timeout(50000).emitWithAck(event, { [machine ? 'machineId' : 'sid']: row.id,
      metadata: client.crypto.encrypt(metadata, row.key), expectedVersion: version });
    if (answer?.result === 'success') {
      row.metadata = metadata;
      row.metadataVersion = answer.version ?? version + 1;
      return;
    }
    if (answer?.result !== 'version-mismatch' || typeof answer.metadata !== 'string') throw Error(answer?.error || '无法保存更改');
    metadata = client.crypto.decrypt(answer.metadata, row.key);
    version = answer.version;
  }
  throw Error('其他设备正在更新，请刷新后重试');
}

export function messageOptions(session) {
  const m = session?.metadata || {};
  return { model: m.modelMode || undefined, effort: m.effortLevel || undefined, permissionMode: m.permissionMode || undefined };
}

export async function stopDaemon(client, machine) {
  await machineCall(client, machine, 'stop-daemon', {});
}

export async function removeMachine(client, machine) {
  if (machine.active) throw Error('请先停止机器的 Happy daemon');
  return client.request('/v1/machines/' + encodeURIComponent(machine.id), { method: 'DELETE' });
}

export async function disposeSession(client, session, remove) {
  if (session.metadata?.bot) throw Error('请在机器上管理此机器人的会话');
  const path = '/v1/sessions/' + encodeURIComponent(session.id);
  return client.request(remove ? path : path + '/archive', { method: remove ? 'DELETE' : 'POST' });
}
