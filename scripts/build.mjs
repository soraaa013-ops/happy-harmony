import { build } from 'esbuild';
import { mkdir, copyFile } from 'node:fs/promises';
const output = new URL('../harmony/entry/src/main/resources/rawfile/', import.meta.url);
await mkdir(output, { recursive: true });
await build({ entryPoints: [new URL('../client/src/app.js', import.meta.url).pathname], outfile: new URL('app.js', output).pathname, bundle: true, platform: 'browser', target: 'es2020', format: 'iife', minify: false, legalComments: 'eof' });
for (const file of ['index.html', 'app.css']) await copyFile(new URL('../client/' + file, import.meta.url), new URL(file, output));
console.log('Built offline ArkWeb assets. This is not a compiled or signed HAP.');
