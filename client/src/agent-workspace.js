import { t } from './locale.js';
import { b64 } from './crypto.js';
import { mediaButton } from './agent-media.js';
import { openArtifactPreview } from './artifact-preview.js';
import { openLivePreview } from './live-preview.js';
import { openGenUiPreview } from './gen-ui-preview.js';
import { registerAgentAdmin } from './agent-admin.js';
import { eventEditor } from './agent-calendar.js';
import { openDocument, operationId } from './agent-documents.js';
import { renderDocumentEditor } from './document-editor.js';

const enc = encodeURIComponent;
const artifactPath = (id) => '/v0/artifacts/' + enc(id);
const vaultPath = (id) => '/v0/surfaces/vault/' + enc(id);
const itemPath = (base, item) => base + (item.kind === 'folder' ? '/folders/' : '/files/') + enc(item.id);

function element(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}
function query(path, pairs) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(pairs)) if (value != null) params.set(name, value);
  const suffix = params.toString();
  return suffix ? path + '?' + suffix : path;
}
function field(placeholder, tag = 'input') {
  const input = element(tag);
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  return input;
}
function ifMatch(record) {
  if (!record.version) throw Error('请刷新资源后重试');
  return { 'If-Match': record.version };
}

export async function uploadVaultFile(agent, file, progress, active = () => true, transfer = {}) {
  let upload;
  if (transfer.id) {
    try {
      ({ upload } = await agent.request('/v0/vault-uploads/' + enc(transfer.id)));
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }
  if (!upload)
    ({ upload } = await agent.request('/v0/vault-uploads', { method: 'POST', body: { size: file.size } }));
  transfer.id = upload.id;
  if (upload.size != null && upload.size !== file.size) throw Error('待传文件与服务器上的上传任务不匹配');
  let received = upload.received || 0;
  const path = '/v0/vault-uploads/' + enc(upload.id);
  while (received < file.size) {
    if (!active()) throw Error('上传已取消');
    const end = Math.min(received + 1024 * 1024, file.size);
    const bytes = new Uint8Array(await file.slice(received, end).arrayBuffer());
    const { upload: next } = await agent.request(path, {
      method: 'PUT',
      body: bytes,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Range': `bytes ${received}-${end - 1}/${file.size}`
      }
    });
    if (next.received !== end) throw Error('服务器返回了不同的上传进度');
    received = end;
    progress(received);
  }
  return upload.id;
}

