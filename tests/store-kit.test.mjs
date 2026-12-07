import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {inflateSync} from 'node:zlib';
import {mkdtemp,mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const run=promisify(execFile);
const repo=new URL('../',import.meta.url);
// Solid grayscale phone/tablet JPEGs and 216 × 216 PNG, compressed for a portable fixture.
const jpeg=inflateSync(Buffer.from('eNrtzE8KgkAYBfBvoJwxjaxskYwpFVgQUjaQQdEiEOpU3qwWHaI/m27yZe3qAK3e7+0ej8dXfpJ3LA4FCUEkqhA/aE/KsqRVV1JK21YN12+6juP2O92WHwbRIAy0jsdpEg9nI60nq+lsvjDGRMl6m2ebdGkyPpOjZFnLhWgTX6j3+f8iq9r3flviO6n3dkenkgAAAAAAAAAAAAAAAAAAAOAf+PYCMxcZ8w==','base64'));
const tabletJpeg=inflateSync(Buffer.from('eNrtzM0OwVAYhOHvLPQcWlHUQtMiSEoiQjVBQiwkTbgqd8bCRfjZuJPjZ8fS+n1mN5mMvdiH+Pt8l4tSIuoVsXfZinEc7RSM1rpYNCUvKHuu6zVr9UoQh+1WHEZRpz9OOt1RL4oG8+FoMs2yrJ0s14t0NZ5lqT2JawqiD0pVxZ6l8fn/ol914P+2Ym9i3tuNHA8CAAAAAAAAAAAAAAAAAPiHvT4BXAoZvA==','base64'));
const png=inflateSync(Buffer.from('eNrrDPBz5+WS4mJgYOD19HAJAtI3QJgDSDCs8S4yBFIXPF0cQypuvT3PyMvAwMG8IPv/uVuPm9nOLL3s5jP0wJpLzMsZmNbfaXkiBPKjp6ufyzqnhCYAludQNg==','base64'));

test('AppGallery store kit validates phone assets, omits local files, and reproduces the validated archive',async()=>{
  const root=await mkdtemp(join(tmpdir(),'hh-store-'));
  const make=(...args)=>run('python3',['scripts/package-store.py',...args],{cwd:root});
  const zip='artifacts/happy-harmony-store-kit.zip';
  const screen='artifacts/store/1080x1920/';
  const tablet='artifacts/store/1920x1280/';
  try {
    for(const dir of ['scripts','docs',screen,tablet,'harmony/AppScope'])await mkdir(join(root,dir),{recursive:true});
    for(const file of ['scripts/package-store.py','scripts/release_artifacts.py','docs/store-listing.md'])
      await copyFile(new URL(file,repo),join(root,file));
    await writeFile(join(root,'harmony/AppScope/app.json5'),JSON.stringify({app:{bundleName:'org.test.store',versionName:'9.8.7',versionCode:123}}));
    await writeFile(join(root,'artifacts/store/icon.png'),png);
    for(const name of ['01-welcome','02-connect','03-sessions','04-chat']) {
      await writeFile(join(root,screen+name+'.jpg'),jpeg);
      await writeFile(join(root,tablet+name+'.jpg'),tabletJpeg);
    }
    await writeFile(join(root,'artifacts/store/private.env'),'private');
    await writeFile(join(root,'artifacts/store/privacy.html'),'old operator page');
    await make();await make('--verify',zip);
    const saved=await readFile(join(root,zip));await make();assert.deepEqual(await readFile(join(root,zip)),saved);
    // Inspect independently of the packer's allowlist and verify a recent version is taken from the project.
    await run('python3',['-c',`import json, hashlib
from zipfile import ZipFile
with ZipFile('${zip}') as z:
    assert len(z.namelist())==16 and z.testzip() is None
    assert all(not n.endswith(('private.env', 'privacy.html')) for n in z.namelist())
    assert json.loads(z.read('build-info.json'))['versionCode']==123
    assert len(z.read('listing/short-description.txt').decode().strip())<=17
    for entry in z.read('SHA256SUMS.txt').decode().splitlines():
        digest, name=entry.split('  ',1)
        assert hashlib.sha256(z.read(name)).hexdigest()==digest
`],{cwd:root});
    const listing=join(root,'docs/store-listing.md');
    const original=await readFile(listing,'utf8');
    await writeFile(listing,original.replace(/(### 一句话简介\n\n)[^\n]+/,(_,header)=>header+'测'.repeat(18)));
    await assert.rejects(make(),/exceeds 17/);assert.deepEqual(await readFile(join(root,zip)),saved);
    await writeFile(listing,original);
    await writeFile(join(root,screen+'04-chat.jpg'),tabletJpeg);
    await assert.rejects(make(),/Invalid store screenshot/);
    await writeFile(join(root,screen+'04-chat.jpg'),png);
    await assert.rejects(make(),/Incomplete JPEG/);
    await writeFile(join(root,screen+'04-chat.jpg'),jpeg);
    await run('python3',['-c',`from zipfile import ZipFile
with ZipFile('${zip}','a') as z:z.writestr('unreviewed-extra','oops')`],{cwd:root});
    await assert.rejects(make('--verify',zip),/extra/);
  } finally {await rm(root,{recursive:true,force:true});}
});
