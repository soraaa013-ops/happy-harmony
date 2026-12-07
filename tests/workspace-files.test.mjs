import assert from 'node:assert/strict';
import { exec, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { workspaceFiles, relativePath } from '../client/src/workspace-files.js';

const run = promisify(execFile),
  shell = promisify(exec);
test('文件 API 可区分暂存与工作区变更，处理子项目、特殊文件名及并发编辑', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'happy-files-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'child');
  await mkdir(cwd);
  const git = (...args) => run('git', args, { cwd: root });
  await git('init', '-q');
  const name = "it's a $(name).txt";
  await writeFile(join(cwd, name), 'base\n');
  await git('add', '.');
  await git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'base');
  await writeFile(join(cwd, name), 'staged\n');
  await git('add', '.');
  await writeFile(join(cwd, name), 'unstaged\n');
  await writeFile(join(cwd, '中文.txt'), '新内容\n');
  await writeFile(join(root, 'elsewhere.txt'), 'outside\n');
  const client = {
    async rpc(id, method, args) {
      assert.equal(id, 'session-1');
      switch (method) {
        case 'bash':
          return { success: true, ...(await shell(args.command, { cwd })) };
        case 'ripgrep': {
          const { stdout, stderr } = await run('rg', args.args, { cwd });
          return { success: true, exitCode: 0, stderr, stdout: 'Using system ripgrep: /usr/bin/rg\n' + stdout };
        }
        case 'listDirectory':
          return {
            success: true,
            entries: (await readdir(join(cwd, args.path), { withFileTypes: true })).map((f) => ({
              name: f.name,
              type: f.isDirectory() ? 'directory' : 'file'
            }))
          };
        case 'readFile':
          return { success: true, content: (await readFile(join(cwd, args.path))).toString('base64') };
        case 'writeFile': {
          const file = join(cwd, args.path);
          const existing = await stat(file).then(
            () => true,
            () => false
          );
          const hash = existing
            ? createHash('sha256')
                .update(await readFile(file))
                .digest('hex')
            : null;
          if (args.expectedHash !== hash) return { success: false, error: 'hash mismatch' };
          await writeFile(file, Buffer.from(args.content, 'base64'));
          return { success: true };
        }
      }
      assert.fail('Unexpected RPC ' + method);
    }
  };
  const files = workspaceFiles(client, 'session-1');
  const entries = await files.changes(),
    staged = entries.find((x) => x.path === name);
  assert.equal(entries.length, 2);
  assert.equal(staged.index + staged.worktree, 'MM');
  assert.match(await files.diff(staged, true), /\+staged\n/);
  assert.match(await files.diff(staged, false), /\+unstaged\n/);
  assert.equal(
    await files.diff(
      entries.find((x) => x.path === '中文.txt'),
      false
    ),
    '@@ -0,0 +1,1 @@\n+新内容'
  );
  assert.deepEqual(await files.search('中文', false), [{ path: '中文.txt' }]);
  assert.deepEqual(await files.search('新内容', true), [{ path: '中文.txt', line: 1, text: '新内容' }]);
  const original = await files.read(name);
  await files.write(name, '修改\n', original.hash);
  await assert.rejects(files.write(name, '旧编辑', original.hash), /hash mismatch/);
  assert.equal((await files.read(name)).text, '修改\n');
  await files.write('empty.txt', '', null);
  await assert.rejects(files.write('empty.txt', '替换', null), /hash mismatch/);
  for (const path of ['..', 'a/../b', '/root', 'a\\b', 'c:/path']) assert.throws(() => relativePath(path));
});

import { diffRows, splitRows } from '../client/src/file-diff.js';
test('Git hunk 记录替换行的旧、新行号，并区分文件头及实际加号内容', () => {
  const rows = diffRows('--- a/file\n+++ b/file\n@@ -10,2 +13,3 @@\n same\n-old\n+new\n+++rest\n');
  assert.deepEqual(
    rows.slice(3).map((r) => [r.type, r.old, r.next]),
    [
      ['context', 10, 13],
      ['remove', 11, ''],
      ['add', '', 14],
      ['add', '', 15]
    ]
  );
  const split = splitRows(rows);
  assert.equal(split[4].left.text, '-old');
  assert.equal(split[4].right.text, '+new');
  assert.equal(split[5].left, undefined);
});