export function mountAgentWorkspace(host, agent) {
  const workspace = element('details'),
    nav = element('div'),
    panel = element('section'),
    notice = element('p');
  workspace.append(element('summary', 'Agent 工作区'), nav, notice, panel);
  notice.setAttribute('role', 'status');
  panel.style.cssText = 'max-height:70vh;overflow:auto;overflow-wrap:anywhere';
  host.append(workspace);
  let generation = 0,
    disposed = false,
    doc = null;
  let leave;
  function clearView() {
    leave?.();
    leave = null;
    doc?.close();
    doc = null;
  }
  const read = (path, options) => agent.request(path, options);
  function act(parent, label, handler) {
    const btn = element('button', label);
    btn.type = 'button';
    btn.onclick = async () => {
      const ticket = generation;
      btn.disabled = true;
      notice.textContent = '';
      try {
        await handler();
      } catch (e) {
        if (ticket === generation && !disposed) notice.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    };
    parent.append(btn);
    return btn;
  }
  function title(text) {
    panel.append(element('h3', text));
  }
  function pre(value) {
    const block = element('pre', typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    block.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;user-select:text';
    panel.append(block);
  }
  async function screen(name, get, paint) {
    if (disposed) return;
    const ticket = ++generation;
    clearView();
    panel.replaceChildren();
    title(name);
    notice.textContent = '正在读取…';
    try {
      const value = await get();
      if (ticket !== generation || disposed) return;
      notice.textContent = '';
      paint(value);
    } catch (e) {
      if (ticket !== generation || disposed) return;
      notice.textContent = e.message;
      act(panel, t('重试'), () => screen(name, get, paint));
    }
  }
  async function mutate(path, method, body, version, refresh) {
    const ticket = generation;
    await read(path, { method, body, headers: version ? ifMatch(version) : {} });
    if (ticket === generation && !disposed) await refresh();
  }
  function inputAction(placeholder, label, submit, value = '') {
    const control = field(placeholder);
    control.value = value;
    panel.append(control);
    act(panel, label, () => {
      const v = control.value.trim();
      if (!v) throw Error('请输入' + placeholder);
      return submit(v);
    });
  }
  function rows(records, handler) {
    if (!Array.isArray(records)) throw Error('服务器返回的列表格式不受支持');
    if (!records.length) panel.append(element('p', '暂无记录'));
    records.forEach(handler);
  }
  function nextPage(cursor, open) {
    if (cursor != null) act(panel, '下一页', () => open(cursor));
  }
  function save(name, bytes) {
    if (window.HarmonyRandom?.saveFile) {
      const ticket = generation;
      const done = (e) => {
        if (!disposed && generation === ticket) notice.textContent = e.detail?.error || '已保存到手机';
      };
      window.addEventListener('harmony-save', done, { once: true });
      try {
        window.HarmonyRandom.saveFile(name, b64(bytes));
      } catch (e) {
        window.removeEventListener('harmony-save', done);
        throw e;
      }
    } else {
      const url = URL.createObjectURL(new Blob([bytes]));
      const link = element('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  }
  function download(label, name, path) {
    act(panel, label, async () => {
      const ticket = generation;
      const bytes = await read(path, { responseType: 'bytes' });
      if (ticket === generation && !disposed) save(name, bytes);
    });
  }

  const typedPath = (a, type) =>
    a.legacy
      ? '/v0/surfaces/' + type + '/' + enc(a.id)
      : artifactPath(a.id) + '/' + (type === 'todo' ? 'todos' : type);
  function catalog(cursor) {
    return screen(
      '文稿与清单',
      async () => {
        const caps = (await read('/v0/health')).capabilities || {};
        const data = await read(query('/v0/artifacts', { limit: 50, pageCursor: cursor }));
        data.legacy = !caps.collaborativeArtifacts;
        if (data.legacy && !cursor) {
          const surfaces = (await read('/v0/surfaces')).surfaces;
          data.artifacts = [
            ...surfaces
              .filter((s) => ['todo', 'calendar', 'document'].includes(s.type))
              .map((s) => ({
                ...s,
                title: s.name,
                type: s.type === 'document' ? 'rich_document' : s.type,
                legacy: true
              })),
            ...data.artifacts
          ];
        }
        return data;
      },
      (data) => {
        for (const [type, label] of [
          ['rich_document', '文档'],
          ['todo', '待办清单'],
          ['calendar', '日历']
        ]) {
          act(panel, '新建' + label, () =>
            screen(
              '新建' + label,
              async () => {},
              () => {
                const id = operationId(),
                  name = field(t('标题')),
                  text = field('初始 Markdown', 'textarea');
                panel.append(name);
                if (type === 'rich_document') panel.append(text);
                act(panel, t('创建'), async () => {
                  if (!name.value.trim()) throw Error('请输入标题');
                  const payload = data.legacy
                    ? { id, type: type === 'rich_document' ? 'document' : type, name: name.value.trim() }
                    : { id, type, title: name.value.trim() };
                  if (type === 'rich_document') payload.text = text.value;
                  await mutate(data.legacy ? '/v0/surfaces' : '/v0/artifacts', 'POST', payload, null, catalog);
                });
              }
            )
          );
        }
        rows(data.artifacts, (a) => act(panel, (a.title || a.id) + ' · ' + a.type, () => openArtifact(a)));
        nextPage(data.nextPageCursor, catalog);
      }
    );
  }
  function openArtifact(a) {
    if (a.type === 'todo') return todos(a);
    if (a.type === 'rich_document') return documentView(a);
    if (a.type === 'calendar') return calendar(a);
    return versions(a);
  }
  function versions(a, cursor) {
    const base = artifactPath(a.id) + '/versions';
    return screen(
      a.title || a.id,
      () => read(query(base, { pageCursor: cursor })),
      (data) => {
        rows(data.versions, (v) =>
          act(panel, '版本 ' + v.number, () =>
            screen(
              '版本 ' + v.number,
              () => read(base + '/' + v.number),
              (answer) => {
                const detail = answer.version;
                if (detail.summary) pre(detail.summary);
                const preview = a.type === 'html' ? openArtifactPreview : a.type === 'gen_ui' ? previewGenUi : null;
                if (detail.live) {
                  act(panel, '打开实时开发服务', () => {
                    const ticket = generation;
                    return openLivePreview(agent, a.id, { ...detail, title: a.title }, () => ticket === generation && !disposed);
                  });
                } else if (preview)
                  act(panel, '打开交互预览', () => {
                    const ticket = generation;
                    return preview(
                      agent,
                      base + '/' + v.number + '/files',
                      detail,
                      () => ticket === generation && !disposed
                    );
                  });
                rows(detail.files || [], (f) => {
                  const link = base + '/' + v.number + '/files/' + f.path.split('/').map(enc).join('/');
                  download('下载 ' + f.path, f.path.split('/').pop(), link);
                  if (/^(text\/|application\/(json|xml))/.test(f.mimeType || '')) {
                    act(panel, '查看 ' + f.path, () =>
                      screen(
                        f.path,
                        () => read(link, { responseType: 'bytes' }),
                        (bytes) => {
                          pre(new TextDecoder().decode(bytes));
                          act(panel, '返回版本列表', () => versions(a));
                        }
                      )
                    );
                  } else if (/^(image|audio|video)\//.test(f.mimeType || '')) {
                    panel.append(
                      mediaButton('预览 ' + f.path, f.mimeType, () => read(link, { responseType: 'bytes' }))
                    );
                  }
                });
              }
            )
          )
        );
        nextPage(data.nextPageCursor, (c) => versions(a, c));
      }
    );
  }
  function todos(a, scope = 'active') {
    const path = typedPath(a, 'todo'),
      reload = () => todos(a, scope);
    return screen(
      a.title,
      () => read(path + '?scope=' + scope),
      (data) => {
        for (const [s, label] of [
          ['active', '待办'],
          ['completed', '已完成'],
          ['deleted', '已删除']
        ])
          act(panel, label, () => todos(a, s));
        const newId = operationId();
        inputAction('新事项', '添加', (v) => mutate(path, 'POST', { id: newId, text: v }, null, reload));
        rows(data.todos, (item, i) => {
          const itemUrl = path + '/' + enc(item.id);
          const details = element('details');
          details.append(element('summary', item.text));
          panel.append(details);
          const edit = field('事项内容', 'textarea');
          edit.value = item.text;
          details.append(edit);
          act(details, '保存文字', () => mutate(itemUrl, 'PATCH', { text: edit.value }, item, reload));
          for (const [s, label] of [
            ['active', '恢复为待办'],
            ['completed', '标记完成'],
            ['deleted', '移入已删除']
          ]) {
            if (s !== item.status)
              act(details, label, () => mutate(itemUrl, 'PATCH', { status: s }, item, reload));
          }
          if (scope === 'active' && i)
            act(details, '上移', () =>
              mutate(itemUrl + '/reorder', 'POST', { afterId: data.todos[i - 2]?.id ?? null }, item, reload)
            );
          act(details, '修改历史', () =>
            history(item.text, itemUrl + '/versions', 'versions', 'afterVersion', 'nextAfterVersion')
          );
        });
      }
    );
  }
  function history(name, path, key, param, next, cursor) {
    return screen(
      name,
      () => read(query(path, { [param]: cursor })),
      (d) => {
        rows(d[key], (entry) => pre(entry));
        nextPage(d[next], (c) => history(name, path, key, param, next, c));
      }
    );
  }
  function documentView(a, seq) {
    const path = typedPath(a, 'document');
    return screen(
      a.title,
      () => read(query(path, { seq })),
      (data) => {
        pre(data.document.text);
        act(panel, '编辑当前文档', () => documentEdit(a));
        act(panel, '查看评论', () => screen('文档评论', () => read(query(path + '/state', {seq})), (state) => {
          doc = openDocument(state);
          const threads = doc.comments.list();
          if (!threads.length) panel.append(element('p','暂无评论'));
          for (const thread of threads) {
            panel.append(element('h4',thread.resolved ? '已解决' : '讨论'));
            for (const c of thread.comments) pre((c.author || '作者未知') + ' · ' + c.text);
          }
        }));
        act(panel, '版本历史', () => docHistory(a));
      }
    );
  }
  function docHistory(a, afterSeq) {
    return screen(
      '文档历史',
      () => read(query(typedPath(a, 'document') + '/updates', { afterSeq })),
      (data) => {
        rows(data.updates, (v) =>
          act(panel, '版本 ' + v.seq + ' · ' + (v.source || ''), () => documentView(a, v.seq))
        );
        nextPage(data.nextAfterSeq, (c) => docHistory(a, c));
      }
    );
  }
  function documentEdit(a) {
    const path = typedPath(a, 'document');
    return screen(
      '编辑 ' + a.title,
      () => Promise.all([read(path + '/state'), read('/v0/profile').catch(() => ({}))]),
      ([state, {profile}]) => {
        doc = openDocument(state, profile?.userId);
        const editor = doc;
        const form = renderDocumentEditor(panel, editor, act);
        const syncStatus=element('p');syncStatus.setAttribute('role','status');panel.append(syncStatus);
        let pending, loading, failures=0, timer;
        function readChanges(){
          const statePath=path+'/state';
          return read(query(statePath,{stateVector:editor.stateVector()})).catch(error=>{
            if(error.status===414)return read(statePath);
            throw error;
          });
        }
        async function sync() {
          if(pending || doc!==editor || form.composing())return;
          if(loading)return loading;
          loading=readChanges().then(state=>{
            if(doc!==editor || pending || form.composing())return;
            const merged=form.merge(state);failures=0;
            if(merged)syncStatus.textContent='已合入协作者的更改';
            else if(syncStatus.dataset.failed)syncStatus.textContent='';
            delete syncStatus.dataset.failed;
          }).catch(error=>{
            if(doc===editor){
              failures++;
              syncStatus.textContent='暂时无法同步协作更改，本机编辑保留在此页。';
              syncStatus.dataset.failed='true';
            }
            throw error;
          }).finally(()=>{loading=null;});
          return loading;
        }
        function schedule() {
          clearTimeout(timer);
          if(doc===editor && !pending)timer=setTimeout(poll,Math.min(30000,4000*2**Math.min(failures,3)));
        }
        function poll() {
          clearTimeout(timer);
          // A local Agent can remain reachable when the system reports no internet.
          if(document.hidden || !panel.getClientRects().length){schedule();return;}
          void sync().catch(()=>{}).finally(schedule);
        }
        window.addEventListener('online',poll);
        document.addEventListener('visibilitychange',poll);
        leave=()=>{clearTimeout(timer);window.removeEventListener('online',poll);document.removeEventListener('visibilitychange',poll);};
        schedule();
        act(panel,'同步协作更改',sync);
        act(panel, '保存文档', async () => {
          if (!pending) {
            await sync();
            if(doc!==editor)return;
            form.freeze();
            if(!editor.dirty()){await documentView(a);return;}
            pending = { mutationId:operationId(), update: editor.update() };
          }
          const ack=await read(path+'/updates',{method:'POST',body:pending});
          if(!Number.isSafeInteger(ack?.seq) || ack.seq<1)throw Error('服务器尚未确认文稿版本。请重试保存，同一更改将复用原编号。');
          if(doc!==editor)return;
          // A peer can delete the edited block between the preflight and the append.
          const confirmed=await readChanges();
          if(doc!==editor)return;
          const needsRecovery=form.confirm(confirmed);
          editor.acknowledged();
          if(needsRecovery){
            pending=null;schedule();
            syncStatus.textContent='协作者同时删除了已编辑的块。请处理下方保留的本机文字。';
          }else await documentView(a);
        });
      }
    );
  }
  function calendar(a, month = new Date()) {
    const path = typedPath(a, 'calendar'),
      year = month.getFullYear(),
      m = month.getMonth();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const range = { from: +new Date(year, m, 1), to: +new Date(year, m + 1, 1), timeZone: tz };
    const reload = () => calendar(a, month);
    return screen(
      a.title + ' · ' + year + '年' + (m + 1) + '月',
      () => read(query(path, range)),
      (data) => {
        act(panel, '上月', () => calendar(a, new Date(year, m - 1, 1)));
        act(panel, '下月', () => calendar(a, new Date(year, m + 1, 1)));
        act(panel, '新建日程', () =>
          screen(
            '新建日程',
            async () => {},
            () => {
              const id = operationId(),
                payload = eventEditor(panel);
              act(panel, '创建日程', () => mutate(path, 'POST', { id, ...payload() }, null, reload));
            }
          )
        );
        const events = new Map(data.events.map((e) => [e.id, e]));
        rows(data.occurrences, (o) => {
          const event = events.get(o.eventId);
          if (!event) return;
          const when = o.timing.kind === 'timed' ? new Date(o.timing.start).toLocaleString() : o.timing.startDate;
          act(panel, when + ' ' + event.title, () =>
            screen(
              event.title,
              async () => event,
              (e) => {
                pre(e.timing);
                if (e.notes) pre(e.notes);
                if (e.location) pre(e.location);
                const item = path + '/' + enc(e.id);
                act(panel, '编辑整个日程', () =>
                  screen(
                    '编辑日程',
                    async () => {},
                    () => {
                      const payload = eventEditor(panel, e);
                      act(panel, '保存日程', () => mutate(item, 'PATCH', payload(), e, reload));
                    }
                  )
                );
                act(panel, '查看历史', () =>
                  history(e.title, item + '/versions', 'versions', 'afterVersion', 'nextAfterVersion')
                );
                act(panel, '删除整个日程', () => {
                  if (window.confirm('删除这个日程及其所有重复项？')) return mutate(item, 'DELETE', {}, e, reload);
                });
              }
            )
          );
        });
        if (data.truncated) panel.append(element('p', '本月日程超过服务器显示上限'));
      }
    );
  }

  function vaults() {
    return screen(
      'Vault',
      () => read('/v0/surfaces'),
      (data) => {
        const id = operationId();
        inputAction('Vault 名称', '新建 Vault', (name) =>
          mutate('/v0/surfaces', 'POST', { type: 'vault', id, name }, null, vaults)
        );
        rows(
          data.surfaces.filter((s) => s.type === 'vault'),
          (s) => act(panel, s.name, () => vaultFolder(s, []))
        );
      }
    );
  }
  function vaultUpload(actionLabel, place) {
    const input = field('选择上传文件');
    input.type = 'file';
    panel.append(input);
    let previous, transfer, completedId, operation;
    act(panel, actionLabel, async () => {
      const source = input.files?.[0];
      if (!source) throw Error('请选择文件');
      if (source !== previous) {
        previous = source;
        transfer = {};
        completedId = null;
        operation = operationId();
      }
      const ticket = generation,
        active = () => ticket === generation && !disposed;
      input.disabled = true;
      try {
        if (!completedId)
          completedId = await uploadVaultFile(
            agent,
            source,
            (n) => {
              if (active()) notice.textContent = '已上传 ' + n + ' / ' + source.size + ' 字节';
            },
            active,
            transfer
          );
        if (active()) await place(source, completedId, operation);
      } finally {
        input.disabled = false;
      }
    });
  }
  function vaultFolder(s, parents, cursor) {
    const base = vaultPath(s.id),
      parent = parents[parents.length - 1],
      reload = () => vaultFolder(s, parents);
    const canWrite = s.access !== 'none' && s.access !== 'read';
    return screen(
      [s.name, ...parents.map((p) => p.name)].join(' / '),
      () => read(query(base + '/items', { parentId: parent?.id, sort: 'name', limit: 100, pageCursor: cursor })),
      (data) => {
        if (parent) act(panel, '上一级', () => vaultFolder(s, parents.slice(0, -1)));
        act(panel, '回收站', () => vaultTrash(s));
        act(panel, '版本保留策略', () => vaultPolicy(s, parents));
        download(
          '下载此目录',
          (parent?.name || s.name) + '.zip',
          parent ? itemPath(base, parent) + '/zip' : base + '/zip'
        );
        if (canWrite) {
          const id = operationId();
          inputAction('文件夹名称', '新建文件夹', (name) =>
            mutate(
              base + '/folders',
              'POST',
              { name, id, parentId: parent?.id ?? null, mutationId: id },
              null,
              reload
            )
          );
          vaultUpload('上传文件', (file, uploadId, id) =>
            mutate(
              base + '/files',
              'POST',
              { name: file.name, id, parentId: parent?.id ?? null, uploadId, mutationId: id },
              null,
              reload
            )
          );
        }
        rows(data.items, (item) => {
          const detail = element('details');
          detail.append(element('summary', item.name + (item.kind === 'folder' ? '/' : '')));
          panel.append(detail);
          if (item.kind === 'folder') act(detail, '打开文件夹', () => vaultFolder(s, [...parents, item]));
          else act(detail, '查看文件与版本', () => vaultFile(s, item, parents));
          act(detail, '活动记录', () =>
            history(item.name, itemPath(base, item) + '/activity', 'activity', 'pageCursor', 'nextPageCursor')
          );
          if (canWrite) {
            act(detail, '移动到其他目录', () => moveVaultItem(s, item, []));
            const name = field('新名称');
            name.value = item.name;
            detail.append(name);
            act(detail, t('重命名'), () =>
              mutate(itemPath(base, item), 'PATCH', { name: name.value, mutationId: operationId() }, item, reload)
            );
            act(detail, '移入回收站', () =>
              mutate(itemPath(base, item) + '/delete', 'POST', { mutationId: operationId() }, item, reload)
            );
          }
        });
        nextPage(data.nextPageCursor, (c) => vaultFolder(s, parents, c));
      }
    );
  }
  function vaultFile(s, item, parents, cursor) {
    const base = itemPath(vaultPath(s.id), item);
    return screen(
      item.name,
      () => read(query(base + '/versions', { pageCursor: cursor })),
      (data) => {
        act(panel, '返回目录', () => vaultFolder(s, parents));
        if (s.access !== 'read' && s.access !== 'none')
          vaultUpload('上传新版本', (_file, uploadId, operationId) =>
            mutate(base + '/versions', 'POST', { operationId, uploadId, mutationId: operationId }, item, () =>
              vaultFolder(s, parents)
            )
          );
        rows(data.versions, (v) => {
          const path = base + '/versions/' + v.number;
          const suffix = item.kind === 'artifact' ? '/zip' : '/content';
          const type = v.artifact?.type || item.artifact?.type;
          const preview = type === 'html' ? openArtifactPreview : type === 'gen_ui' ? previewGenUi : null;
          if (item.kind === 'artifact' && preview) {
            act(panel, '打开交互预览 v' + v.number, async () => {
              const ticket = generation;
              const { version } = await read(path);
              if (ticket !== generation || disposed) return;
              await preview(
                agent,
                path + '/artifact',
                { ...version.artifact, title: item.name },
                () => ticket === generation && !disposed
              );
            });
          }
          if (s.access !== 'read' && s.access !== 'none' && v.number !== item.latestVersion) {
            const op = operationId();
            act(panel, '将 v' + v.number + ' 设为新版本', () =>
              mutate(
                base + '/versions',
                'POST',
                { operationId: op, fromVersion: v.number, mutationId: op },
                item,
                () => vaultFolder(s, parents)
              )
            );
          }
          download('下载 v' + v.number + ' · ' + v.size + ' 字节', item.name, path + suffix);
          if (
            item.kind === 'file' &&
            (/^text\//.test(item.mediaType || '') || /\.(md|txt|js|json|css|ya?ml|py)$/i.test(item.name))
          ) {
            act(panel, '预览 v' + v.number, () =>
              screen(
                item.name,
                () => read(path + suffix, { responseType: 'bytes' }),
                (bytes) => {
                  pre(new TextDecoder().decode(bytes));
                  act(panel, '返回版本', () => vaultFile(s, item, parents));
                }
              )
            );
          }
          if (s.access !== 'read' && s.access !== 'none')
            act(panel, v.pinned ? '取消固定 v' + v.number : '固定 v' + v.number, () =>
              mutate(path + (v.pinned ? '/unpin' : '/pin'), 'POST', { mutationId: operationId() }, null, () =>
                vaultFile(s, item, parents)
              )
            );
        });
        nextPage(data.nextPageCursor, (c) => vaultFile(s, item, parents, c));
      }
    );
  }
  function moveVaultItem(s, item, parents, cursor) {
    const base = vaultPath(s.id),
      folder = parents[parents.length - 1];
    return screen(
      '选择目标目录 · ' + [s.name, ...parents.map((v) => v.name)].join('/'),
      () => read(query(base + '/items', { parentId: folder?.id, limit: 100, pageCursor: cursor })),
      (d) => {
        if (folder) act(panel, '上一级', () => moveVaultItem(s, item, parents.slice(0, -1)));
        act(panel, '移动到此目录', () =>
          mutate(
            itemPath(base, item),
            'PATCH',
            { parentId: folder?.id || null, mutationId: operationId() },
            item,
            () => vaultFolder(s, parents)
          )
        );
        for (const child of d.items.filter((v) => v.kind === 'folder' && v.id !== item.id))
          act(panel, child.name + '/', () => moveVaultItem(s, item, [...parents, child]));
        nextPage(d.nextPageCursor, (c) => moveVaultItem(s, item, parents, c));
      }
    );
  }
  function vaultPolicy(s, parents) {
    const path = vaultPath(s.id) + '/settings';
    return screen(
      '版本保留策略',
      () => read(path),
      ({ settings }) => {
        const retention = settings.retention;
        pre(retention);
        if (s.access === 'read' || s.access === 'none') return;
        const inputs = {};
        for (const [name, label] of [
          ['maxVersions', '最多保留版本'],
          ['maxAgeDays', '版本最长保留天数'],
          ['keepAllDays', '保留所有版本的天数'],
          ['trashDays', '回收站保留天数']
        ]) {
          const wrapper = element('label', label),
            box = field(label);
          box.type = 'number';
          box.min = '0';
          box.step = '1';
          box.value = retention[name] ?? '';
          wrapper.append(box);
          panel.append(wrapper);
          inputs[name] = box;
        }
        act(panel, '应用保留策略', () => {
          const value = { ...retention };
          for (const [name, input] of Object.entries(inputs)) {
            if (!input.checkValidity()) throw Error('请输入非负整数');
            value[name] = input.value !== '' ? Number(input.value) : null;
          }
          if (value.keepAllDays === null) throw Error('请填写保留所有版本的天数');
          if (window.confirm('新策略会影响后续清理历史版本和回收站，确定应用？'))
            return mutate(path, 'PATCH', { retention: value, mutationId: operationId() }, null, () =>
              vaultFolder(s, parents)
            );
        });
      }
    );
  }
  function vaultTrash(s, cursor) {
    const base = vaultPath(s.id);
    return screen(
      '回收站',
      () => read(query(base + '/trash', { pageCursor: cursor })),
      (data) => {
        rows(data.items, ({ item, path }) => {
          panel.append(element('p', path || item.name));
          if (s.access !== 'read' && s.access !== 'none')
            act(panel, '恢复 ' + item.name, () =>
              mutate(itemPath(base, item) + '/restore', 'POST', { mutationId: operationId() }, item, () =>
                vaultTrash(s)
              )
            );
        });
        nextPage(data.nextPageCursor, (c) => vaultTrash(s, c));
      }
    );
  }
  function pipelines() {
    return screen(
      'Pipelines',
      () => read('/v0/pipelines'),
      (data) => {
        act(panel, '全部运行记录', () => runs('/v0/pipeline-runs'));
        rows(data.pipelines, (p) => act(panel, p.name || p.id, () => pipeline(p)));
      }
    );
  }
  function pipeline(p) {
    const base = '/v0/pipelines/' + enc(p.id);
    return screen(
      p.name || p.id,
      () => read(base),
      (data) => {
        const definition = data.pipeline?.head?.definition || data.head?.definition;
        if (p.description) pre(p.description);
        if (definition) pre(definition);
        act(panel, '运行记录', () => runs(base + '/runs'));
        act(panel, '版本列表', () =>
          screen(
            'Pipeline 版本',
            () => read(base + '/versions'),
            (d) => {
              rows(d.versions, (v) =>
                act(panel, '版本 ' + v.number, () =>
                  screen(
                    '版本 ' + v.number,
                    () => read(base + '/versions/' + enc(v.number)),
                    (r) => pre(r.version)
                  )
                )
              );
            }
          )
        );
      }
    );
  }
  function runs(base, cursor) {
    return screen(
      '运行记录',
      () => read(query(base, { cursor })),
      (data) => {
        rows(data.runs, (r) => act(panel, (r.pipelineName || r.id) + ' · ' + r.state, () => runDetail(r.id)));
        nextPage(data.nextCursor, (c) => runs(base, c));
      }
    );
  }
  function runDetail(id) {
    const base = '/v0/pipeline-runs/' + enc(id);
    return screen(
      '运行详情',
      () => read(base),
      ({ run }) => {
        title(run.state);
        if (run.result) pre(run.result);
        rows(run.nodes || [], (n) => {
          act(panel, n.nodeId + ' · ' + n.state, () =>
            screen(
              n.nodeId,
              async () => n,
              (node) => {
                pre(node);
                const path = base + '/nodes/' + enc(n.nodeId) + '/log';
                const log = (after) =>
                  screen(
                    '节点日志',
                    () => read(query(path, { after, limit: 500 })),
                    (d) => {
                      rows(d.entries, (line) => pre(line.text ?? line));
                      if (d.nextAfter > after) act(panel, '后续日志', () => log(d.nextAfter));
                    }
                  );
                act(panel, '节点日志', () => log(0));
              }
            )
          );
        });
        if (!run.endedAt)
          act(panel, '停止运行', () => {
            if (window.confirm('停止当前 Pipeline 运行？'))
              return mutate(base + '/abort', 'POST', undefined, null, () => runDetail(id));
          });
      }
    );
  }
  act(nav, '文稿与清单', () => catalog());
  act(nav, 'Vault', vaults);
  act(nav, 'Pipelines', pipelines);
  const admin = registerAgentAdmin({
    nav,
    panel,
    notice,
    read,
    screen,
    act,
    pre,
    title,
    onLeave: (fn) => {
      leave = fn;
    },
    isCurrent: () => {
      const ticket = generation;
      return () => !disposed && ticket === generation;
    }
  });
  const previewGenUi = (agent, base, manifest, alive) =>
    openGenUiPreview(agent, base, manifest, alive, admin.openPlugin);
  workspace.ontoggle = () => {
    if (!workspace.open) {
      generation++;
      clearView();
      panel.replaceChildren();
      notice.textContent = '';
    }
  };
  async function openResource(hit) {
    if (disposed) return;
    workspace.open = true;
    workspace.scrollIntoView({block:'start'});
    const current = ++generation;
    const id = hit.artifactId || hit.surfaceId;
    if (hit.artifactId) {
      const { artifact } = await read(artifactPath(id));
      if (!disposed && current === generation && artifact) return openArtifact(artifact);
      return;
    }
    const surfaces = (await read('/v0/surfaces')).surfaces || [];
    if (disposed || current !== generation) return;
    const surface = surfaces.find(s => s.id === id);
    if (surface?.type === 'vault') {
      if (hit.fileId) {
        const {file} = await read(vaultPath(id)+'/files/'+enc(hit.fileId));
        if (!disposed && current === generation) return vaultFile(surface,file || {id:hit.fileId,kind:'file',name:hit.name},[]);
      } else return vaultFolder(surface,hit.folderId ? [{id:hit.folderId,name:hit.name}] : []);
    } else if (surface) return openArtifact({...surface,title:surface.name,type:surface.type==='document'?'rich_document':surface.type,legacy:true});
    else {
      const {artifact} = await read(artifactPath(id));
      if (!disposed && current === generation && artifact) return openArtifact(artifact);
    }
  }
  function dispose() {
    disposed = true;
    generation++;
    clearView();
    workspace.remove();
  }
  return Object.assign(dispose, {openResource,openCatalog:()=>catalog()});
}
