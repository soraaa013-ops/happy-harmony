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

test('multi-engine launcher selects the requested backend and rejects an unadvertised agy command',async()=>{
  const scratch=await mkdtemp(path.join(os.tmpdir(),'hh-engine-'));
  try {
    const launcher=fileURLToPath(new URL('../scripts/start-engine.sh',import.meta.url));
    const cli=path.join(scratch,'happy');
    await writeFile(cli,'#!/bin/bash\nif [[ "$1" == --help ]]; then echo "$FAKE_HELP"; else printf "%s\\n" "$@"; fi\n',{mode:0o755});
    const env={...process.env,HAPPY_HARMONY_CLI:cli,HAPPY_HARMONY_HOME:path.join(scratch,'state'),FAKE_HELP:'  happy agy   Start Antigravity'};
    for (const engine of ['codex','claude','agy','gemini','openclaw']) {
      const args=execFileSync(launcher,[engine,scratch],{env,encoding:'utf8'}).trimEnd().split('\n');
      assert.deepEqual(args,engine==='claude'?['claude','--happy-starting-mode','remote']:[engine]);
    }
    for(const [engine,help] of [['agy','happy gemini'],['unknown','happy agy']]){
      assert.throws(()=>execFileSync(launcher,[engine,scratch],{env:{...env,FAKE_HELP:help},stdio:'pipe'}),{status:2});
    }
  } finally {await rm(scratch,{recursive:true,force:true});}
});
