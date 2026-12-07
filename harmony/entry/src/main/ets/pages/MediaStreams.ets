import { util } from '@kit.ArkTS';

interface MediaItem {
  size: number;
  mime: string;
}

interface PendingRead {
  id: string;
  bytes: number;
  timer: number;
  response: WebResourceResponse;
}

class MediaStreams {
  private items: Map<string, MediaItem> = new Map();
  private pending: Map<number, PendingRead> = new Map();
  private serial: number = 0;
  register(id: string, size: number, mime: string): void {
    if (!/^[a-zA-Z0-9_-]{16}$/.test(id) || !Number.isSafeInteger(size) || size <= 0 || size > 1073741824 ||
      !/^(audio|video)\/[\w.+-]+$/.test(mime) || this.items.size >= 32) throw new Error('无法打开媒体');
    this.items.set(id, {size: size, mime: mime});
  }
  close(id: string): void {
    this.items.delete(id);
    this.pending.forEach((read, key) => { if (read.id === id) this.finish(key, ''); });
  }
  finish(key: number, base64: string): void {
    const read = this.pending.get(key);
    if (!read) return;
    this.pending.delete(key);
    clearTimeout(read.timer);
    const res = read.response;
    try {
      if (base64.length !== 4 * Math.ceil(read.bytes / 3)) throw new Error('读取不完整');
      const bytes = new util.Base64Helper().decodeSync(base64);
      if (bytes.byteLength !== read.bytes) throw new Error('读取不完整');
      res.setResponseData(bytes.buffer);
    } catch {
      res.setResponseCode(502); res.setReasonMessage('Media Read Failed');
      res.setResponseHeader([{headerKey:'Cache-Control',headerValue:'no-store'}]); res.setResponseData('');
    }
    res.setResponseIsReady(true);
  }
  read(request: WebResourceRequest, dispatch: (key: number, id: string, start: number, end: number) => void): WebResourceResponse {
    const res = new WebResourceResponse();
    const match = /^https:\/\/happy-media\.invalid\/([a-zA-Z0-9_-]{16})$/.exec(request.getRequestUrl());
    const id = match ? match[1] : '';
    const item = this.items.get(id);
    const method = request.getRequestMethod();
    if (!item || (method !== 'GET' && method !== 'HEAD') || this.pending.size >= 16) {
      res.setResponseCode(404); res.setReasonMessage('Not Found'); res.setResponseData(''); return res;
    }
    const header = request.getRequestHeader().find(h => h.headerKey.toLowerCase() === 'range');
    const range = /^bytes=(\d+)-(\d*)$/.exec(header?.headerValue || '');
    const start = range ? Number(range[1]) : 0;
    const last = range && range[2] ? Number(range[2]) : item.size - 1;
    if ((header && !range) || start >= item.size || last < start) {
      res.setResponseHeader([{headerKey:'Content-Range',headerValue:'bytes */' + item.size}]);
      res.setResponseCode(416); res.setReasonMessage('Range Not Satisfiable'); res.setResponseData(''); return res;
    }
    const end = method === 'HEAD' ? item.size-1 : Math.min(last, item.size-1, start+524287);
    const partial = method === 'GET' && (!!range || end < item.size-1);
    const headers: Array<Header> = [{headerKey:'Accept-Ranges',headerValue:'bytes'},
      {headerKey:'Content-Length',headerValue:String(end-start+1)}, {headerKey:'Cache-Control',headerValue:'no-store'}];
    if (partial) headers.push({headerKey:'Content-Range',headerValue:'bytes '+start+'-'+end+'/'+item.size});
    res.setResponseCode(partial ? 206 : 200); res.setReasonMessage(partial ? 'Partial Content' : 'OK');
    res.setResponseHeader(headers); res.setResponseMimeType(item.mime);
    if (method === 'HEAD') { res.setResponseData(''); return res; }
    const key = ++this.serial;
    res.setResponseIsReady(false);
    this.pending.set(key, {id:id, bytes:end-start+1, response:res, timer:setTimeout(() => this.finish(key, ''), 60000)});
    dispatch(key,id,start,end);
    return res;
  }
}
export const mediaStreams = new MediaStreams();
