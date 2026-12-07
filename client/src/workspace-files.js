import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { b64, unb64 } from './crypto.js';

export function relativePath(path, allowRoot = false) {
  if (allowRoot && path === '.') return path;
  if (
    typeof path !== 'string' ||
    !path ||
    /[\\\0]/.test(path) ||
    /^[a-z]:/i.test(path) ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw Error('文件路径必须在当前项目内');
  return path;
}

function gitCommand(args) {
  // The CLI only exposes shell RPC for Git. Transport argv as base64 and run
  // Git directly on the server so paths never enter its shell grammar.
  const argv = b64(new TextEncoder().encode(JSON.stringify(['--no-pager', '--literal-pathspecs', ...args])));
  return (
    "node -e \"const r=require('node:child_process').spawnSync('git',JSON.parse(Buffer.from(process.argv[1],'base64')),{stdio:'inherit'});process.exit(r.status===null?1:r.status)\" " +
    argv
  );
}

export function parseStatus(raw, prefix = '') {
  const tokens = raw.split('\0');
  const entries = [];
  for (let n = 0; n < tokens.length; n++) {
    if (!tokens[n]) continue;
    const index = tokens[n][0],
      worktree = tokens[n][1];
    const name = tokens[n].slice(3);
    const renamed = /[RC]/.test(index + worktree);
    const from = renamed ? tokens[++n] : null;
    if (!name.startsWith(prefix)) continue;
    const path = relativePath(name.slice(prefix.length));
    entries.push({
      index,
      worktree,
      path,
      from: from?.startsWith(prefix) ? relativePath(from.slice(prefix.length)) : null
    });
  }
  return entries;
}

export function workspaceFiles(client, id) {
  async function call(method, data) {
    const result = await client.rpc(id, method, data);
    if (!result?.success) throw Error(result?.stderr?.trim() || result?.error || '服务器无法完成此操作');
    return result;
  }
  async function git(args) {
    return (await call('bash', { cwd: '.', command: gitCommand(args) })).stdout;
  }
  async function list(path = '.') {
    return (await call('listDirectory', { path: relativePath(path, true) })).entries.filter(
      (entry) => !['.', '..', '.git'].includes(entry.name) && !/[\/\\\0]/.test(entry.name)
    );
  }
  async function read(path) {
    relativePath(path);
    // readFile follows symbolic links. Only open ordinary entries from the
    // directory listing, including when entering through Git or search.
    const parts = path.split('/');
    let dir = '.';
    for (const [i, part] of parts.entries()) {
      const match = (await list(dir)).find((entry) => entry.name === part);
      if (match?.type !== (i === parts.length - 1 ? 'file' : 'directory'))
        throw Error('文件已移动，或者不是常规文件');
      dir = dir === '.' ? part : dir + '/' + part;
    }
    const bytes = unb64((await call('readFile', { path })).content);
    let text = null;
    if (!bytes.includes(0)) {
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {}
    }
    return { text, bytes, size: bytes.length, hash: bytesToHex(sha256(bytes)) };
  }
  async function write(path, text, expectedHash) {
    return call('writeFile', {
      path: relativePath(path),
      content: b64(new TextEncoder().encode(text)),
      expectedHash
    });
  }
  async function changes() {
    const prefix = (await git(['rev-parse', '--show-prefix'])).replace(/\r?\n$/, '');
    return parseStatus(await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']), prefix);
  }
  async function diff(entry, staged) {
    if (entry.index === '?' && entry.worktree === '?') {
      const { text } = await read(entry.path);
      if (text === null) return '新增二进制文件';
      if (!text) return '新增空文件';
      const lines = text.replace(/\n$/, '').split('\n');
      return '@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map((line) => '+' + line).join('\n');
    }
    const paths = [...new Set([entry.from, entry.path].filter(Boolean).map((path) => relativePath(path)))];
    return (
      (await git([
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        '--no-color',
        '--relative',
        ...(staged ? ['--cached'] : []),
        '--',
        ...paths
      ])) || '没有可显示的文本差异'
    );
  }
  async function search(query, content) {
    if (!query.trim()) return [];
    const args = content
      ? ['--json', '--fixed-strings', '--max-count', '5', '--', query, '.']
      : ['--files', '--null', '.'];
    const result = await call('ripgrep', { cwd: '.', args });
    if (result.exitCode === 1 && !/Search functionality unavailable/i.test(result.stderr || '')) return [];
    if (result.exitCode) throw Error(result.stderr || '搜索失败');
    const pathOf = (name) => relativePath(name.replace(/^\.\//, ''));
    // CLI 1.1.9's fallback launcher announces the binary on stdout before rg's output.
    const stdout = result.stdout.replace(/^Using (?:system ripgrep: [^\r\n]+|packaged ripgrep binary)\r?\n/, '');
    if (!content)
      return stdout
        .split('\0')
        .filter((p) => p && p.toLowerCase().includes(query.toLowerCase()))
        .map((p) => ({ path: pathOf(p) }));
    return stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((m) => m.type === 'match' && m.data.path?.text)
      .map(({ data }) => ({
        path: pathOf(data.path.text),
        line: data.line_number,
        text: data.lines.text?.trimEnd() || ''
      }));
  }
  return { list, read, write, changes, diff, search };
}
