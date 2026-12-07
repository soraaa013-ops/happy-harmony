import nacl from 'tweetnacl';
import { b64, b64url, random, unb64 } from './crypto.js';

export function agentStore(bridge, cloud = false) {
  const guest = cloud === 'guest';
  const prefix = guest ? 'hh.guest.session.' : cloud ? 'hh.cloud.account.' : 'hh.agent.endpoint.';
  const loadKey = guest ? 'loadGuest' : cloud ? 'loadCloud' : 'loadAgent', saveKey = guest ? 'saveGuest' : cloud ? 'saveCloud' : 'saveAgent', clearKey = guest ? 'clearGuest' : cloud ? 'clearCloud' : 'clearAgent';
  function pointer() { return JSON.parse(bridge?.[loadKey]?.() || 'null'); }
  function cleanup(keep) {
    const keys = Array.from({length:localStorage.length}, (_,i) => localStorage.key(i));
    for (const k of keys) if (k?.startsWith(prefix) && k !== keep) localStorage.removeItem(k);
  }
  return {
    load() {
      const record = pointer();
      if (!record?.slot) return record;
      const bytes = unb64(localStorage.getItem(prefix + record.slot) || '');
      const plain = nacl.secretbox.open(bytes, unb64(record.nonce), unb64(record.key));
      if (!plain) throw Error('无法解密保存的 Agent 连接');
      try { return JSON.parse(new TextDecoder().decode(plain)); } finally { plain.fill(0); }
    },
    save(credentials) {
      if (!bridge?.[saveKey]) return false;
      // Short credentials fit directly in Asset Store. Larger Tailcat addresses use a sealed record.
      const encoded = new TextEncoder().encode(JSON.stringify(credentials));
      try {
        if (encoded.length <= 1024) {
          if (!bridge[saveKey](new TextDecoder().decode(encoded))) return false;
          cleanup(); return true;
        }
        const slot = b64url(random(18)), key = random(32), nonce = random(24);
        const storageKey = prefix + slot;
        try {
          localStorage.setItem(storageKey,b64(nacl.secretbox(encoded,nonce,key)));
          if (!bridge[saveKey](JSON.stringify({slot,key:b64(key),nonce:b64(nonce)}))) {
            localStorage.removeItem(storageKey); return false;
          }
          cleanup(storageKey); return true;
        } finally { key.fill(0); }
      } finally { encoded.fill(0); }
    },
    clear() {
      if (bridge?.[clearKey] && !bridge[clearKey]()) return false;
      cleanup(); return true;
    }
  };
}
