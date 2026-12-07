import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Server } from 'socket.io';
import { once } from 'node:events';
import nacl from 'tweetnacl';
import { HappyClient, confirmedParts, classicMessageParts, serverOrigin, messageText } from '../client/src/happy-client.js';
import { AccountCrypto, b64, b64url, concat, sealBox, openBox, unb64, boxFromSeed } from '../client/src/crypto.js';
test('classic attribution follows assistant text through session events, Codex and mixed Claude records', () => {
  const parts = record => classicMessageParts(record).map(part => part.generated);
  const session = (role,t) => ({role:'session',content:{role,ev:{t,text:'payload'}}});
  assert.deepEqual(parts(session('agent','text')), [true]);
  assert.deepEqual(classicMessageParts({role:'session',content:{data:{role:'agent',ev:{t:'text',text:'nested'}}}}),
    [{text:'nested',generated:true}]);
  assert.deepEqual(parts({role:'agent',ev:{t:'text',text:'reasoning',thinking:true}}), [false]);
  for (const [role,type] of [['user','text'],['agent','service'],['agent','tool-call-end'],['agent','turn-start']]) {
    assert.deepEqual(parts(session(role,type)), [false]);
  }
  const provider = data => ({role:'agent',content:{type:'codex',data}});
  assert.deepEqual(parts(provider({type:'message',message:'reply'})), [true]);
  assert.deepEqual(parts(provider({role:'user',type:'message',message:'echo'})), [false]);
  for (const type of ['reasoning','tool-call-result','unknown']) {
    assert.deepEqual(parts(provider({type,text:'tool or control output'})), [false]);
  }
  const claude = role => ({role:'agent',content:{type:'output',data:{type:role,message:{role,content:[
    {type:'text',text:'A'},{type:'tool_use',name:'read',input:{}},{type:'text',text:'B'}
  ]}}}});
  assert.deepEqual(parts(claude('assistant')), [true,false,true]);
  assert.deepEqual(parts(claude('user')), [false,false,false]);
  assert.equal(classicMessageParts(claude('assistant')).map(p=>p.text).join('\n'),messageText(claude('assistant')));
});
test('server validation and message presentation', () => {
  assert.equal(messageText({ role: 'session', content: { role: 'agent', ev: { t: 'text', text: '真实 Codex 回复' } } }), '真实 Codex 回复');
  assert.equal(messageText({ role: 'agent', content: { type: 'event', data: { type: 'ready' } } }), '等待下一条消息');
  const tool = { role: 'session', content: { ev: { t: 'tool-call-start', name: 'CodexBash', args: { command: ['pwd'] } } } };
  assert.match(messageText(tool), /CodexBash[\s\S]*pwd/);
  assert.equal(messageText({ ev: { t: 'tool-call-end', output: 'done' } }), '工具已结束\ndone');
  assert.match(messageText({ content: { data: { type: 'exec_command_end', output: 'test passed' } } }), /test passed/);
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

test('会话快照只在整次分页成功后替换，移除和无法解密的会话不再可操作',async()=>{
  const c=new HappyClient('https://relay.example');
  c.crypto=new AccountCrypto(new Uint8Array(32).fill(8));
  const row=id=>({id,metadata:c.crypto.encrypt({name:id},null)});
  const a=row('a'),b=row('b');
  c.request=async()=>({sessions:[a,b]});
  await c.listSessions();
  let page=0;
  c.request=async()=>({sessions:[row('new')],hasNext:true,nextCursor:['1','2','1'][page++]});
  await assert.rejects(c.listSessions(),/分页没有前进/);
  assert.equal(c.session('b').metadata.name,'b');
  assert.throws(()=>c.session('new'));
  c.request=async()=>({sessions:[{...a,metadata:'unreadable'}]});
  await c.listSessions();
  assert.throws(()=>c.session('a'));
  assert.throws(()=>c.session('b'));
  c.close();
});

test('经典投递忽略格式错误或张冠李戴的回执，图文两项可各自核对',()=>{
  const delivery={message:{localId:'text',content:'cipher-text'},attachment:{localId:'image',content:'cipher-image'}};
  const rows=[
    {id:1,seq:1,localId:'image'},
    {id:'wrong',seq:2,localId:'text',content:{t:'encrypted',c:'different'}},
    {id:'stored',seq:3,localId:'image'}
  ];
  assert.deepEqual(confirmedParts(delivery,rows),['image']);
  assert.deepEqual(confirmedParts(delivery,rows,true),[]);
  assert.deepEqual(confirmedParts(delivery,[{id:'echo',seq:4,content:{t:'encrypted',c:'cipher-text'}}],true),['text']);
});
