import { t } from './locale.js';
import { AccountApi, artifactId } from './account-api.js';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}
function field(parent, label, tag = 'input') {
  const wrapper = element('label', label), input = element(tag);
  wrapper.append(input); parent.append(wrapper);
  return input;
}
function select(parent, label, choices, initial) {
  const input = field(parent, label, 'select');
  for (const [value, name] of choices) {
    const option = element('option', name); option.value = value; input.append(option);
  }
  input.value = initial;
  return input;
}
function checkbox(parent, label, checked) {
  const input = field(parent, label);
  input.type = 'checkbox'; input.checked = checked;
  return input;
}
const senderColors = {
  gray: '#e8e6dc', blue: '#e0ecff', green: '#dfefdf', purple: '#eee3fa', rose: '#f6e0e6', sand: '#f5e8d3'
};
const relations = { friend: '好友', requested: '已发送邀请', pending: '待你接受', none: '', rejected: '' };

export function mountAccountHub(host, client, { onSettings = () => {} } = {}) {
  const api = new AccountApi(client), root = element('details'), page = element('section');
  let disposed = false, appliedVersion = -1;
  const nav = element('nav'), message = element('p');
  root.className = 'account-hub secondary-panel';
  nav.className = 'account-sections';
  nav.setAttribute('aria-label', t('账户与工具'));
  message.setAttribute('role', 'status');
  page.className = 'account-page';
  root.append(element('summary', t('账户与工具')), nav, message, page);
  host.replaceChildren(root);
  const live = area => !disposed && page.contains(area);
  function apply(snapshot) {
    if (disposed || snapshot.version < appliedVersion) return;
    appliedVersion = snapshot.version;
    document.documentElement.style.setProperty('--account-bubble', senderColors[snapshot.values.userMessageBubbleColor] || senderColors.gray);
    onSettings(snapshot.values);
  }
  // The navigation and message belong to this login. Late results from a previous
  // tab must neither replace the current view nor expose the previous login.
  function view(title) {
    const area = element('div');
    message.textContent = '';
    area.className = 'secondary-group account-content';
    for (const entry of nav.children) {
      if (entry.dataset.view === title) entry.setAttribute('aria-current', 'page');
      else entry.removeAttribute('aria-current');
    }
    page.replaceChildren(element('h3', t(title)), area);
    return area;
  }
  function button(parent, label, action) {
    const btn = element('button', label);
    btn.type = 'button'; parent.append(btn);
    btn.onclick = async () => {
      btn.disabled = true; message.textContent = '';
      try { await action(); }
      catch (e) { if (!disposed && root.contains(btn)) message.textContent = e.message; }
      finally { btn.disabled = false; }
    };
    return btn;
  }
  // This variant associates request errors with the view that started the load.
  async function show(name, render) {
    const area = view(name);
    area.setAttribute('aria-busy', 'true');
    try { await render(area); }
    catch (e) { if (live(area)) message.textContent = e.message; }
    finally { area.removeAttribute('aria-busy'); }
  }
  async function profile(area) {
    const p = await api.profile();
    if (!live(area)) return;
    const name = [p.firstName, p.lastName].filter(Boolean).join(' ');
    const identity = element('div'), avatar = element('span'), description = element('div');
    identity.className = 'account-identity';
    avatar.className = 'secondary-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = Array.from(name || p.username || 'H')[0].toUpperCase();
    description.append(element('strong', name || p.username || 'Happy 账户'));
    if (p.username) description.append(element('small', '@' + p.username));
    identity.append(avatar, description);
    area.append(identity, element('p', '账户 ID　' + p.id));
    area.append(element('p', '已连接服务　' + ((p.connectedServices || []).join('、') || '无')));
    if (p.github) {
      area.append(element('p', 'GitHub　' + (p.github.login || '已关联')));
      button(area, '解除 GitHub 关联', async () => {
        if (!window.confirm('解除当前 Happy 账户与 GitHub 的关联？')) return;
        await api.disconnectGithub();
        if (live(area)) await show('个人资料', profile);
      });
    } else {
      button(area, '获取 GitHub 授权链接', async () => {
        const url = await api.githubUrl();
        if (!live(area)) return;
        const input = field(area, '复制链接到系统浏览器完成授权，然后刷新资料');
        input.value = url; input.readOnly = true; input.select();
      });
    }
  }
  async function settings(area) {
    let snapshot = await api.settings();
    if (!live(area)) return;
    apply(snapshot);
    const enter = checkbox(area, '回车发送消息', snapshot.values.agentInputEnterToSend ?? true);
    const sort = checkbox(area, '按最新活动排列会话', snapshot.values.sortSessionsByActivity ?? true);
    const color = select(area, '我的消息气泡颜色', Object.keys(senderColors).map((key, index) => [key, ['灰','蓝','绿','紫','玫瑰','沙色'][index]]), snapshot.values.userMessageBubbleColor || 'gray');
    button(area, '保存设置', async () => {
      const changes = {};
      if (enter.checked !== (snapshot.values.agentInputEnterToSend ?? true)) changes.agentInputEnterToSend = enter.checked;
      if (sort.checked !== (snapshot.values.sortSessionsByActivity ?? true)) changes.sortSessionsByActivity = sort.checked;
      if (color.value !== (snapshot.values.userMessageBubbleColor || 'gray')) changes.userMessageBubbleColor = color.value;
      if (Object.keys(changes).length) snapshot = await api.saveSettings(snapshot, changes);
      apply(snapshot);
      if (live(area)) message.textContent = '设置已保存';
    });
  }
  async function usage(area) {
    const period = select(area, '时间范围', [['1','最近 24 小时'],['7','最近 7 天'],['30','最近 30 天']], '7');
    const session = select(area, '会话', [['','全部会话'], ...Array.from(client.sessions.values(), s => [s.id, s.metadata?.name || s.metadata?.path || s.id])], '');
    const rows = element('div'); area.append(rows);
    async function load() {
      const record = await api.usage(Number(period.value), session.value);
      rows.replaceChildren(element('p', '使用报告　' + record.totalReports));
      for (const item of record.usage.slice().reverse()) {
        const line = Object.entries(item.tokens || {}).map(([key, n]) => key + ' ' + n.toLocaleString()).join('，');
        const cost = Object.entries(item.cost || {}).map(([key, n]) => key + ' $' + n.toFixed(4)).join('，');
        rows.append(element('p', [new Date(item.timestamp * 1000).toLocaleString(), line, cost].filter(Boolean).join(' · ')));
      }
    }
    button(area, '查询用量', load); await load();
  }
  function person(area, user) {
    const row = element('article'); area.append(row);
    const name = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || user.id;
    row.append(element('p', [name, user.username && '@' + user.username, relations[user.status]].filter(Boolean).join(' · ')));
    if (user.bio) row.append(element('p', user.bio));
    async function change(add, label) {
      if (!window.confirm(label + '「' + name + '」？')) return;
      const { user: updated } = await api.friend(user.id, add);
      if (!live(row)) return;
      const replacement = element('div');
      if (updated) person(replacement, updated);
      row.replaceWith(replacement);
    }
    const actions = user.status === 'pending' ? [['接受邀请', true],['拒绝邀请',false]]
      : user.status === 'friend' ? [['移除好友',false]]
      : user.status === 'requested' ? [['撤回邀请',false]] : [['发送好友邀请',true]];
    for (const [label, add] of actions) button(row, label, () => change(add, label));
  }
  async function friends(area) {
    const query = field(area, '搜索 Happy 用户名'), rows = element('div');
    button(area, '搜索用户', async () => {
      if (!query.value.trim()) throw Error('请输入用户名');
      const { users } = await api.search(query.value);
      rows.replaceChildren();
      if (!users.length) rows.append(element('p', t('未找到用户')));
      for (const user of users) person(rows, user);
    });
    area.append(rows);
    const { friends } = await api.friends();
    if (!friends.length) rows.append(element('p','暂无好友或邀请'));
    for (const user of friends) person(rows, user);
  }
  async function inbox(area) {
    const list = element('div'), days = new Map();
    list.className = 'account-feed';
    area.classList.add('inbox-content');
    area.append(list);
    let cursor;
    const more = button(area, '更早的动态', load);
    async function load() {
      const data = await api.feed(cursor);
      if (!data.items.length && !cursor) {
        const empty = element('p', t('收件箱为空'));
        empty.className = 'secondary-empty';
        list.append(empty);
      }
      for (const item of data.items) {
        const row = element('article'), b = item.body;
        const date = new Date(item.createdAt), day = date.toLocaleDateString();
        if (!days.has(day)) {
          const group = element('div'), heading = element('h4', day);
          group.className = 'secondary-group';
          days.set(day, group);
          list.append(heading, group);
        }
        const time = element('time', date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        if (Number.isFinite(date.getTime())) time.dateTime = date.toISOString();
        row.append(time);
        if (b.kind === 'text') row.append(element('p',b.text));
        else {
          row.append(element('p', b.kind === 'friend_request' ? '收到好友邀请' : '好友邀请已接受'));
          button(row, '查看用户', async () => {
            const { user } = await api.user(b.uid);
            if (!live(area)) return;
            const details = view('用户资料');
            person(details, user);
            button(details, '返回收件箱', () => show('收件箱', inbox));
          });
        }
        days.get(day).append(row);
      }
      const next = data.items.at(-1)?.cursor;
      more.hidden = !data.hasMore || !next || cursor === next;
      cursor = next;
    }
    more.hidden = true; await load();
  }
  function editor(row) {
    const area = view(row ? '编辑文稿' : '新建文稿');
    const title = field(area, t('标题')), text = field(area, '正文', 'textarea');
    title.value = row?.header.title || ''; text.value = row?.body.body || ''; text.rows = 8;
    const draft = checkbox(area, '存为草稿', !!row?.header.draft), id = row?.id || artifactId();
    button(area, '保存文稿', async () => {
      if (row) await api.updateArtifact(row, title.value, text.value, draft.checked);
      else await api.createArtifact(id, { title: title.value, draft: draft.checked }, { body: text.value });
      if (live(area)) await show('文稿', artifacts);
    });
    if (row) button(area, '删除文稿', async () => {
      if (!window.confirm('永久删除这篇文稿？')) return;
      await api.deleteArtifact(id);
      if (live(area)) await show('文稿', artifacts);
    });
    button(area, '返回文稿列表', () => show('文稿', artifacts));
  }
  async function artifacts(area) {
    button(area, '新建文稿', () => editor(null));
    const rows = await api.artifacts();
    if (!rows.length) area.append(element('p', '暂无文稿'));
    for (const row of rows) {
      if (row.locked) { area.append(element('p', row.id + ' · 无法解密')); continue; }
      button(area, (row.header.draft ? '草稿 · ' : '') + (row.header.title || '无标题'), async () => {
        const full = await api.artifact(row.id);
        if (live(area)) editor(full);
      });
    }
  }
  const views = new Map([['个人资料',profile],['账户设置',settings],['用量',usage],['好友',friends],['收件箱',inbox],['文稿',artifacts]]);
  for (const [name, render] of views) {
    const entry = button(nav, t(name), () => show(name, render));
    entry.dataset.view = name;
  }
  void api.settings().then(apply).catch(() => {});
  const dispose = () => {
    disposed = true; host.replaceChildren();
    document.documentElement.style.removeProperty('--account-bubble');
  };
  dispose.openTab=name=>{root.open=true;return show(name,views.get(name));};
  return dispose;
}
