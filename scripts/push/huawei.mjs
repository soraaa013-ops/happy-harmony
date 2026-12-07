import { constants, sign } from 'node:crypto';

const audience = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function huaweiJwt(account, now = Math.floor(Date.now() / 1000)) {
  const head = encode({ alg: 'PS256', kid: account.key_id, typ: 'JWT' });
  const claims = encode({ iss: account.sub_account, aud: audience, iat: now, exp: now + 3600 });
  if (!account.key_id || !account.sub_account || !account.private_key) throw Error('华为服务账户缺少字段');
  const key = account.private_key.replace(/\\n/g, '\n');
  const sig = sign('sha256', Buffer.from(head + '.' + claims), {
    key,
    padding: constants.RSA_PKCS1_PSS_PADDING,
    saltLength: 32
  });
  return head + '.' + claims + '.' + sig.toString('base64url');
}

export function approvalSender(account, project, send = fetch) {
  if (!/^\d{5,32}$/.test(project)) throw Error('华为 Project ID 无效');
  let jwt,
    expiry = 0;
  return async (token, notifyId) => {
    const now = Math.floor(Date.now() / 1000);
    if (now >= expiry) {
      jwt = huaweiJwt(account, now);
      expiry = now + 3300;
    }
    const response = await send('https://push-api.cloud.huawei.com/v3/' + project + '/messages:send', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json', 'push-type': '0' },
      body: JSON.stringify({
        payload: {
          notification: {
            category: 'WORK',
            title: 'Happy · Codex',
            body: '有新的工具请求等待审批。',
            clickAction: { actionType: 0 },
            notifyId
          }
        },
        target: { token: [token] }
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.code !== '80000000') {
      const code = /^\d{8}$/.test(result.code) ? result.code : 'unknown';
      throw Error('Huawei HTTP ' + response.status + ' / ' + code);
    }
  };
}
