import { constants, open, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const logFile = /^[^/]{1,80}-pid-\d+\.log$/;
const pending =
  /^\[\d\d:\d\d:\d\d\.\d{3}\] \[Codex\] Permission request sent for tool: [^\r\n]{1,2000} \([^\r\n]+\)\s*$/;
const block = 64 * 1024;
export function watchApprovalLogs(dir, deliver) {
  const cursors = new Map();
  let initialized = false;
  return async function poll() {
    let names;
    try {
      names = await readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      names = [];
    }
    const seen = new Set();
    for (const item of names) {
      if (!item.isFile() || !logFile.test(item.name)) continue;
      let file;
      try {
        file = await open(path.join(dir, item.name), constants.O_RDONLY | constants.O_NOFOLLOW);
        const st = await file.stat();
        if (!st.isFile() || (process.getuid && st.uid !== process.getuid())) continue;
        const key = st.dev + ':' + st.ino;
        seen.add(key);
        let cursor = cursors.get(key);
        if (!cursor || st.size < cursor.offset) {
          cursor = { offset: initialized ? 0 : st.size, rest: '', long: false };
          cursors.set(key, cursor);
        }
        // Large non-approval records are discarded without retaining message contents.
        const buf = Buffer.alloc(Math.min(block, Math.max(0, st.size - cursor.offset)));
        let remaining = 4 * 1024 * 1024;
        while (cursor.offset < st.size && remaining > 0 && buf.length) {
          const { bytesRead } = await file.read(
            buf,
            0,
            Math.min(buf.length, st.size - cursor.offset),
            cursor.offset
          );
          if (!bytesRead) break;
          for (let i = 0; i < bytesRead; ) {
            const end = buf.indexOf(10, i),
              newline = end >= 0 && end < bytesRead,
              stop = newline ? end : bytesRead;
            if (!cursor.long) {
              if (cursor.rest.length + stop - i > 4096) {
                cursor.rest = '';
                cursor.long = true;
              } else cursor.rest += buf.toString('latin1', i, stop);
            }
            if (newline) {
              if (!cursor.long && pending.test(cursor.rest)) {
                const id =
                  createHash('sha256')
                    .update(key + ':' + (cursor.offset + stop))
                    .digest()
                    .readUInt32BE() & 0x7fffffff;
                deliver(id);
              }
              cursor.rest = '';
              cursor.long = false;
            }
            i = stop + 1;
          }
          cursor.offset += bytesRead;
          remaining -= bytesRead;
        }
      } catch (e) {
        if (!['ENOENT', 'ELOOP'].includes(e.code)) throw e;
      } finally {
        if (file) await file.close();
      }
    }
    for (const key of cursors.keys()) if (!seen.has(key)) cursors.delete(key);
    initialized = true;
  };
}
