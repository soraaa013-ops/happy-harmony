import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('server launcher keeps a relative Happy state directory independent of the Codex workspace',async()=>{
  const scratch=await mkdtemp(path.join(os.tmpdir(),'hh-start-'));
  try {
    const target=path.join(scratch,'project with spaces');
    await mkdir(target);
    await writeFile(path.join(scratch,'happy'),'#!/bin/sh\nprintf "%s\\n" "$1" "$PWD" "$HAPPY_HOME_DIR"\n',{mode:0o755});
    const script=fileURLToPath(new URL('../scripts/start-codex.sh',import.meta.url));
    const result=execFileSync('bash',[script,target],{
      cwd:scratch,encoding:'utf8',env:{...process.env,PATH:scratch+':'+process.env.PATH,HAPPY_HARMONY_HOME:'phone state'}
    });
    const state=path.join(scratch,'phone state');
    assert.deepEqual(result.trimEnd().split('\n'),['codex',target,state]);
    assert.equal((await stat(state)).mode & 0o777,0o700);
  } finally { await rm(scratch,{recursive:true,force:true}); }
});
