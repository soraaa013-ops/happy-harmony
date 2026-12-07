import {test} from 'node:test';
import assert from 'node:assert/strict';
import { exportBackup, importBackup } from '../client/src/migration-backup.js';
import { random, b64url } from '../client/src/crypto.js';

test('portable classic backup authenticates both the original server and secret',async()=>{
  const server='https://example.org',secret=random(32),pass='correct horse battery!';
  const sealed=await exportBackup(server,secret,pass);
  assert.ok(!sealed.includes(server) && !sealed.includes(b64url(secret)));
  const restored=await importBackup(sealed,pass);
  assert.deepEqual(restored,{server,secret});
  await assert.rejects(importBackup(sealed,'incorrect passphrase'),/口令错误/);
  const changed=JSON.parse(sealed);
  changed.sealed=(changed.sealed[0]==='A'?'B':'A')+changed.sealed.slice(1);
  await assert.rejects(importBackup(JSON.stringify(changed),pass),/口令错误/);
  await assert.rejects(exportBackup(server,secret,'short'),/至少 12/);
  await assert.rejects(exportBackup('https://example.org/private',secret,pass),/根地址/);
  await assert.rejects(importBackup('X'.repeat(8193),pass),/文件过大/);
});
