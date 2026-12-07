import { fileIo } from '@kit.CoreFileKit';
import { url, util } from '@kit.ArkTS';

class AssetFile {
  local: string;
  mime: string;
  size: number = 0;
  constructor(local: string, mime: string) { this.local = local; this.mime = mime; }
}

class PreviewFiles {
  id: string = '';
  title: string = '';
  entry: string = '';
  showing: boolean = false;
  private root: string = '';
  private total: number = 0;
  private files: Map<string, AssetFile> = new Map();

  private validPath(path: string): boolean {
    return !!path && path.length <= 1024 && !/[\\\x00-\x1f\x7f]/.test(path) &&
      path.split('/').every((part: string) => part.length > 0 && part.length <= 255 && part !== '.' && part !== '..');
  }

  begin(cacheDir: string, id: string, title: string, entry: string): void {
    if (this.showing || !/^[A-Za-z0-9_-]{16}$/.test(id) || !this.validPath(entry)) throw new Error('Invalid preview');
    this.clear();
    this.root = cacheDir + '/happy-artifact-preview';
    if (fileIo.accessSync(this.root)) fileIo.rmdirSync(this.root);
    fileIo.mkdirSync(this.root);
    this.id = id;
    this.entry = entry;
    this.title = title.substring(0, 120);
  }

  put(id: string, path: string, mime: string, offset: number, data: string): void {
    if (id !== this.id || !id || this.showing || !this.validPath(path) || !/^[\w.+-]+\/[\w.+-]+$/.test(mime) ||
      data.length > 350000) throw new Error('Invalid preview resource');
    let resource = this.files.get(path);
    if (!resource) {
      if (this.files.size >= 256) throw new Error('Too many preview files');
      resource = new AssetFile(this.root + '/' + this.files.size, mime);
      this.files.set(path, resource);
    }
    if (resource.size !== offset || resource.mime !== mime) throw new Error('Unexpected asset chunk');
    const bytes = new util.Base64Helper().decodeSync(data);
    if (!bytes.length || this.total + bytes.length > 256 * 1024 * 1024) throw new Error('Preview size exceeded');
    const out = fileIo.openSync(resource.local, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.APPEND);
    try {
      if (fileIo.writeSync(out.fd, bytes.buffer) !== bytes.length) throw new Error('Incomplete asset write');
      resource.size += bytes.length; this.total += bytes.length;
    } finally { fileIo.closeSync(out); }
  }

  open(id: string): void {
    if (this.showing || id !== this.id || !id || this.files.get(this.entry)?.mime !== 'text/html') throw new Error('Missing HTML entry');
    this.showing = true;
  }

  cancel(id: string): void { if (id === this.id && !this.showing) this.clear(); }

  origin(): string { return 'https://happy-' + this.id.toLowerCase().replace(/_/g, '-') + '.invalid'; }

  startUrl(): string { return this.origin() + '/' + this.entry.split('/').map((name: string) => encodeURIComponent(name)).join('/'); }

  private fileFor(address: string): AssetFile | undefined {
    if (!this.showing) return undefined;
    try {
      const target = new url.URL(address);
      if (target.origin !== this.origin() || target.username || target.password) return undefined;
      const path = target.pathname.slice(1).split('/').map((part: string) => {
        const value = decodeURIComponent(part);
        return value.includes('/') ? '' : value;
      }).join('/');
      if (!this.validPath(path)) return undefined;
      return this.files.get(path);
    } catch { return undefined; }
  }

  permitsNavigation(address: string): boolean { return this.fileFor(address)?.mime === 'text/html'; }

  response(request: WebResourceRequest): WebResourceResponse {
    const res = new WebResourceResponse();
    const source = this.origin();
    const policy = 'sandbox allow-scripts; default-src \'none\'; script-src ' + source +
      ' \'unsafe-inline\'; style-src ' + source + ' \'unsafe-inline\'; img-src ' + source +
      ' data: blob:; font-src ' + source + ' data:; media-src ' + source + ' blob:; connect-src ' + source +
      '; form-action \'none\'; frame-src \'none\'; base-uri \'none\'';
    res.setResponseHeader([
      {headerKey:'Content-Security-Policy', headerValue:policy}, {headerKey:'X-Content-Type-Options',headerValue:'nosniff'},
      {headerKey:'Access-Control-Allow-Origin',headerValue:'*'}, {headerKey:'Cache-Control',headerValue:'no-store'}
    ]);
    const file = this.fileFor(request.getRequestUrl());
    if (!file || request.getRequestMethod() !== 'GET') {
      res.setResponseCode(403); res.setReasonMessage('Forbidden'); res.setResponseMimeType('text/plain');
      res.setResponseData('预览仅可读取此版本中声明的资源'); return res;
    }
    let start = 0, end = file.size - 1, partial = false;
    for (const header of request.getRequestHeader()) {
      if (header.headerKey.toLowerCase() !== 'range') continue;
      const range = /^bytes=(\d+)-(\d*)$/.exec(header.headerValue);
      if (range) { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]),end) : end; partial = true; }
      if (!range || start > end || start >= file.size) {
        res.setResponseCode(416); res.setReasonMessage('Range Not Satisfiable'); res.setResponseData(''); return res;
      }
    }
    const length = end - start + 1;
    if (partial) {
      const headers = res.getResponseHeader();
      headers.push({headerKey:'Content-Range',headerValue:'bytes ' + start + '-' + end + '/' + file.size});
      res.setResponseHeader(headers);
    }
    const fd = fileIo.openSync(file.local, fileIo.OpenMode.READ_ONLY);
    try {
      const buffer = new ArrayBuffer(length);
      const bytes = fileIo.readSync(fd.fd, buffer, {offset:start, length:length});
      if (bytes !== length) throw new Error('Incomplete preview resource');
      res.setResponseCode(partial ? 206 : 200); res.setReasonMessage(partial ? 'Partial Content' : 'OK');
      res.setResponseEncoding('utf-8'); res.setResponseMimeType(file.mime); res.setResponseData(buffer);
    } catch {
      res.setResponseCode(500); res.setReasonMessage('Read Error'); res.setResponseData('');
    } finally { fileIo.closeSync(fd); }
    return res;
  }

  clear(): void {
    this.showing = false; this.id = ''; this.entry = ''; this.title = ''; this.total = 0; this.files.clear();
    if (this.root && fileIo.accessSync(this.root)) fileIo.rmdirSync(this.root);
    this.root = '';
  }
}
export const previewFiles = new PreviewFiles();
