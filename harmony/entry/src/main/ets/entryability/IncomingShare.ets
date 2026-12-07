import { Want } from '@kit.AbilityKit';
import { systemShare } from '@kit.ShareKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';

class IncomingContent {
  text: string = '';
  name: string = '';
  mime: string = '';
  data: string = '';
}

export async function readShare(want: Want): Promise<string> {
  const result = new IncomingContent();
  const records = (await systemShare.getSharedData(want)).getRecords();
  for (const record of records) {
    if (record.content) {
      result.text += (result.text ? '\n' : '') + record.content;
      if (result.text.length > 65536) throw new Error('分享文本超过 64 KiB');
    }
    if (!record.uri) continue;
    if (record.utd === 'general.hyperlink' && /^https?:\/\//.test(record.uri)) {
      if (!record.content) result.text += (result.text ? '\n' : '') + record.uri;
      continue;
    }
    const mime = record.utd === 'general.png' ? 'image/png' : record.utd === 'general.jpeg' ? 'image/jpeg' : '';
    if (!mime || result.data || !/^file:\/\/[a-zA-Z0-9._-]+\//.test(record.uri) || record.uri.startsWith('file://org.happyharmony.demo/')) {
      throw new Error('请分享文本、链接或单张 PNG、JPEG 图片');
    }
    const file = await fileIo.open(record.uri, fileIo.OpenMode.READ_ONLY);
    try {
      const size = (await fileIo.stat(file.fd)).size;
      if (size <= 0 || size > 8 * 1024 * 1024) throw new Error('分享图片需在 8 MiB 以内');
      const buffer = new ArrayBuffer(size);
      let offset = 0;
      while (offset < size) {
        const part = new ArrayBuffer(Math.min(size - offset, 262144));
        const length = await fileIo.read(file.fd, part, {offset: offset, length: part.byteLength});
        if (!length) throw new Error('无法完整读取分享图片');
        new Uint8Array(buffer).set(new Uint8Array(part, 0, length), offset);
        offset += length;
      }
      result.data = new util.Base64Helper().encodeToStringSync(new Uint8Array(buffer));
      result.mime = mime;
      result.name = mime === 'image/png' ? 'shared.png' : 'shared.jpg';
    } finally { await fileIo.close(file); }
  }
  if (!result.text && !result.data) throw new Error('没有可添加到消息的分享内容');
  return JSON.stringify(result);
}
