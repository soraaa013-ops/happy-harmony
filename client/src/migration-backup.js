import nacl from 'tweetnacl';
import { scryptAsync } from '@noble/hashes/scrypt';
import { b64url, unb64, random } from './crypto.js';
import { serverOrigin } from './happy-client.js';

const format='happy-harmony/classic-account';
const encoder=new TextEncoder();
export const maxBackupBytes=8192;

function bytes(text,size) {
  if(typeof text!=='string' || !/^[A-Za-z0-9_-]+$/.test(text)) throw Error('备份内容无效');
  const result=unb64(text);
  if((size && result.length!==size) || b64url(result)!==text) throw Error('备份内容无效');
  return result;
}
async function derive(pass,salt) {
  const password=encoder.encode(pass);
  try {
    if([...pass].length<12 || password.length>1024) throw Error('备份口令应为至少 12 个字符，且不超过 1024 字节');
    return await scryptAsync(password,salt,{N:32768,r:8,p:2,dkLen:32});
  } finally { password.fill(0); }
}
export async function exportBackup(server,secret,password) {
  if(!(secret instanceof Uint8Array) || secret.length!==32) throw Error('账户恢复密钥无效');
  const origin=serverOrigin(server);
  const salt=random(16),nonce=random(24),key=await derive(password,salt);
  const plain=encoder.encode(JSON.stringify({server:origin,secret:b64url(secret)}));
  try {
    const sealed=nacl.secretbox(plain,nonce,key);
    return JSON.stringify({format,version:1,salt:b64url(salt),nonce:b64url(nonce),sealed:b64url(sealed)});
  } finally { key.fill(0);plain.fill(0); }
}
export async function importBackup(input,password) {
  if(typeof input!=='string' || input.length>maxBackupBytes) throw Error('备份文件过大或格式错误');
  let record;
  try { record=JSON.parse(input); } catch { throw Error('备份文件格式错误'); }
  if(record?.format!==format || record.version!==1) throw Error('不支持的账户备份格式');
  const nonce=bytes(record.nonce,24),cipher=bytes(record.sealed),key=await derive(password,bytes(record.salt,16));
  let plain;
  try {
    plain=nacl.secretbox.open(cipher,nonce,key);
    if(!plain) throw Error('口令错误或备份已损坏');
    const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));
    return {server:serverOrigin(value.server),secret:bytes(value.secret,32)};
  } finally { key.fill(0);plain?.fill(0); }
}
