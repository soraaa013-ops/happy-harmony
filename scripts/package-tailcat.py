"""Package the pinned Go runtime and compressed client for lazy ArkWeb loading."""
import base64
import gzip
import sys
from pathlib import Path

wasm, glue, output = map(Path, sys.argv[1:])
payload = base64.b64encode(gzip.compress(wasm.read_bytes(), mtime=0)).decode()
output.write_text(glue.read_text() + """
globalThis.startHappyTailcat = async function () {
  const runtime = new Go();
  const encoded = atob('""" + payload + """');
  const bytes = Uint8Array.from(encoded, c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const module = await WebAssembly.instantiate(await new Response(stream).arrayBuffer(), runtime.importObject);
  runtime.run(module.instance);
};
""")
