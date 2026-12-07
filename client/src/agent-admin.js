import { operationId } from './agent-documents.js';

const pluginsPath = '/v0/plugins';
const installationsPath = pluginsPath + '/installations';
const unsupported = (e) => [404, 405, 501].includes(e.status);
const component = encodeURIComponent;
export function authorizedPage(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('服务器返回的授权页面地址无效');
  return url.href;
}

export async function readPlugins(read) {
  let available;
  try {
    available = await read(pluginsPath + '/available');
  } catch (e) {
    if (!unsupported(e)) throw e;
  }
  if (available) {
    const data = await read(pluginsPath);
    return {
      cloud: false,
      canManage: true,
      catalog: available.plugins,
      sources: available.sources,
      installs: data.plugins
    };
  }
  let data;
  try {
    data = await read(pluginsPath);
  } catch (e) {
    if (unsupported(e)) return null;
    throw e;
  }
  let installs;
  try {
    installs = await read(installationsPath);
  } catch (e) {
    if (e.status !== 403) throw e;
  }
  const installed = [...(installs?.installations || [])];
  for (const p of data.plugins) {
    if (p.kind === 'feature' && p.installed && !installed.some((i) => i.plugin === p.id)) {
      installed.push({ id: p.id, plugin: p.id, status: 'active' });
    }
  }
  let canManage = installs?.canManage === true;
  if (installs && typeof installs.canManage !== 'boolean') {
    try {
      const permissions = await read('/v0/permissions');
      canManage = permissions.owner === true || permissions.granted?.includes('mcp.manage') === true;
    } catch (e) { if (!unsupported(e) && e.status !== 403) throw e; }
  }
  return {
    cloud: true,
    catalog: data.plugins,
    sources: [],
    installs: installed,
    canManage
  };
}

