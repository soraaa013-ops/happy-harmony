import { t } from './locale.js';
import { createTwoFilesPatch } from 'diff';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { b64, unb64 } from './crypto.js';
import { operationId } from './agent-documents.js';
import { relativePath } from './workspace-files.js';
import { diffTable } from './file-diff.js';
import { mediaButton } from './agent-media.js';

const enc = encodeURIComponent;
const imageTypes = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif'
};
const imageType = (path) => imageTypes[path?.split('.').pop().toLowerCase()];
const labels = {
  added: '新增',
  modified: '修改',
  deleted: '删除',
  renamed: '重命名',
  copied: '复制',
  untracked: '未跟踪',
  conflicted: '冲突',
  type_changed: '类型改变',
  submodule: '子模块'
};
function text(bytes) {
  if (bytes.includes(0)) throw Error('二进制文件');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
export function chatFiles(client, workspaceId) {
  const base = '/v0/workspaces/' + enc(workspaceId);
  async function readFile(path, revision) {
    relativePath(path);
    const route = revision ? '/file-revision?revision=' + enc(revision) + '&' : '/file?';
    const { content } = await client.request(base + route + 'path=' + enc(path));
    return unb64(content);
  }
  async function upload(file, path) {
    relativePath(path);
    if (file.size > 50 * 1024 * 1024) throw Error('工作区文件最大为 50 MiB');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const hash = bytesToHex(sha256(bytes));
    let answer;
    try {
      answer = await client.request(base + '/file', {
        method: 'PUT',
        body: { path, content: b64(bytes), expectedHash: null }
      });
    } catch (err) {
      if (err.status !== 409) throw err;
      const existing = await client.request(base + '/file?path=' + enc(path));
      if (existing.hash !== hash) throw Error('服务器已有其他内容的同名文件');
      return;
    }
    if (answer.hash !== hash) throw Error('工作区文件校验失败');
  }
  async function tree(path, cursor) {
    const params = new URLSearchParams({ limit: '500' });
    if (path) params.set('path', relativePath(path));
    if (cursor) params.set('cursor', cursor);
    const result = await client.request(base + '/file-tree?' + params);
    return {
      ...result,
      entries: result.entries.filter(
        (e) => e.name !== '.git' && ['file', 'directory', 'symlink'].includes(e.type)
      )
    };
  }
  async function diff(baseRevision, file) {
    if (!baseRevision) throw Error('服务器未提供比较基准');
    const oldPath = ['added', 'untracked'].includes(file.status) ? null : file.previousPath || file.path;
    const newPath = file.status === 'deleted' ? null : file.path;
    if (file.binary && ![oldPath, newPath].filter(Boolean).every(imageType)) return { binary: true };
    const [before, after] = await Promise.all([
      oldPath ? readFile(oldPath, baseRevision) : null,
      newPath ? readFile(newPath) : null
    ]);
    if (file.binary) return { image: true, oldPath, newPath, before, after };
    if ([before, after].some((b) => b?.length > 512 * 1024))
      throw Error('文件超过 512 KiB，请分别查看两个版本');
    const left = before ? text(before) : '',
      right = after ? text(after) : '';
    const patch = createTwoFilesPatch(oldPath || '/dev/null', newPath || '/dev/null', left, right, '', '', {
      context: 4,
      timeout: 600
    });
    return { patch, left, right };
  }
  return { tree, readFile, upload, diff, git: async () => (await client.request(base + '/git')).git };
}

function node(tag, label) {
  const n = document.createElement(tag);
  if (label != null) n.textContent = label;
  return n;
}
export function mountChatWorkspace(host, client, workspaceId, draft, alive) {
  if (!workspaceId) return;
  const api = chatFiles(client, workspaceId);
  const menu = node('details'),
    bar = node('div'),
    view = node('div'),
    status = node('p');
  status.setAttribute('role', 'status');
  menu.append(node('summary', '会话工作区文件'), bar, status, view);
  host.append(menu);
  let generation = 0;
  function action(parent, label, fn) {
    const button = node('button', label);
    button.type = 'button';
    button.onclick = async () => {
      button.disabled = true;
      status.textContent = '';
      const active = ++generation;
      try {
        await fn(() => alive() && generation === active);
      } catch (err) {
        if (alive() && generation === active) status.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    };
    parent.append(button);
  }
  function insert(path) {
    draft.value += (draft.value && !/\s$/.test(draft.value) ? ' ' : '') + './' + path;
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    draft.focus();
  }
  function toolbar(folder) {
    action(view, '返回目录', (check) => list(folder, null, check));
  }
  async function list(folder, cursor, check) {
    const result = await api.tree(folder, cursor);
    if (!check()) return;
    if (!cursor) {
      view.replaceChildren(node('h4', folder || '工作区根目录'));
      if (folder)
        action(view, '上一级', (next) => list(folder.split('/').slice(0, -1).join('/'), null, next));
    }
    view.querySelector('[data-next-page]')?.remove();
    const entries = [...result.entries].sort(
      (a, b) =>
        Number(b.type === 'directory') - Number(a.type === 'directory') || a.name.localeCompare(b.name)
    );
    for (const e of entries) {
      if (e.type === 'directory') action(view, e.name + '/', (next) => list(e.path, null, next));
      else
        action(view, e.name, async (next) => {
          const bytes = await api.readFile(e.path);
          if (!next()) return;
          view.replaceChildren(node('h4', e.path));
          toolbar(folder);
          action(view, '引用到消息', () => insert(e.path));
          const mime = imageType(e.path);
          if (mime) view.append(mediaButton('预览图片', mime, async () => bytes));
          else if (bytes.length <= 512 * 1024) {
            try {
              view.append(node('pre', text(bytes)));
            } catch {
              view.append(node('p', t('二进制文件')));
            }
          }
          const download = mediaButton(e.name, 'application/octet-stream', async () => bytes);
          download.textContent = '下载 ' + e.name;
          view.append(download);
        });
    }
    if (!entries.length && !cursor) view.append(node('p', '空目录'));
    if (result.nextCursor) {
      const more = node('span');
      more.dataset.nextPage = '1';
      view.append(more);
      action(more, '下一页', (next) => list(folder, result.nextCursor, next));
    }
  }
  async function showGit(check) {
    let git;
    try {
      git = await api.git();
    } catch (e) {
      if (e.status === 404) throw Error('此工作区没有 Git 仓库');
      throw e;
    }
    if (!check()) return;
    view.replaceChildren(node('h4', git.facts?.branch || 'Git 变更'));
    if (git.comparison === 'unavailable') {
      view.append(node('p', '服务器无法比较此仓库'));
      return;
    }
    view.append(
      node(
        'p',
        (git.changedFiles ?? git.files.length) + ' 个变更，+' + git.insertions + ' / −' + git.deletions
      )
    );
    for (const f of git.files)
      action(view, (labels[f.status] || f.status) + ' · ' + f.path, async (next) => {
        const result = await api.diff(git.base, f);
        if (!next()) return;
        view.replaceChildren(node('h4', f.path));
        action(view, '返回变更列表', showGit);
        if (result.binary) view.append(node('p', '二进制文件有变更'));
        else if (result.image) {
          if (result.before)
            view.append(mediaButton('原图', imageType(result.oldPath), async () => result.before));
          if (result.after)
            view.append(mediaButton('现图', imageType(result.newPath), async () => result.after));
        } else if (result.patch != null) {
          let split = false;
          const pane = node('div');
          const draw = () => pane.replaceChildren(diffTable(result.patch, split));
          action(view, '切换并排 / 统一', () => {
            split = !split;
            draw();
          });
          draw();
          view.append(pane);
        } else {
          view.append(
            node('p', '差异较大，显示两个完整版本'),
            node('h5', '基准版本'),
            node('pre', result.left),
            node('h5', '工作区版本'),
            node('pre', result.right)
          );
        }
      });
    if (git.filesTruncated) view.append(node('p', '服务器只返回部分变更'));
  }
  action(bar, '浏览工作区文件', (check) => list('', null, check));
  action(bar, '工作区 Git 变更', showGit);
  const upload = node('input');
  upload.type = 'file';
  upload.multiple = true;
  upload.setAttribute('aria-label', '上传到会话工作区');
  bar.append(upload);
  let transfer;
  upload.onchange = () => {
    transfer = null;
  };
  action(bar, '上传并引用到消息', async (check) => {
    if (!upload.files.length) throw Error('请选择工作区文件');
    if (!transfer) {
      const id = operationId();
      transfer = [...upload.files].map((file, i) => ({
        file,
        path:
          '.happy-uploads/' + id + '/' + (i + 1) + '-' + (file.name.replace(/[\\/\x00-\x1f]/g, '_') || 'file')
      }));
    }
    const selected = transfer;
    for (const entry of selected) {
      if (!entry.done) await api.upload(entry.file, entry.path);
      entry.done = true;
      if (!check() || transfer !== selected) return;
    }
    for (const entry of selected) insert(entry.path);
    upload.value = '';
    transfer = null;
    status.textContent = '文件已上传到服务器工作区';
  });
}
