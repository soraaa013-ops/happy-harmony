import * as Y from 'yjs';
import { encodeAny } from 'lib0/buffer';
import { sha256 } from '@noble/hashes/sha256';
import { b64 } from './crypto.js';

function bodyText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    return value.map(bodyText).join(value.some((v) => v?.content && v?.type !== 'link') ? '\n' : '');
  if (typeof value?.text === 'string') return value.text;
  return [value?.content, value?.children].filter(Boolean).map(bodyText).filter(Boolean).join('\n');
}

// y-prosemirror uses a six-byte folded digest for marks that can overlap.
function commentMark(threadId) {
  const attrs = { orphan: false, threadId };
  const digest = sha256(encodeAny({ type: 'comment', attrs }));
  const folded = new Uint8Array(6);
  digest.forEach((byte, i) => (folded[i % 6] ^= byte));
  return { ['comment--' + b64(folded)]: attrs };
}

export function documentComments(doc, userId, newId) {
  const threads = doc.getMap('threads');
  const list = () =>
    [...threads.entries()].flatMap(([id, thread]) => {
      if (!(thread instanceof Y.Map) || thread.get('deletedAt')) return [];
      const comments = thread.get('comments');
      if (!(comments instanceof Y.Array)) return [];
      return [
        {
          id,
          resolved: thread.get('resolved') === true,
          comments: comments
            .toArray()
            .flatMap((c) =>
              c instanceof Y.Map && !c.get('deletedAt')
                ? [{ author: c.get('userId'), text: bodyText(c.get('body')) }]
                : []
            )
        }
      ];
    });
  function requireUser() {
    if (!userId) throw Error('发送评论需要当前团队用户的身份');
  }
  function comment(text, now) {
    requireUser();
    if (!text.trim()) throw Error('请输入评论');
    const body = [
      {
        id: newId(),
        type: 'paragraph',
        props: {},
        content: [{ type: 'text', text, styles: {} }],
        children: []
      }
    ];
    return new Y.Map(
      Object.entries({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        body,
        reactionsByUser: new Y.Map()
      })
    );
  }
  function create(run, start, end, text) {
    if (run?.type === 'codeBlock') throw Error('代码块不支持选区评论');
    if (!run?.node || start < 0 || end > run.node.length || start >= end) throw Error('请先选中要评论的文字');
    const now = Date.now(),
      id = newId(),
      message = comment(text, now);
    doc.transact(() => {
      const comments = new Y.Array();
      const thread = new Y.Map(
        Object.entries({ id, createdAt: now, updatedAt: now, resolved: false, comments })
      );
      threads.set(id, thread);
      comments.push([message]);
      run.node.format(start, end - start, commentMark(id));
    });
  }
  function reply(id, text) {
    const thread = threads.get(id),
      now = Date.now(),
      message = comment(text, now);
    doc.transact(() => {
      thread.get('comments').push([message]);
      thread.set('updatedAt', now);
    });
  }
  function resolve(id, resolved) {
    requireUser();
    const thread = threads.get(id),
      now = Date.now();
    doc.transact(() => {
      thread.set('resolved', resolved);
      thread.set('resolvedBy', resolved ? userId : undefined);
      thread.set('resolvedUpdatedAt', now);
      thread.set('updatedAt', now);
    });
  }
  return { list, create, reply, resolve, writable: Boolean(userId) };
}