export function registerAgentAdmin({ nav, panel, notice, read, screen, act, pre, title, onLeave, isCurrent }) {
  const node = (tag, text) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
  };
  function confirmAction(parent, label, warning, action) {
    const details = node('details'),
      summary = node('summary', label);
    details.append(summary, node('p', warning));
    act(details, '确认' + label, action);
    parent.append(details);
  }
  function pluginList() {
    return screen(
      '插件',
      () => readPlugins(read),
      (snapshot) => {
        if (!snapshot) {
          panel.append(node('p', '此服务器版本不提供插件管理。'));
          return;
        }
        const { cloud, installs, catalog, sources } = snapshot;
        act(panel, '刷新插件', pluginList);
        for (const source of sources ?? [])
          panel.append(
            node('p', (source.source || '') + ' · ' + source.status + (source.error ? ' · ' + source.error : ''))
          );
        title('已安装');
        if (!installs.length) panel.append(node('p', '暂无已安装插件'));
        for (const install of installs) {
          const plugin = catalog.find((p) =>
            cloud
              ? p.id === install.plugin
              : p.pluginId === install.pluginId && p.source === install.source && p.version === install.version
          );
          act(
            panel,
            (install.label || install.name || install.pluginName || plugin?.name || install.id) +
              ' · ' +
              install.status,
            () => settings(snapshot, install, plugin)
          );
        }
        title('目录');
        const search = node('input');
        search.type = 'search';
        search.placeholder = '搜索插件';
        search.setAttribute('aria-label', '搜索插件');
        panel.append(search);
        const list = node('div');
        panel.append(list);
        function filter() {
          list.replaceChildren();
          for (const p of catalog) {
            const label = p.name || p.id || p.pluginId;
            if ((label + ' ' + (p.description || '')).toLowerCase().includes(search.value.trim().toLowerCase()))
              act(list, label, () => pluginDetail(snapshot, p));
          }
        }
        search.oninput = filter;
        filter();
      }
    );
  }
  function pluginDetail(snapshot, p) {
    return screen(
      p.name || p.id,
      async () => {},
      () => {
        pre([p.version, p.description, p.kind, p.source].filter(Boolean).join('\n'));
        for (const tool of p.tools || []) panel.append(node('p', tool.name + ' · ' + (tool.summary || '')));
        if (p.manifest) {
          const details = node('details');
          details.append(node('summary', '插件清单'), node('pre', JSON.stringify(p.manifest, null, 2)));
          panel.append(details);
        }
        const owned = snapshot.installs.filter((i) =>
          snapshot.cloud ? i.plugin === p.id : i.pluginId === p.pluginId && i.source === p.source
        );
        for (const i of owned)
          act(panel, '安装实例 · ' + (i.label || i.ordinal || i.id), () => settings(snapshot, i, p));
        if (p.installable === false) {
          panel.append(node('p', p.reason || '服务器不支持安装该插件'));
          return;
        }
        if (!(snapshot.canManage || p.kind === 'feature')) return;
        if (owned.length && (p.kind === 'feature' || (!snapshot.cloud && p.multiInstance !== true))) return;
        act(panel, '安装插件', async () => {
          const valid = isCurrent();
          if (snapshot.cloud) await read(installationsPath, { method: 'POST', body: { plugin: p.id } });
          else
            await read(pluginsPath, {
              method: 'POST',
              body: { source: p.source, pluginId: p.pluginId, version: p.version, mutationId: operationId() }
            });
          if (valid()) await pluginList();
        });
      }
    );
  }
  function settings(snapshot, install, plugin) {
    const cloud = snapshot.cloud,
      feature = plugin?.kind === 'feature' || install.kind === 'feature';
    const path = (cloud ? installationsPath : pluginsPath) + '/' + component(install.id);
    async function accounts() {
      if (!cloud || feature) return [];
      try {
        return (await read(path)).connections || [];
      } catch (e) {
        if (unsupported(e) || e.status === 403) return [];
        throw e;
      }
    }
    return screen(install.label || install.name || plugin?.name || install.id, accounts, (connected) => {
      pre([install.status, install.version, install.path, install.error].filter(Boolean).join('\n'));
      act(panel, '返回插件', pluginList);
      if (!snapshot.canManage && !feature) return;
      let waiting = false;
      const refresh = () => settings(snapshot, install, plugin);
      const reloadAccounts = () => {
        if (waiting && !document.hidden) {
          waiting = false;
          void refresh();
        }
      };
      document.addEventListener('visibilitychange', reloadAccounts);
      window.addEventListener('focus', reloadAccounts);
      onLeave(() => {
        document.removeEventListener('visibilitychange', reloadAccounts);
        window.removeEventListener('focus', reloadAccounts);
      });
      for (const method of cloud ? plugin?.auth?.methods || [] : []) {
        const wrapper = node('details');
        wrapper.append(node('summary', method.label || method.id));
        panel.append(wrapper);
        if (method.type === 'fields') {
          const boxes = new Map();
          for (const f of method.fields || []) {
            const label = node('label', f.label || f.key),
              box = node(f.multiline && !f.secret ? 'textarea' : 'input');
            if (f.secret) box.type = 'password';
            box.autocomplete = 'off';
            box.spellcheck = false;
            box.required = !!f.required;
            label.append(box);
            wrapper.append(label);
            if (f.help) wrapper.append(node('p', f.help));
            boxes.set(f.key, box);
          }
          act(wrapper, '保存配置', async () => {
            const values = {};
            for (const [key, box] of boxes) {
              if (!box.reportValidity()) return;
              values[key] = box.value;
            }
            const valid = isCurrent();
            await read(path + '/configure', { method: 'POST', body: { method: method.id, values } });
            for (const box of boxes.values()) box.value = '';
            if (valid()) await pluginList();
          });
        } else if (method.type === 'oauth') {
          if (method.scopes?.length) wrapper.append(node('p', method.scopes.join(' · ')));
          act(wrapper, '获取授权链接', async () => {
            const valid = isCurrent();
            const data = await read(path + '/connect', { method: 'POST', body: { method: method.id } });
            const href = authorizedPage(data.authorizeUrl);
            if (!valid()) return;
            act(wrapper, '在系统浏览器中授权', () => {
              waiting = true;
              if (window.HarmonyRandom?.openExternal) window.HarmonyRandom.openExternal(href);
              else window.open(href, '_blank', 'noopener,noreferrer');
            });
            act(wrapper, '授权后刷新连接', refresh);
          });
        }
      }
      for (const conn of connected) {
        panel.append(node('p', conn.name || conn.id));
        confirmAction(panel, '断开 ' + (conn.name || conn.id), '将从服务器移除此账号的插件凭据。', async () => {
          const valid = isCurrent();
          await read(path + '/disconnect', { method: 'POST', body: { secretId: conn.id } });
          if (valid()) await refresh();
        });
      }
      if (cloud && !feature && !connected.length && install.authMethod)
        confirmAction(panel, '断开连接', '将清除这个实例的所有插件凭据。', async () => {
          const valid = isCurrent();
          await read(path + '/disconnect', { method: 'POST', body: {} });
          if (valid()) await pluginList();
        });
      confirmAction(
        panel,
        '卸载插件',
        cloud ? '卸载会移除此安装实例及其保存的凭据。' : '卸载会移除服务器上的插件目录，包括其中手动增加的文件。',
        async () => {
          const valid = isCurrent();
          await read(path, { method: 'DELETE', ...(cloud ? {} : { body: { mutationId: operationId() } }) });
          if (valid()) await pluginList();
        }
      );
    });
  }
  function monitor() {
    return screen(
      '服务器监控',
      async () => {
        try {
          return { path: '/v0/system-monitor', data: await read('/v0/system-monitor') };
        } catch (e) {
          if (!unsupported(e)) throw e;
        }
        const { surfaces } = await read('/v0/surfaces');
        const monitor = surfaces.find((s) => s.type === 'system_monitor');
        if (!monitor) return {};
        const path = '/v0/surfaces/system-monitor/' + component(monitor.id);
        return { path, data: await read(path) };
      },
      ({ path, data }) => {
        if (!data) {
          act(panel, '启用监控面板', async () => {
            const valid = isCurrent();
            await read('/v0/surfaces', {
              method: 'POST',
              body: { id: operationId(), name: '服务器监控', type: 'system_monitor' }
            });
            if (valid()) await monitor();
          });
          return;
        }
        const facts = node('div'),
          details = node('details'),
          raw = node('pre');
        details.append(node('summary', '内核、显卡、磁盘、进程与采样历史'), raw);
        raw.style.cssText = 'max-height:35vh;overflow:auto;white-space:pre-wrap';
        panel.append(facts, details);
        function render(s) {
          const unavailable = '等待采样';
          const bytes = (value) =>
            Number.isFinite(value) ? (value / 1073741824).toFixed(2) + ' GiB' : unavailable;
          const pct = (value) => (Number.isFinite(value) ? value.toFixed(1) + '%' : unavailable);
          facts.replaceChildren(
            node('h4', s.host.hostname + ' · ' + s.host.osName),
            node('p', s.cpu.model + ' · ' + s.cpu.logicalCores + ' 核 · ' + pct(s.cpu.usagePercent)),
            node('p', '内存 ' + bytes(s.memory.usedBytes) + ' / ' + bytes(s.memory.totalBytes)),
            node('p', '进程 ' + s.processes.total + ' · ' + new Date(s.sampledAt).toLocaleTimeString())
          );
          raw.textContent = details.open ? JSON.stringify(s, null, 2) : '';
          details.ontoggle = () => {
            raw.textContent = details.open ? JSON.stringify(s, null, 2) : '';
          };
        }
        render(data);
        const valid = isCurrent();
        let timer;
        async function poll() {
          if (!valid()) return;
          if (!document.hidden)
            try {
              const next = await read(path);
              if (!valid()) return;
              render(next);
              notice.textContent = '';
            } catch (e) {
              if (valid()) notice.textContent = e.message;
            }
          if (valid()) timer = setTimeout(poll, Math.max(1000, data.intervalMs || 1000));
        }
        timer = setTimeout(poll, Math.max(1000, data.intervalMs || 1000));
        onLeave(() => clearTimeout(timer));
      }
    );
  }
  act(nav, '插件', pluginList);
  act(nav, '服务器监控', monitor);
  return {
    async openPlugin(id, alive) {
      const snapshot = await readPlugins(read);
      if (!alive()) return;
      const entry = snapshot?.catalog.find((p) => (p.id || p.pluginId) === id);
      if (!entry) throw Error('服务器插件目录中没有此项目');
      await pluginDetail(snapshot, entry);
    }
  };
}
