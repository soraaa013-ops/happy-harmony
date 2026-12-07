import { b64url, openBox, random, unb64 } from './crypto.js';

export function decodePushInvite(text, crypto, now = Date.now()) {
  const match = /^happy-harmony-push:([\w-]{90,1800})$/.exec(String(text).trim());
  if (!crypto || !match) throw Error('请使用当前 Happy CLI 的后台推送绑定码');
  const data = JSON.parse(new TextDecoder().decode(openBox(unb64(match[1]), crypto.content.secretKey)));
  const url = new URL(data.origin);
  if (
    url.protocol !== 'https:' ||
    url.origin !== data.origin ||
    url.username ||
    url.password ||
    data.origin.length > 250 ||
    !/^[A-Za-z0-9_-]{43}$/.test(data.nonce) ||
    !Number.isSafeInteger(data.expires) ||
    data.expires < now ||
    data.expires > now + 15 * 60000
  )
    throw Error('后台推送绑定码无效或已过期');
  return data;
}
function nativeRequest(bridge, command) {
  return new Promise((resolve, reject) => {
    const id = b64url(random(12));
    const finish = (err, result) => {
      clearTimeout(timer);
      window.removeEventListener('harmony-agent-response', onResult);
      if (err) reject(err);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(Error('推送服务器请求超时')), 45000);
    const onResult = (e) => {
      if (e.detail?.id !== id) return;
      if (e.detail.error)
        return finish(
          Error('Push Kit 或 HTTPS 请求失败，请检查通知权限、签名与服务器设置。' + e.detail.error)
        );
      const status = e.detail.result?.status;
      if (status !== 200 && !(command.op === 'delete' && status === 403))
        return finish(Object.assign(Error('绑定服务器返回 HTTP ' + status), { status }));
      finish();
    };
    window.addEventListener('harmony-agent-response', onResult);
    try {
      bridge.pushRequest(id, JSON.stringify(command));
    } catch (e) {
      finish(e);
    }
  });
}
export function mountPushSettings(
  host,
  { getClient, scan, bridge = globalThis.HarmonyRandom, request } = {}
) {
  if (!bridge?.pushRequest || !getClient) return { sync() {}, logout() {} };
  const panel = document.createElement('details');
  panel.innerHTML =
    '<summary>后台审批推送</summary><p>绑定此服务器后，应用关闭时也能收到 Codex 审批通知。</p><label>服务器推送绑定码<input data-code autocomplete="off" spellcheck="false"></label><button type="button" data-scan>扫描推送绑定码</button><button type="button" data-review>查看绑定</button><button type="button" data-confirm hidden>确认绑定</button><button type="button" data-refresh hidden>更新设备令牌</button><button type="button" data-stop hidden>关闭后台推送</button><p data-result role="status"></p>';
  host.append(panel);
  const node = (k) => panel.querySelector('[data-' + k + ']'),
    message = (t) => {
      node('result').textContent = t;
    };
  const send = request || ((c) => nativeRequest(bridge, c));
  let pending,
    queue = Promise.resolve();
  const read = () => JSON.parse(bridge.pushRead() || 'null');
  function save(record) {
    if (!bridge.pushWrite(record ? JSON.stringify(record) : ''))
      throw Error('无法保存系统资产库中的推送绑定');
  }
  function render() {
    const record = read();
    node('refresh').hidden = !record || record.status === 'revoking';
    node('stop').hidden = !record;
    node('confirm').hidden = !pending;
    panel.hidden = !getClient()?.crypto && !record;
  }
  function op(run) {
    const promise = queue.then(run);
    queue = promise.catch(() => {});
    return promise;
  }
  function owner() {
    return getClient()?.crypto && b64url(getClient().crypto.content.publicKey);
  }
  async function remove(record) {
    if (!record) return;
    save({ ...record, status: 'revoking' });
    await send({ op: 'delete', origin: record.origin, id: record.id, key: record.key });
    save(null);
  }
  async function sync() {
    return op(async () => {
      const record = read();
      render();
      if (!record) return;
      if (record.status === 'revoking' || (owner() && owner() !== record.owner)) {
        await remove(record);
        render();
        return;
      }
      if (!owner()) return;
      if (record.status === 'binding' && record.expires < Date.now()) {
        // The first receipt may have been lost. A refresh can recover a completed binding.
        await send({ ...record, op: 'refresh' });
      } else await send({ ...record, op: record.status === 'binding' ? 'bind' : 'refresh' });
      const { nonce, expires, ...saved } = record;
      save({ ...saved, status: 'active' });
      render();
      message('已绑定 ' + record.origin);
    }).catch((e) => {
      render();
      message(e.message);
    });
  }
  const review = () => {
    const candidate = decodePushInvite(node('code').value, getClient()?.crypto);
    pending = { ...candidate, owner: owner() };
    render();
    message('请核对推送服务器地址 ' + candidate.origin + '，确认后向其注册此设备的通知令牌。');
  };
  node('review').onclick = () => {
    try {
      review();
    } catch (e) {
      message(e.message);
    }
  };
  node('scan').onclick = async () => {
    try {
      node('code').value = await scan(node('code'));
      review();
    } catch (e) {
      message(e.message);
    }
  };
  node('confirm').onclick = () => {
    op(async () => {
      if (!pending || pending.owner !== owner()) throw Error('请重新扫描绑定码');
      const old = read(),
        invite = pending;
      pending = null;
      if (old) await remove(old);
      const record = { ...invite, id: b64url(random(12)), key: b64url(random(32)), status: 'binding' };
      save(record);
      render();
      await send({ ...record, op: 'bind' });
      const { nonce, expires, ...saved } = record;
      save({ ...saved, status: 'active' });
      node('code').value = '';
      message('已绑定 ' + record.origin);
    })
      .catch((e) => message(e.message))
      .finally(render);
  };
  const logout = () => {
    const ending = read();
    pending = null;
    if (!ending) return;
    // Persist intent synchronously, so a page close during sign-out still revokes on the next launch.
    save({ ...ending, status: 'revoking' });
    return op(async () => {
      await remove(ending);
      render();
      message('已关闭后台审批推送');
    }).catch((e) => {
      message('等待联网注销。' + e.message);
      render();
    });
  };
  node('stop').onclick = logout;
  node('refresh').onclick = sync;
  window.addEventListener('harmony-push-refresh', sync);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void sync();
  });
  render();
  if (read()?.status === 'revoking') void sync();
  return { sync, logout };
}
