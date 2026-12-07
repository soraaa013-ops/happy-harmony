import { t } from './locale.js';
import { relativePath, workspaceFiles } from './workspace-files.js';
import { b64 } from './crypto.js';
import { diffTable } from './file-diff.js';

function element(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}
function button(label, action) {
  const el = element('button', label);
  el.type = 'button';
  el.onclick = action;
  return el;
}

export function mountSessionFiles(host) {
  const section = element('details'),
    toggle = element('summary', '项目文件与 Git 变更');
  const nav = element('div'),
    body = element('div'),
    status = element('p');
  section.style.cssText = 'margin:0;padding:12px 16px;border:0;border-bottom:1px solid var(--line)';
  body.style.cssText = 'max-height:55vh;overflow:auto;overflow-wrap:anywhere';
  status.setAttribute('role', 'status');
  status.className = 'hint';
  section.append(toggle, nav, status, body);
  host.append(section);
  let client,
    sessionId,
    api,
    generation = 0,
    folder = '.';
  function current(ticket) {
    return generation === ticket && section.open;
  }
  function begin() {
    body.replaceChildren();
    status.textContent = '正在读取…';
    return ++generation;
  }
  function showError(err) {
    status.textContent = err?.message || '读取失败';
  }
  async function load(request, render) {
    const ticket = begin();
    try {
      const value = await request();
      if (!current(ticket)) return;
      status.textContent = '';
      render(value);
    } catch (err) {
      if (current(ticket)) showError(err);
    }
  }
  function row(label, action) {
    const el = button(label, action);
    el.style.cssText = 'display:block;width:100%;text-align:left;overflow-wrap:anywhere;margin:3px 0';
    body.append(el);
  }
  function displayText(text) {
    const pre = element('pre', text);
    pre.style.cssText = 'font-size:12px;line-height:1.6;white-space:pre;overflow:auto;user-select:text';
    body.append(pre);
  }
  function files(path = folder) {
    folder = path;
    load(
      () => api.list(path),
      (entries) => {
        body.append(element('p', path === '.' ? t('项目根目录') : path));
        if (path !== '.') row('↑ 上一级目录', () => files(path.split('/').slice(0, -1).join('/') || '.'));
        for (const entry of entries) {
          const child = path === '.' ? entry.name : path + '/' + entry.name;
          if (entry.type === 'directory') row(entry.name + '/', () => files(child));
          else if (entry.type === 'file') row(entry.name, () => file(child));
          else body.append(element('p', entry.name + '（特殊文件）'));
        }
        if (!entries.length) body.append(element('p', '目录为空'));
        body.append(button('新建文本文件', () => edit(null, '', null)));
      }
    );
  }
  function file(path, lineNumber) {
    load(
      () => api.read(path),
      (result) => {
        body.append(
          element('h3', path),
          button('返回目录', () => files(path.split('/').slice(0, -1).join('/') || '.'))
        );
        if (result.text !== null) {
          body.append(button(t('编辑'), () => edit(path, result.text, result.hash)));
          if (lineNumber) {
            const lines = result.text.split('\n');
            const pre = element('pre');
            const mark = element('mark', lines[lineNumber - 1]);
            pre.style.cssText = 'overflow:auto;white-space:pre;max-height:40vh;font-size:12px';
            pre.append(
              lines.slice(0, lineNumber - 1).join('\n') + (lineNumber > 1 ? '\n' : ''),
              mark,
              '\n' + lines.slice(lineNumber).join('\n')
            );
            body.append(pre);
            pre.scrollTop = mark.offsetTop - pre.offsetTop - pre.clientHeight / 3;
          } else displayText(result.text || '（空文件）');
        } else {
          const prefix = Array.from(result.bytes.subarray(0, 12), (byte) =>
            byte.toString(16).padStart(2, '0')
          ).join('');
          const type = prefix.startsWith('89504e470d0a1a0a')
            ? 'png'
            : prefix.startsWith('ffd8ff')
              ? 'jpeg'
              : prefix.startsWith('47494638')
                ? 'gif'
                : /^52494646........57454250/.test(prefix)
                  ? 'webp'
                  : null;
          if (type) {
            const image = element('img');
            image.alt = path;
            image.style.cssText = 'display:block;max-width:100%;max-height:38vh';
            image.src = 'data:image/' + type + ';base64,' + b64(result.bytes);
            body.append(image);
          }
          body.append(element('p', '二进制文件 · ' + result.size + ' 字节'));
        }
        if (typeof window.HarmonyRandom?.saveFile === 'function') {
          const save = button('保存到手机', () => {
            const ticket = generation;
            save.disabled = true;
            const done = (event) => {
              if (current(ticket)) {
                status.textContent = event.detail?.error || '已保存到手机';
                save.disabled = false;
              }
            };
            window.addEventListener('harmony-save', done, { once: true });
            try {
              window.HarmonyRandom.saveFile(path.split('/').pop(), b64(result.bytes));
            } catch (e) {
              window.removeEventListener('harmony-save', done);
              save.disabled = false;
              showError(e);
            }
          });
          body.append(save);
        }
      }
    );
  }
  function edit(path, original, hash) {
    const ticket = begin();
    status.textContent = '';
    const name = element('input'),
      editor = element('textarea');
    editor.rows = 14;
    editor.setAttribute('aria-label', '文件内容');
    editor.spellcheck = false;
    editor.value = original;
    if (!path) {
      name.placeholder = '文件名';
      name.setAttribute('aria-label', '文件名');
      body.append(name);
    } else body.append(element('h3', path));
    const save = button('保存到服务器', async () => {
      save.disabled = true;
      try {
        if (!path && (!name.value || /[\/\\]/.test(name.value))) throw Error('请输入当前目录中的文件名');
        const dest = path || relativePath(folder === '.' ? name.value : folder + '/' + name.value);
        // A textarea normalizes line endings. Preserve CRLF files during edits.
        const crlf = original.includes('\r\n') && !original.replaceAll('\r\n', '').includes('\n');
        const text = crlf ? editor.value.replaceAll('\n', '\r\n') : editor.value;
        await api.write(dest, text, hash);
        if (current(ticket)) file(dest);
      } catch (err) {
        if (current(ticket)) {
          showError(err);
          save.disabled = false;
        }
      }
    });
    body.append(
      editor,
      save,
      button('取消编辑', () => (path ? file(path) : files()))
    );
  }
  function changes() {
    load(
      () => api.changes(),
      (entries) => {
        if (!entries.length) body.append(element('p', '工作区干净'));
        for (const entry of entries) {
          const label = entry.from ? entry.from + ' → ' + entry.path : entry.path;
          if (entry.index !== ' ' && entry.index !== '?')
            row('已暂存 ' + entry.index + ' · ' + label, () => diff(entry, true));
          if (entry.worktree !== ' ')
            row((entry.worktree === '?' ? '未跟踪' : '未暂存 ' + entry.worktree) + ' · ' + label, () =>
              diff(entry, false)
            );
        }
      }
    );
  }
  function diff(entry, staged) {
    load(
      () => api.diff(entry, staged),
      (text) => {
        body.append(element('h3', entry.path), button('返回变更', changes));
        if (entry.worktree !== 'D' && entry.index !== 'D') body.append(button('查看文件', () => file(entry.path)));
        let split = false;
        const view = element('div');
        const switcher = button('并排对比', () => {
          split = !split;
          switcher.textContent = split ? '统一差异' : '并排对比';
          view.replaceChildren(diffTable(text, split));
        });
        view.append(diffTable(text, split));
        body.append(switcher, view);
      }
    );
  }
  function search() {
    begin();
    status.textContent = '';
    const form = element('form'),
      query = element('input'),
      mode = element('select'),
      results = element('div');
    query.type = 'search';
    query.required = true;
    query.setAttribute('aria-label', '搜索关键词');
    mode.setAttribute('aria-label', '搜索范围');
    for (const text of ['按文件名', '按文件内容']) mode.append(element('option', text));
    const submit = element('button', t('搜索'));
    form.append(query, mode, submit);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const ticket = ++generation;
      results.replaceChildren();
      status.textContent = '搜索中…';
      try {
        const hits = await api.search(query.value, mode.selectedIndex === 1);
        if (!current(ticket)) return;
        status.textContent = '找到 ' + hits.length + ' 项';
        for (const hit of hits) {
          const line = hit.line ? ':' + hit.line + ' ' + hit.text : '';
          const item = button(hit.path + line, () => file(hit.path, hit.line));
          item.style.cssText = 'display:block;overflow-wrap:anywhere;text-align:left';
          results.append(item);
        }
      } catch (err) {
        if (current(ticket)) showError(err);
      }
    };
    body.append(form, results);
  }
  nav.append(
    button('目录', () => files()),
    button('Git 变更', changes),
    button(t('搜索文件'), search)
  );
  section.ontoggle = () => {
    if (section.open && api) files();
    else {
      generation++;
      body.replaceChildren();
      status.textContent = '';
    }
  };
  return {
    setSession(nextClient, session) {
      const id = nextClient && session?.active && !session.locked ? session.id : null;
      if (nextClient === client && sessionId === id) return;
      generation++;
      client = nextClient;
      sessionId = id;
      api = id ? workspaceFiles(client, id) : null;
      folder = '.';
      host.hidden = !id;
      section.open = false;
      body.replaceChildren();
      status.textContent = '';
    }
  };
}
