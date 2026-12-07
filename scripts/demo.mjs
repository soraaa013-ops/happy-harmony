import { mkdir, readFile, writeFile, chmod } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { HappyClient, messageText, serverOrigin } from '../client/src/happy-client.js';
import { random, b64, unb64, sealBox } from '../client/src/crypto.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const stateDir = root + '.demo/';
const home = stateDir + 'happy';
const workspace = stateDir + 'workspace';
const configFile = stateDir + 'account.json';
const command = process.argv[2];
let client;
try {
  if (command === 'init') {
    await mkdir(home, { recursive: true, mode: 0o700 });
    await chmod(stateDir, 0o700);
    await mkdir(workspace, { recursive: true });
    let account;
    try { account = JSON.parse(await readFile(configFile, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; account = { server: serverOrigin(process.env.HAPPY_SERVER_URL || 'https://api.cluster-fluster.com'), secret: b64(random(32)) }; }
    client = new HappyClient(account.server);
    await client.restore(unb64(account.secret));
    await writeFile(configFile, JSON.stringify(account), { mode: 0o600 });
    await writeFile(home + '/access.key', JSON.stringify({ secret: account.secret, token: client.token }), { mode: 0o600 });
    await writeFile(workspace + '/AGENTS.md', '# Happy Harmony Demo\nThis is an isolated connectivity demo workspace. Follow user requests here. Do not inspect other directories unless explicitly asked.\n');
    console.log('Demo 独立账户已就绪。后端：' + account.server + '\n下一步：npm run demo:start');
  } else {
    const account = JSON.parse(await readFile(configFile, 'utf8'));
    if (command === 'start') {
      const child = spawn('happy', ['codex'], { cwd: workspace, stdio: 'inherit', env: { ...process.env, HAPPY_HOME_DIR: home, HAPPY_SERVER_URL: account.server } });
      child.on('error', () => { console.error('无法启动 happy，请安装 happy-coder'); process.exitCode = 1; });
      const code = await new Promise(resolve => child.on('close', resolve));
      process.exitCode = code ?? 1;
    } else {
      client = new HappyClient(account.server);
      await client.restore(unb64(account.secret));
      if (command === 'pair') {
        const match = /^happy:\/\/\/account\?([A-Za-z0-9_-]+={0,2})$/.exec((process.argv[3] || '').trim());
        if (!match) throw Error('用法：npm run demo:pair -- \'happy:///account?手机上显示的公钥\'');
        const publicKey = unb64(match[1]);
        if (publicKey.length !== 32) throw Error('配对公钥长度错误');
        await client.request('/v1/auth/account/response', { method: 'POST', body: { publicKey: b64(publicKey), response: b64(sealBox(client.crypto.secret, publicKey)) } });
        console.log('已授权该设备访问独立 Demo 账户。手机会自动进入会话列表。');
      } else if (command === 'status' || command === 'smoke') {
        const sessions = (await client.listSessions()).filter(s => s.metadata?.path === workspace);
        console.log(JSON.stringify({ server: account.server, sessions: sessions.map(s => ({ id: s.id, active: s.active, path: s.metadata.path })) }, null, 2));
        if (command === 'smoke') {
          const session = sessions.filter(s => s.active).sort((a,b) => b.createdAt - a.createdAt)[0];
          if (!session) throw Error('没有在线 Demo 会话，请先 npm run demo:start');
          const old = await client.messages(session.id), after = Math.max(0, ...old.map(m => m.seq));
          const marker = 'HARMONY_CODEX_OK_' + Date.now();
          await client.sendPrepared(client.prepareMessage(session.id, '这是手机客户端链路测试。不要调用任何工具，不要读取文件。请只回复：' + marker));
          const deadline = Date.now() + 120000;
          while (Date.now() < deadline) {
            const messages = await client.messages(session.id, after);
            const reply = messages.find(m => (m.record?.role === 'agent' || (m.record?.role === 'session' && m.record.content?.role === 'agent')) && messageText(m.record).includes(marker));
            if (reply) { console.log('真实 Codex 回复：' + messageText(reply.record)); break; }
            await new Promise(resolve => setTimeout(resolve, 2000));
            if (Date.now() >= deadline) throw Error('120 秒内未收到 Codex 确认；请检查 Demo 终端和权限请求');
          }
        }
      } else throw Error('支持 init / start / pair / status / smoke');
    }
  }
} catch (e) { console.error(e.code === 'ENOENT' ? 'Demo 尚未初始化，请先 npm run demo:init' : e.message); process.exitCode = 1; }
finally { client?.close(); }
