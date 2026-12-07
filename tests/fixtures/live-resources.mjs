// Run the ArkTS resource handler with desktop implementations of its platform APIs.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { transformSync } from 'esbuild';

class ResourceResponse {
  setResponseIsReady(ready) { this.ready = ready; }
  setResponseCode(status) { this.status = status; }
  setResponseHeader(headers) { this.headers = headers; }
  setResponseData(bytes) { this.bytes = bytes; }
  setResponseMimeType(mime) { this.mime = mime; }
  setResponseEncoding() {}
  setReasonMessage() {}
}

const file = new URL('../../harmony/entry/src/main/ets/pages/LiveResources.ets', import.meta.url);
const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' });
const load = new Function('module', 'require', 'WebResourceResponse', 'setInterval', 'clearInterval', code);
const kit = {
  url: { URL },
  util: {
    TextDecoder: { create: () => ({decodeToString: bytes => new TextDecoder().decode(bytes)}) },
    TextEncoder: class { encodeInto(s) { return new TextEncoder().encode(s); } },
    Base64Helper: class {
      decodeSync(value) { return Uint8Array.from(Buffer.from(value, 'base64')); }
      encodeToStringSync(value) { return Buffer.from(value).toString('base64'); }
    }
  },
  cryptoFramework: {
    createMd(name) {
      const hash = createHash(name);
      return { updateSync: ({ data }) => hash.update(data), digestSync: () => ({ data: hash.digest() }) };
    }
  }
};

export function liveResourceHarness(read) {
  let tick;
  const mod = {};
  load(mod, () => kit, ResourceResponse, (fn) => { tick = fn; return 1; }, () => { tick = undefined; });
  const resources = mod.exports.liveResources;
  const id = 'abc123'.repeat(4);
  resources.open(id, '测试', '/', read, () => {});
  return {
    resources,
    tick: () => tick?.(),
    request(path, main = false, method = 'GET') {
      return resources.response({
        getRequestUrl: () => new URL(path, resources.start()).href,
        getRequestMethod: () => method,
        isMainFrame: () => main
      });
    },
    respond(key, status, mime, body = '') {
      const bytes = Buffer.from(body);
      for (let i = 0; i < bytes.length; i += 65536)
        resources.put(id, key, bytes.subarray(i, i + 65536).toString('base64'));
      resources.finish(id, key, status, mime);
    }
  };
}

const styleFile=new URL('../../harmony/entry/src/main/ets/pages/LiveStyles.ets',import.meta.url);
const styleModule={};
new Function('module',transformSync(readFileSync(styleFile,'utf8'),{loader:'ts',format:'cjs'}).code)(styleModule);
export const {updateStyleScript}=styleModule.exports;
