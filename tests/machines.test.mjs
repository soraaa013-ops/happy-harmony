import test from 'node:test';
import assert from 'node:assert/strict';
import { HappyClient } from '../client/src/happy-client.js';
import { AccountCrypto } from '../client/src/crypto.js';
import { listMachines, spawnSession, resumeSession, stopSession, forkSession, rewindPoints, patchMetadata, messageOptions } from '../client/src/machines.js';

test('decrypt machine rows; encrypted machine routing, explicit directory approval, resume encryption scoping and branching', async () => {
  const c = new HappyClient('https://example.com');
  c.crypto = new AccountCrypto(new Uint8Array(32).fill(7));
  c.request = async path => {
    assert.equal(path, '/v1/machines');
    return [{ id: 'm', metadata: c.crypto.encrypt({ host: 'server' }), active: true },
      { id: 'unknown', metadata: 'invalid', active: true }];
  };
  const [m, locked] = await listMachines(c);
  assert.equal(m.metadata.host, 'server');
  assert.equal(locked.locked, true);
  const calls = [];
  c.socket = { connected: true, timeout: () => ({ emitWithAck: async (event, { method, params }) => {
    assert.equal(event, 'rpc-call');
    const args = c.crypto.decrypt(params, m.key);
    calls.push([method, args]);
    let result = { type: 'success', sessionId: 's' };
    if (method === 'm:spawn-happy-session' && !args.approvedNewDirectoryCreation && !args.parentSessionId) {
      result = { type: 'requestToApproveDirectoryCreation', directory: '/new' };
    } else if (method === 'm:claude-list-rewind-points') {
      result = { type: 'success', points: [{ uuid: 'cut', text: 'checkpoint' }] };
    } else if (method === 'm:claude-duplicate-session') {
      result = { type: 'success', newClaudeSessionId: 'copy' };
    }
    return { ok: true, result: c.crypto.encrypt(result, m.key) };
  } }) };
  const s = { id: 's', key: new Uint8Array(32).fill(11), metadata: { machineId: m.id, path: '/new', claudeSessionId: 'old', modelMode: 'm1' } };
  assert.equal((await spawnSession(c,m,'/new','codex')).type, 'requestToApproveDirectoryCreation');
  assert.equal((await spawnSession(c,m,'/new','codex',true)).sessionId, 's');
  await assert.rejects(resumeSession(c,{ ...m, id: 'other' },s), /所属/);
  await resumeSession(c,m,s,messageOptions(s));
  assert.equal(calls.at(-1)[1].model,'m1');
  assert.equal(calls.at(-1)[1].fallback.encryptionVariant,'dataKey');
  await stopSession(c,m,s);
  assert.deepEqual(calls.at(-1), ['m:stop-session',{ sessionId: 's' }]);
  assert.equal((await rewindPoints(c,m,s))[0].id,'cut');
  await forkSession(c,m,s,'cut');
  assert.equal(calls.at(-2)[1].cutAfterUuid,'cut');
  assert.equal(calls.at(-1)[1].resumeClaudeSessionId,'copy');
});

test('machine rename merges concurrent edits; composer options are sealed with the message', async () => {
  const c = new HappyClient('https://example.com');
  c.crypto = new AccountCrypto(new Uint8Array(32).fill(9));
  const row = { id: 'm', metadata: { host: 'old' }, metadataVersion: 1, key: null };
  let count = 0;
  c.socket = { connected: true, timeout: () => ({ emitWithAck: async (event, body) => {
    assert.equal(event,'machine-update-metadata');
    count++;
    if (count === 1) return { result:'version-mismatch', version:2, metadata:c.crypto.encrypt({host:'updated'}) };
    assert.deepEqual(c.crypto.decrypt(body.metadata), {host:'updated',displayName:'desk'});
    assert.equal(body.expectedVersion,2);
    return { result:'success', version:3 };
  } }) };
  await patchMetadata(c,row,'machine',{ displayName:'desk' });
  assert.equal(row.metadataVersion,3);
  c.sessions.set('s', { id:'s', active:true, key:null });
  const msg = c.prepareMessage('s','test',{model:'gpt',effort:'high',permissionMode:'read-only'});
  assert.deepEqual(c.crypto.decrypt(msg.content).meta, { sentFrom:'harmony',model:'gpt',effort:'high',permissionMode:'read-only' });
});
