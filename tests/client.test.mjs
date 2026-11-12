import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Server } from 'socket.io';
import { once } from 'node:events';
import nacl from 'tweetnacl';
import { HappyClient, serverOrigin, messageText } from '../client/src/happy-client.js';
import { AccountCrypto, b64, b64url, concat, sealBox, openBox, unb64, boxFromSeed } from '../client/src/crypto.js';
test('server validation and message presentation', () => {
  assert.equal(serverOrigin('https://example.com/'), 'https://example.com');
  for (const u of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/path', 'javascript:alert(1)']) assert.throws(() => serverOrigin(u));
  assert.equal(messageText({ ev: { t: 'text', text: 'new protocol' } }), 'new protocol');
  assert.equal(messageText({ content: { data: { message: { content: [{ type: 'text', text: 'Claude output' }] } } } }), 'Claude output');
});
test('mock Happy server: signed login, Socket.IO, encrypted list/read/write, retry dedupe, RPC, terminal v2 and account linking', async t => {
  const secret = new Uint8Array(32).fill(17), account = new AccountCrypto(secret), dataKey = new Uint8Array(32).fill(23);
  const wrapped = b64(concat(new Uint8Array([0]), sealBox(dataKey, account.content.publicKey)));
  const messages = [{ id: 'm1', seq: 1, content: { t: 'encrypted', c: account.encrypt({ role: 'agent', ev: { t: 'text', text: '已连接' } }, dataKey) } }];
  const stored = new Map(); let terminalResponse, accountRequest;
  const terminalPair = boxFromSeed(new Uint8Array(32).fill(10));
  const server = http.createServer(async (req, res) => {
    try {
      let raw = ''; for await (const part of req) raw += part;
      const body = raw ? JSON.parse(raw) : null, url = new URL(req.url, 'http://localhost');
      const send = data => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
      if (url.pathname === '/v1/auth') {
        assert(nacl.sign.detached.verify(unb64(body.challenge), unb64(body.signature), unb64(body.publicKey)));
        return send({ token: 'test-token' });
      }
      if (url.pathname === '/v1/auth/account/request') {
        accountRequest = body;
        return send({ state: 'authorized', token: 'test-token', response: b64(sealBox(secret, unb64(body.publicKey))) });
      }
      if (req.headers.authorization !== 'Bearer test-token') { res.writeHead(401).end(); return; }
      if (url.pathname === '/v2/sessions') return send({ sessions: [{ id: 's1', active: true, metadata: account.encrypt({ path: '/work/demo', name: '测试' }, dataKey), dataEncryptionKey: wrapped }], hasNext: false });
      if (url.pathname === '/v3/sessions/s1/messages') {
        if (req.method === 'POST') {
          for (const m of body.messages) {
            const record = account.decrypt(m.content, dataKey); assert.equal(record.content.text, '你好');
            if (!stored.has(m.localId)) { const row = { id: `m${messages.length + 1}`, seq: messages.length + 1, localId: m.localId, content: { t: 'encrypted', c: m.content } }; stored.set(m.localId, row); messages.push(row); }
          }
          return send({ messages: body.messages.map(m => stored.get(m.localId)) });
        }
        return send({ messages: messages.filter(m => m.seq > Number(url.searchParams.get('after_seq'))), hasMore: false });
      }
      if (url.pathname === '/v1/auth/request/status') return send({ status: 'pending', supportsV2: true });
      if (url.pathname === '/v1/auth/response') { terminalResponse = body; return send({ success: true }); }
      res.writeHead(404).end();
    } catch (e) { res.writeHead(500).end(); t.diagnostic(e.stack); }
  });
  const io = new Server(server, { path: '/v1/updates' });
  io.on('connection', socket => {
    assert.equal(socket.handshake.auth.token, 'test-token'); assert.equal(socket.handshake.auth.clientType, 'user-scoped');
    socket.on('rpc-call', (payload, ack) => {
      assert.equal(payload.method, 's1:permission'); assert.deepEqual(account.decrypt(payload.params, dataKey), { id: 'r1', approved: true });
      ack({ ok: true, result: account.encrypt({ success: true }, dataKey) });
    });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const client = new HappyClient(`http://127.0.0.1:${server.address().port}`);
  t.after(async () => { client.close(); await new Promise(resolve => io.close(resolve)); });
  await client.restore(secret); await once(client.socket, 'connect');
  const sessions = await client.listSessions(); assert.equal(sessions[0].metadata.name, '测试');
  assert.equal((await client.messages('s1'))[0].record.ev.text, '已连接');
  const prepared = client.prepareMessage('s1', '你好'); await client.sendPrepared(prepared); await client.sendPrepared(prepared);
  assert.equal(stored.size, 1); assert.equal((await client.messages('s1', 1)).length, 1);
  assert.deepEqual(await client.rpc('s1', 'permission', { id: 'r1', approved: true }), { success: true });
  await client.linkTerminal('happy://terminal?' + b64url(terminalPair.publicKey));
  assert.deepEqual(openBox(unb64(terminalResponse.response), terminalPair.secretKey), concat(new Uint8Array([0]), account.content.publicKey));
  await assert.rejects(client.linkTerminal('happy:///account?abc'));
  const linkClient = new HappyClient(client.server); t.after(() => linkClient.close());
  const link = await linkClient.createLink(); assert(link.url.startsWith('happy:///account?')); assert(accountRequest.publicKey);
  assert.equal(await link.poll(), true); assert.deepEqual(linkClient.crypto.secret, secret); link.dispose();
});
