import { b64, concat, random, sealBox } from './crypto.js';

export function artifactId() {
  const bytes = random(16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('账户数据格式不受支持');
  return value;
}

export class AccountApi {
  constructor(client) { this.client = client; }
  get(path) { return this.client.request(path); }
  post(path, body) { return this.client.request(path, { method: 'POST', body }); }
  profile() { return this.get('/v1/account/profile'); }
  friends() { return this.get('/v1/friends'); }
  user(id) { return this.get('/v1/user/' + encodeURIComponent(id)); }
  search(query) { return this.get('/v1/user/search?query=' + encodeURIComponent(query.trim())); }
  friend(id, add) { return this.post('/v1/friends/' + (add ? 'add' : 'remove'), { uid: id }); }
  feed(before) { return this.get('/v1/feed?limit=50' + (before ? '&before=' + encodeURIComponent(before) : '')); }
  usage(days, sessionId, now = Date.now()) {
    const endTime = Math.floor(now / 1000);
    return this.post('/v1/usage/query', {
      startTime: endTime - days * 86400, endTime, groupBy: days === 1 ? 'hour' : 'day',
      ...(sessionId ? { sessionId } : {})
    });
  }
  async githubUrl() {
    const { url } = await this.get('/v1/connect/github/params');
    const target = new URL(url);
    if (target.origin !== 'https://github.com' || target.pathname !== '/login/oauth/authorize' || target.username || target.password)
      throw Error('服务未返回有效的 GitHub 授权链接');
    return target.href;
  }
  disconnectGithub() { return this.client.request('/v1/connect/github', { method: 'DELETE' }); }
  unpackSettings(cipher, version) {
    return { values: cipher == null ? {} : object(this.client.crypto.decrypt(cipher, null)), version };
  }
  async settings() {
    const row = await this.get('/v1/account/settings');
    return this.unpackSettings(row.settings, row.settingsVersion);
  }
  async saveSettings(snapshot, changes) {
    // Rebase edits to independent fields over an update from another device.
    for (let attempt = 0; attempt < 3; attempt++) {
      const values = { ...snapshot.values, ...changes };
      const result = await this.post('/v1/account/settings', {
        expectedVersion: snapshot.version, settings: this.client.crypto.encrypt(values, null)
      });
      if (result.success) return { values, version: result.version };
      if (result.error !== 'version-mismatch') throw Error('保存账户设置失败');
      const current = this.unpackSettings(result.currentSettings, result.currentVersion);
      for (const key of Object.keys(changes)) {
        if (current.values[key] !== snapshot.values[key] && current.values[key] !== changes[key])
          throw Error('另一台设备修改了同一设置，请重新打开设置核对');
      }
      snapshot = current;
    }
    throw Error('账户设置正在其他设备上修改，请重新打开设置');
  }
  unpackArtifact(row) {
    const key = this.client.crypto.dataKey(row.dataEncryptionKey);
    if (!key) throw Error('文稿密钥缺失');
    try {
      return { ...row, header: object(this.client.crypto.decrypt(row.header, key)),
        body: row.body == null ? null : object(this.client.crypto.decrypt(row.body, key)) };
    } finally { key.fill(0); }
  }
  async artifacts() {
    const rows = await this.get('/v1/artifacts');
    return rows.map(row => {
      try { return this.unpackArtifact(row); }
      catch { return { id: row.id, locked: true }; }
    });
  }
  async artifact(id) { return this.unpackArtifact(await this.get('/v1/artifacts/' + encodeURIComponent(id))); }
  async createArtifact(id, header, body) {
    const crypto = this.client.crypto;
    const key = random(32);
    try {
      const dataEncryptionKey = b64(concat(new Uint8Array([0]), sealBox(key, crypto.content.publicKey)));
      const row = await this.post('/v1/artifacts', {
        id, dataEncryptionKey, header: crypto.encrypt(header, key), body: crypto.encrypt(body, key)
      });
      return this.unpackArtifact(row);
    } finally { key.fill(0); }
  }
  async updateArtifact(row, title, text, draft) {
    const crypto = this.client.crypto, key = crypto.dataKey(row.dataEncryptionKey);
    if (!key || row.body === null) throw Error('请先载入完整文稿');
    try {
      const change = {};
      if (title !== row.header.title || draft !== !!row.header.draft) {
        change.header = crypto.encrypt({ ...row.header, title, draft }, key);
        change.expectedHeaderVersion = row.headerVersion;
      }
      if (text !== row.body.body) {
        change.body = crypto.encrypt({ ...row.body, body: text }, key);
        change.expectedBodyVersion = row.bodyVersion;
      }
      if (!Object.keys(change).length) return;
      const result = await this.post('/v1/artifacts/' + encodeURIComponent(row.id), change);
      if (!result.success) throw Error('文稿已在另一台设备更新。请复制当前编辑内容，重新打开后合并。');
    } finally { key.fill(0); }
  }
  deleteArtifact(id) { return this.client.request('/v1/artifacts/' + encodeURIComponent(id), { method: 'DELETE' }); }
}
