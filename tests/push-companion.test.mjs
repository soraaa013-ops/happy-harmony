import test from 'node:test';
import assert from 'node:assert/strict';
import { constants, generateKeyPairSync, verify } from 'node:crypto';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { AccountCrypto, b64url, random } from '../client/src/crypto.js';
import { decodePushInvite } from '../client/src/push-settings.js';
import { approvalSender } from '../scripts/push/huawei.mjs';
import { enrollment, loadStore, secretKey, cliPublicKey } from '../scripts/push/bindings.mjs';
import { registrationHandler } from '../scripts/push-companion.mjs';
import { watchApprovalLogs } from '../scripts/push/log-events.mjs';

test('TLS enrolment authorizes only the paired account, renews rotated device tokens and revokes them', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hh-push-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-out',
      path.join(dir, 'tls.crt'),
      '-keyout',
      path.join(dir, 'tls.key')
    ],
    { stdio: 'ignore' }
  );
  const ca = await readFile(path.join(dir, 'tls.crt')),
    tlsKey = await readFile(path.join(dir, 'tls.key'));
  const account = new AccountCrypto(random(32)),
    other = new AccountCrypto(random(32));
  await writeFile(
    path.join(dir, 'access.key'),
    JSON.stringify({ encryption: { publicKey: b64url(account.content.publicKey) } }),
    { mode: 0o600 }
  );
  assert.deepEqual(cliPublicKey(dir), account.content.publicKey);
  const store = loadStore(path.join(dir, 'state'));
  let api;
  const server = https.createServer({ key: tlsKey, cert: ca }, (req, res) => api(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const origin = 'https://127.0.0.1:' + server.address().port;
  const bindings = enrollment(store, origin, account.content.publicKey);
  api = registrationHandler(bindings);
  const invite = bindings.challenge();
  assert.throws(() => decodePushInvite(invite, other), /解密/);
  const { nonce } = decodePushInvite(invite, account);
  const send = (op, bearer, body) =>
    new Promise((resolve, reject) => {
      const req = https.request(
        origin + '/happy-harmony/push/v1/' + op,
        {
          ca,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer }
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        }
      );
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });
  const device = { id: b64url(random(12)), key: secretKey(), token: 'test-token-one' };
  assert.equal(await send('bind', secretKey(), device), 403);
  assert.equal(await send('bind', nonce, device), 200);
  assert.equal(await send('bind', nonce, device), 200);
  assert.equal(await send('bind', nonce, { ...device, id: b64url(random(12)) }), 403);
  assert.equal(await send('refresh', secretKey(), { id: device.id, token: 'test-token-two' }), 403);
  assert.equal(await send('refresh', device.key, { id: device.id, token: 'test-token-two' }), 200);
  const bytes = await readFile(path.join(dir, 'state', 'devices.enc'));
  assert.ok(!bytes.includes('test-token-two') && !bytes.includes(device.key));
  assert.equal(loadStore(path.join(dir, 'state')).read()[0].token, 'test-token-two');
  assert.equal(await send('delete', device.key, { id: device.id }), 200);
  assert.equal(store.read().length, 0);
});

test('only new CLI Codex approvals trigger a minimal PS256 Huawei V3 notification', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hh-push-log-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, '2026-12-03-pid-123.log');
  const marker = '[10:20:30.123] [Codex] Permission request sent for tool: WriteFile (demo-private-id) \n';
  await writeFile(target, marker);
  const ids = [],
    poll = watchApprovalLogs(dir, (id) => ids.push(id));
  await poll();
  await appendFile(
    target,
    '[10:20:31.000] unrelated content\n[10:20:32.123] [Codex] Auto-approving tool changed (x)\n' +
      marker.slice(0, 15)
  );
  await poll();
  assert.deepEqual(ids, []);
  await appendFile(target, marker.slice(15));
  await poll();
  await poll();
  assert.equal(ids.length, 1);
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = {
    key_id: 'test',
    sub_account: 'demo',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
  let body;
  const sender = approvalSender(account, '123456789', async (url, req) => {
    assert.equal(url, 'https://push-api.cloud.huawei.com/v3/123456789/messages:send');
    const [h, p, sig] = req.headers.Authorization.slice(7).split('.');
    assert.equal(JSON.parse(Buffer.from(h, 'base64url')).alg, 'PS256');
    assert.equal(JSON.parse(Buffer.from(p, 'base64url')).iss, 'demo');
    assert.ok(
      verify(
        'sha256',
        Buffer.from(h + '.' + p),
        { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
        Buffer.from(sig, 'base64url')
      )
    );
    assert.equal(req.headers['push-type'], '0');
    body = JSON.parse(req.body);
    return { ok: true, json: async () => ({ code: '80000000' }) };
  });
  await sender('test-token-only', ids[0]);
  assert.deepEqual(body.target.token, ['test-token-only']);
  assert.equal(body.payload.notification.category, 'WORK');
  assert.equal(body.payload.notification.clickAction.actionType, 0);
  assert.doesNotMatch(JSON.stringify(body), /demo-private-id|WriteFile/);
  const denied = approvalSender(account, '123456789', async () => ({
    ok: true,
    status: 200,
    json: async () => ({ code: '80100003' })
  }));
  await assert.rejects(denied('test-token-only', 1), /80100003/);
});
