import { b64url } from './crypto.js';

// Store each draft separately so editing one conversation does not rewrite other drafts.
export function draftsFor(client, storage) {
  const prefix = 'hh.draft.v1.' + client.server + '.' + b64url(client.crypto.content.publicKey) + '.';
  return {
    get(id) {
      const item = storage.getItem(prefix + id);
      return item ? client.crypto.decrypt(item, null) : null;
    },
    put(id, text, pending) {
      if (!text && !pending) { storage.removeItem(prefix + id); return; }
      storage.setItem(prefix + id, client.crypto.encrypt({ text, pending }, null));
    },
    clear() {
      const keys = Array.from({length:storage.length}, (_,i) => storage.key(i));
      for (const key of keys) if (key?.startsWith(prefix)) storage.removeItem(key);
    }
  };
}
