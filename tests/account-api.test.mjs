import test from 'node:test';
import assert from 'node:assert/strict';
import { AccountApi, artifactId } from '../client/src/account-api.js';
import { AccountCrypto } from '../client/src/crypto.js';

test('setting writes preserve unknown keys and rebase independent concurrent edits', async () => {
  const crypto = new AccountCrypto(new Uint8Array(32).fill(14));
  const sent = [];
  const api = new AccountApi({ crypto, request: async (path, options) => {
    assert.equal(path, '/v1/account/settings');
    if (!options) return { settingsVersion: 2, settings: crypto.encrypt({ otherDevice: '保留' }, null) };
    sent.push(options.body);
    if (sent.length === 1) return { success: false, error: 'version-mismatch', currentVersion: 3,
      currentSettings: crypto.encrypt({ otherDevice: '新值' }, null) };
    return { success: true, version: 4 };
  } });
  const saved = await api.saveSettings(await api.settings(), { agentInputEnterToSend: false });
  assert.deepEqual(sent.map(it => it.expectedVersion), [2,3]);
  assert.deepEqual(crypto.decrypt(sent[1].settings, null), { otherDevice: '新值', agentInputEnterToSend: false });
  assert.equal(saved.version, 4);
  crypto.destroy();
});

test('overlapping setting edits produce a conflict', async () => {
  const crypto = new AccountCrypto(new Uint8Array(32).fill(9));
  const api = new AccountApi({ crypto, request: async () => ({
    success: false, error: 'version-mismatch', currentVersion: 8,
    currentSettings: crypto.encrypt({ userMessageBubbleColor: 'sand' }, null)
  }) });
  await assert.rejects(api.saveSettings({ values: { userMessageBubbleColor: 'blue' }, version: 7 },
    { userMessageBubbleColor: 'rose' }), /另一台设备/);
  crypto.destroy();
});

test('encrypted artifacts round trip using version checks, preserve foreign fields, and tolerate a locked list row', async () => {
  const crypto = new AccountCrypto(new Uint8Array(32).fill(21));
  const id = artifactId();
  assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  let item, plaintextHeader, plaintextBody, writes = 0;
  const api = new AccountApi({ crypto, request: async (path, opts) => {
    if (path === '/v1/artifacts' && !opts) return [item, { id:'broken', dataEncryptionKey: '////' }];
    if (path === '/v1/artifacts') {
      assert(!JSON.stringify(opts.body).includes('private'));
      item = { ...opts.body, headerVersion: 2, bodyVersion: 3 };
      return item;
    }
    assert.equal(path, '/v1/artifacts/' + id);
    if (!opts) return item;
    if (opts.method === 'DELETE') { item = null; return { success: true }; }
    if (++writes > 1) return { success: false, error: 'version-mismatch' };
    assert.equal(opts.body.expectedHeaderVersion, 2);
    assert.equal(opts.body.expectedBodyVersion, 3);
    const key = crypto.dataKey(item.dataEncryptionKey);
    plaintextHeader = crypto.decrypt(opts.body.header, key);
    plaintextBody = crypto.decrypt(opts.body.body, key);
    return { success: true, headerVersion: 3, bodyVersion: 4 };
  } });
  await api.createArtifact(id, { title: 'private', sessions: ['abc'] }, { body: 'private', format: 3 });
  assert.deepEqual((await api.artifacts())[1], { id:'broken', locked:true });
  const full = await api.artifact(id);
  await api.updateArtifact(full, 'new', 'body', true);
  assert.deepEqual(plaintextHeader, { title: 'new', sessions: ['abc'], draft: true });
  assert.deepEqual(plaintextBody, { body: 'body', format: 3 });
  await assert.rejects(api.updateArtifact(full, 'conflict', 'body', false), /另一台设备/);
  await api.deleteArtifact(id); assert.equal(item, null);
  crypto.destroy();
});

test('friends, inbox and hourly usage use server wire names, UTC seconds and encoded cursors', async () => {
  const requests = [];
  const api = new AccountApi({ request: async (path, opts) => { requests.push([path, opts?.body]); } });
  await api.search(' a& ');
  await api.friend('bob',true); await api.friend('bob',false);
  await api.feed('0-7'); await api.usage(1,'session-a', 1795000000000);
  assert.deepEqual(requests, [
    ['/v1/user/search?query=a%26',undefined], ['/v1/friends/add',{ uid:'bob' }],
    ['/v1/friends/remove',{ uid:'bob' }], ['/v1/feed?limit=50&before=0-7',undefined],
    ['/v1/usage/query',{ startTime:1794913600, endTime:1795000000, groupBy:'hour', sessionId:'session-a' }]
  ]);
});
