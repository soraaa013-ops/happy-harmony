import { AccountCrypto, unb64 } from './crypto.js';
import { draftsFor } from './drafts.js';

export function agentChatStore(credentials, id, storage) {
  const crypto=new AccountCrypto(unb64(credentials.historyKey || credentials.deviceToken));
  const drafts=draftsFor({server:'agent',crypto},storage);
  function read(){return drafts.get(id)?.pending || {};}
  function update(field,value,expected,time) {
    const state=read();
    const current=state[field]?.mutationId || state[field]?.id;
    if (expected && current!==expected) return;
    if (value) {state[field]=value;if(field==='message')state.sentAt=time || Date.now();}
    else {delete state[field]; if(field==='message')delete state.sentAt;}
    drafts.put(id,'',Object.keys(state).length ? state : null);
  }
  return {read,update};
}
