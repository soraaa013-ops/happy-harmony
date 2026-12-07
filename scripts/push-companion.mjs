import https from 'node:https';
import path from 'node:path';
import os from 'node:os';
import qrCode from 'qrcode-generator';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  cliPublicKey,
  enrollment,
  fingerprint,
  loadStore,
  originOf,
  privateFile
} from './push/bindings.mjs';
import { watchApprovalLogs } from './push/log-events.mjs';
import { approvalSender } from './push/huawei.mjs';

export function registrationHandler(enroll, validOwner = () => true) {
  return async (req, res) => {
    const finish = (status) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end('{}');
    };
    const match = /^\/happy-harmony\/push\/v1\/(bind|refresh|delete)$/.exec(req.url);
    if (req.method !== 'POST' || !match) return finish(404);
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return finish(415);
    if (!/^Bearer [A-Za-z0-9_-]{43}$/.test(req.headers.authorization || '')) return finish(401);
    let length = 0;
    const parts = [];
    try {
      for await (const p of req) {
        length += p.length;
        if (length > 12288) {
          finish(413);
          req.destroy();
          return;
        }
        parts.push(p);
      }
      const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
      if (!body || typeof body !== 'object' || Array.isArray(body)) return finish(400);
      if (!validOwner()) return finish(403);
      finish(enroll.request(match[1], req.headers.authorization.slice(7), body));
    } catch {
      if (!res.headersSent) finish(400);
    }
  };
}

async function main() {
  const env = process.env;
  for (const k of [
    'HH_PUSH_ORIGIN',
    'HH_PUSH_TLS_CERT',
    'HH_PUSH_TLS_KEY',
    'HH_PUSH_HUAWEI_KEY',
    'HH_PUSH_PROJECT_ID'
  ]) {
    if (!env[k]) throw Error('缺少 ' + k);
  }
  const origin = originOf(env.HH_PUSH_ORIGIN),
    home =
      env.HAPPY_HARMONY_HOME ||
      path.join(env.XDG_STATE_HOME || path.join(os.homedir(), '.local/state'), 'happy-harmony');
  const store = loadStore(path.join(home, 'harmony-push')),
    enroll = enrollment(store, origin, cliPublicKey(home));
  const send = approvalSender(JSON.parse(privateFile(env.HH_PUSH_HUAWEI_KEY)), env.HH_PUSH_PROJECT_ID);
  const validOwner = () => fingerprint(cliPublicKey(home)) === enroll.owner;
  const server = https.createServer(
    {
      key: privateFile(env.HH_PUSH_TLS_KEY),
      cert: readFileSync(env.HH_PUSH_TLS_CERT),
      minVersion: 'TLSv1.2'
    },
    registrationHandler(enroll, validOwner)
  );
  server.requestTimeout = 12000;
  server.headersTimeout = 10000;
  server.maxConnections = 64;
  const pending = new Map();
  const poll = watchApprovalLogs(path.join(home, 'logs'), (id) => {
    if (!validOwner()) return;
    for (const d of store.read())
      if (d.owner === enroll.owner && d.until > Date.now()) {
        // Coalesce waiting notifications for one device. A tap always opens the current approval list.
        pending.set(d.id, { id, next: 0, until: Date.now() + 10 * 60000, attempt: 0 });
      }
  });
  await poll();
  let active = false;
  const timer = setInterval(async () => {
    if (active) return;
    active = true;
    try {
      await poll();
      if (!validOwner()) {
        pending.clear();
        return;
      }
      for (const [key, task] of pending) {
        if (task.next > Date.now()) continue;
        const d = store
          .read()
          .find((r) => r.id === key && r.owner === enroll.owner && r.until > Date.now());
        if (!d || task.until < Date.now()) {
          pending.delete(key);
          continue;
        }
        try {
          await send(d.token, task.id);
          pending.delete(key);
        } catch (e) {
          task.next = Date.now() + Math.min(60000, 1000 * 2 ** Math.min(++task.attempt, 6));
          console.error(
            '推送暂未投递，稍后重试。' +
              (/^Huawei HTTP \d+ \/ (?:\d+|unknown)$/.test(e.message) ? ' ' + e.message : '')
          );
        }
      }
    } catch {
      console.error('无法检查当前 Happy CLI 审批日志或账户。');
    } finally {
      active = false;
    }
  }, 1500);
  const port = Number(env.HH_PUSH_PORT || new URL(origin).port || 443);
  server.once('error', () => {
    clearInterval(timer);
    console.error('无法启动推送 HTTPS 监听器');
    process.exitCode = 1;
  });
  function pair() {
    const uri = enroll.challenge(),
      qr = qrCode(0, 'L');
    qr.addData(uri);
    qr.make();
    console.log(
      '手机打开“设备设置 → 后台审批推送”扫码绑定，10 分钟内有效。\n' + qr.createASCII(1, 2) + '\n' + uri
    );
  }
  server.listen(port, env.HH_PUSH_HOST || '127.0.0.1', () => {
    pair();
    console.log('在此终端按回车可重新生成绑定码。');
  });
  if (process.stdin.isTTY) {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', pair);
  }
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, () => {
      clearInterval(timer);
      server.closeAllConnections();
      server.close(() => process.exit(0));
    });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(e.code || (/^(缺少 |须填写 HTTPS|华为 Project ID|私密文件权限|推送状态目录|请先用手机)/.test(e.message) ? e.message : '无法启动推送服务，请检查配置与私钥文件。'));
    process.exitCode = 1;
  });
