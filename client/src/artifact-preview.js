import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { b64, b64url, random } from './crypto.js';

function checkedPath(path) {
  if (
    typeof path !== 'string' ||
    path.length > 1024 ||
    /[\\\x00-\x1f\x7f]/.test(path) ||
    path.split('/').some((p) => !p || p === '.' || p === '..' || p.length > 255)
  )
    throw Error('应用版本包含无效资源路径');
  return path;
}

function checkFilesBase(filesBase) {
  if (
    !/^\/v0\/(?:artifacts\/[^/?#]+\/versions\/[1-9]\d*\/files|surfaces\/vault\/[^/?#]+\/files\/[^/?#]+\/versions\/[1-9]\d*\/artifact)$/.test(
      filesBase
    ) ||
    /%(2f|2e|5c)|\.\.|\\/i.test(filesBase)
  )
    throw Error('版本路径无效');
}

export async function readVersionFile(agent, filesBase, file, alive, limit) {
  checkFilesBase(filesBase);
  const path = checkedPath(file?.path);
  if (
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > limit ||
    !/^[a-f0-9]{64}$/.test(file.sha256)
  )
    throw Error('版本资源清单无效');
  const bytes = new Uint8Array(file.size);
  const target = filesBase + '/' + path.split('/').map(encodeURIComponent).join('/');
  for (let offset = 0; offset < bytes.length; offset += 262144) {
    if (!alive()) throw Error('预览已取消');
    const end = Math.min(bytes.length, offset + 262144);
    const data = await agent.request(target, {
      responseType: 'bytes',
      ...(bytes.length > 262144 ? { headers: { Range: 'bytes=' + offset + '-' + (end - 1) } } : {})
    });
    if (!alive()) throw Error('预览已取消');
    if (data.length !== end - offset) throw Error('资源大小与版本清单不一致');
    bytes.set(data, offset);
  }
  if (bytesToHex(sha256(bytes)) !== file.sha256) throw Error('资源校验失败：' + path);
  return bytes;
}

export async function openArtifactPreview(
  agent,
  filesBase,
  manifest,
  alive = () => true,
  bridge = globalThis.HarmonyRandom
) {
  if (!bridge?.previewBegin) throw Error('请在鸿蒙应用中打开交互预览；在浏览器中可以下载此版本');
  checkFilesBase(filesBase);
  const entry = checkedPath(manifest.entry?.path || manifest.entry);
  const files = manifest.files;
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > 256 ||
    !files.some((f) => f.path === entry && f.mimeType === 'text/html')
  )
    throw Error('此版本没有 HTML 入口');
  let total = 0;
  const names = new Set();
  for (const f of files) {
    checkedPath(f.path);
    if (
      names.has(f.path) ||
      !Number.isSafeInteger(f.size) ||
      f.size < 1 ||
      !/^[0-9a-f]{64}$/.test(f.sha256) ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(f.mimeType)
    )
      throw Error('版本资源清单无效');
    names.add(f.path);
    total += f.size;
  }
  if (total > 256 * 1024 * 1024) throw Error('应用超过 256 MB');
  const id = b64url(random(12));
  const abort = () => {
    if (!alive()) throw Error('预览已取消');
  };
  abort();
  bridge.previewBegin(id, String(manifest.title || '应用预览').slice(0, 120), entry);
  try {
    for (const f of files) {
      const hash = sha256.create(),
        chunk = 256 * 1024;
      const url = filesBase + '/' + f.path.split('/').map(encodeURIComponent).join('/');
      for (let offset = 0; offset < f.size; offset += chunk) {
        abort();
        const end = Math.min(f.size, offset + chunk);
        const bytes = await agent.request(url, {
          responseType: 'bytes',
          ...(f.size > chunk ? { headers: { Range: 'bytes=' + offset + '-' + (end - 1) } } : {})
        });
        abort();
        if (bytes.length !== end - offset) throw Error('资源大小与版本清单不一致');
        hash.update(bytes);
        bridge.previewPut(id, f.path, f.mimeType, offset, b64(bytes));
      }
      if (bytesToHex(hash.digest()) !== f.sha256) throw Error('资源校验失败：' + f.path);
    }
    abort();
    bridge.previewOpen(id);
  } catch (e) {
    bridge.previewCancel(id);
    throw e;
  }
}
