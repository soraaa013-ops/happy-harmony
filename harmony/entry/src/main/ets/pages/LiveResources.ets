import { LiveSite, readLiveWebSocket } from './LiveWebSocket';
import { url, util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';

const watchBytes: number = 512 * 1024;
const watchCount: number = 16;

class PendingResource {
  reply?: WebResourceResponse;
  page: number = 0;
  main: boolean = false;
  path: string = '';
  cancel: () => void = () => {};
  timer: number = 0;
  size: number = 0;
  chunks: Uint8Array[] = [];
  constructor(reply?: WebResourceResponse) { this.reply = reply; }
}

class StyleRevision {
  address: string;
  bytes: Uint8Array;
  constructor(address: string, bytes: Uint8Array) { this.address = address; this.bytes = bytes; }
}

class LiveResources {
  id: string = '';
  title: string = '';
  private entry: string = '/';
  private send: (key: string, path: string) => void = () => {};
  private ended: () => void = () => {};
  private sequence: number = 0;
  private total: number = 0;
  private receiving: number = 0;
  private pending: Map<string, PendingResource> = new Map();

  private page: number = 0;
  private watched: Map<string, string> = new Map();
  private cursor: number = 0;
  private probe: string = '';
  private timer: number = 0;
  private reload?: () => void;
  private updateStyle?: (source: string, previous: string, replacement: string) => Promise<boolean>;
  private styleRevisions: Map<string, StyleRevision> = new Map();
  private importedStyles: Set<string> = new Set();
  private pendingStyle: number = 0;

  setAutoRefresh(reload?: () => void,
    updateStyle?: (source: string, previous: string, replacement: string) => Promise<boolean>): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
    this.reload = reload;
    this.updateStyle = updateStyle;
    this.pendingStyle = 0;
    this.cancelProbe();
    if (reload && this.id) this.timer = setInterval(() => this.checkNext(), 4000);
  }

  private cancelProbe(): void {
    if (this.probe) this.finish(this.id, this.probe, 499, 'text/plain');
  }

  private changePage(): void {
    this.cancelProbe();
    this.page++;
    this.cursor = 0;
    this.watched.clear();
    this.styleRevisions.clear();
    this.importedStyles.clear();
    this.pendingStyle = 0;
  }

  private checkNext(): void {
    if (!this.id || !this.reload || this.probe || this.pendingStyle || this.pending.size >= 32 || !this.watched.size) return;
    const paths = Array.from(this.watched.keys());
    const path = paths[this.cursor % paths.length];
    this.cursor = (this.cursor + 1) % paths.length;
    const key = String(++this.sequence);
    this.probe = key;
    this.read(key, path, new PendingResource());
  }

  private fingerprint(mime: string, body: Uint8Array): string {
    const md = cryptoFramework.createMd('SHA256');
    if (body.length) md.updateSync({data: body});
    return mime + ':' + new util.Base64Helper().encodeToStringSync(md.digestSync().data);
  }

  private observe(q: PendingResource, mime: string, body: Uint8Array): void {
    if (q.page !== this.page) return;
    if (q.reply) {
      const eligible = (q.main && mime === 'text/html') || mime === 'text/css' ||
        /^(text|application)\/(javascript|ecmascript|x-javascript)$/.test(mime);
      if (!eligible || body.length > watchBytes || (!this.watched.has(q.path) && this.watched.size >= watchCount)) return;
      if (mime === 'text/css' && this.containsImport(body)) this.importedStyles.add(q.path);
      else this.importedStyles.delete(q.path);
      this.watched.set(q.path, this.fingerprint(mime, body));
      return;
    }
    const previous = this.watched.get(q.path);
    if (!previous) return;
    if (body.length > watchBytes) { this.reloadPage(); return; }
    const fingerprint = this.fingerprint(mime, body);
    if (fingerprint === previous) return;
    if (this.updateStyle && previous.startsWith('text/css:') && mime === 'text/css' &&
      !this.importedStyles.size && !this.containsImport(body)) {
      this.replaceStyle(q.path, body, fingerprint);
    } else {
      this.reloadPage();
    }
  }

  private containsImport(bytes: Uint8Array): boolean {
    return /@import\b/i.test(util.TextDecoder.create('utf-8').decodeToString(bytes));
  }

  private async replaceStyle(path: string, bytes: Uint8Array, fingerprint: string): Promise<void> {
    const apply = this.updateStyle;
    if (!apply) return;
    const revision = ++this.sequence;
    const previous = this.styleRevisions.get(path);
    const source = this.origin() + path;
    const next = path + (path.includes('?') ? '&' : '?') + '__hh_style=' + this.id + '.' + revision;
    // Serve the exact probed CSS at the same directory so relative assets keep resolving.
    // Only the latest revision of each watched sheet is retained (16 × 512 KiB).
    this.styleRevisions.set(path, new StyleRevision(next, bytes));
    this.pendingStyle = revision;
    let accepted = false;
    try { accepted = await apply(source, previous ? this.origin() + previous.address : source, this.origin() + next); }
    catch {}
    if (this.pendingStyle !== revision) return;
    this.pendingStyle = 0;
    if (accepted) this.watched.set(path, fingerprint);
    else this.reloadPage();
  }

  private reloadPage(): void {
    const reload = this.reload;
    if (!reload) return;
    this.changePage();
    reload();
  }

  open(id: string, title: string, path: string, send: (key: string,path: string) => void, ended: () => void): void {
    if (this.id || !/^[a-z0-9]{24}$/.test(id) || !this.pathAllowed(path)) throw new Error('Invalid live preview');
    this.id = id; this.title = title.substring(0,120); this.entry = path; this.send = send; this.ended = ended;
  }
  origin(): string { return 'https://live-' + this.id + '.invalid'; }
  start(): string { return this.origin() + this.entry; }
  private pathAllowed(path: string): boolean { return path.startsWith('/') && !path.startsWith('//') && path.length <= 8192 && !/[\\\r\n]/.test(path); }
  path(address: string): string {
    try {
      const u = new url.URL(address);
      if (this.id && u.origin === this.origin() && !u.username && !u.password && this.pathAllowed(u.pathname + u.search)) return u.pathname + u.search;
    } catch {}
    return '';
  }

  private fill(res: WebResourceResponse, status: number, mime: string, bytes: ArrayBuffer): void {
    const site = this.origin();
    const policy = "sandbox allow-scripts; default-src 'none'; script-src " + site + " 'unsafe-inline'; style-src " + site +
      " 'unsafe-inline'; img-src " + site + " data: blob:; media-src " + site + " blob:; font-src " + site +
      " data:; connect-src " + site + "; form-action 'none'; frame-src 'none'; base-uri 'none'";
    res.setResponseHeader([{headerKey:'Content-Security-Policy',headerValue:policy},{headerKey:'Access-Control-Allow-Origin',headerValue:'*'},
      {headerKey:'X-Content-Type-Options',headerValue:'nosniff'},{headerKey:'Cache-Control',headerValue:'no-store'}]);
    res.setResponseCode(status); res.setReasonMessage(status < 400 ? 'OK' : 'Preview Error');
    res.setResponseMimeType(mime); res.setResponseEncoding('utf-8'); res.setResponseData(bytes); res.setResponseIsReady(true);
  }
  private failure(res: WebResourceResponse, code: number): void {
    this.fill(res,code,'text/plain',new util.TextEncoder().encodeInto('当前作品的远端开发服务未能提供此资源（' + code + '）。').buffer as ArrayBuffer);
  }
  response(request: WebResourceRequest): WebResourceResponse {
    const res = new WebResourceResponse(), path = this.path(request.getRequestUrl());
    if (!path || request.getRequestMethod() !== 'GET') { this.failure(res,403); return res; }
    const revisionMatch = /[?&]__hh_style=([a-z0-9]{24})\.[0-9]+$/.exec(path);
    if (revisionMatch && revisionMatch[1] === this.id) {
      for (const revision of this.styleRevisions.values()) {
        if (!request.isMainFrame() && revision.address === path) {
          this.fill(res, 200, 'text/css', revision.bytes.buffer as ArrayBuffer);
          return res;
        }
      }
      this.failure(res, 410);
      return res;
    }
    if (this.pending.size >= 32) { this.failure(res,429); return res; }
    const item = new PendingResource(res);
    item.main = request.isMainFrame();
    if (item.main) this.changePage();
    res.setResponseIsReady(false);
    this.read(String(++this.sequence), path, item);
    return res;
  }

  private read(key: string, path: string, item: PendingResource): void {
    const id = this.id;
    item.path = path;
    item.page = this.page;
    this.pending.set(key, item);
    item.timer = setTimeout(() => this.finish(id, key, 504, 'text/plain'), 75000);
    try { this.send(key, path); } catch { this.finish(id, key, 502, 'text/plain'); }
  }
  async remote(id: string,key: string,serialized: string): Promise<void> {
    const q=this.pending.get(key); if (!q || id!==this.id) return;
    try {
      const cfg=JSON.parse(serialized) as LiveSite;
      const result=await readLiveWebSocket(cfg,q.path,(delta: number) => {
        if(delta>0 && (this.receiving+this.total+delta>32*1024*1024 || this.id!==id || !this.pending.has(key)))return false;
        this.receiving+=delta; return true;
      },(cancel: () => void) => { q.cancel=cancel; });
      if (!this.pending.has(key) || id!==this.id) return;
      if (result.bytes.length + this.total > 32*1024*1024) { this.finish(id,key,413,'text/plain'); return; }
      this.total+=result.bytes.length; q.chunks.push(result.bytes); q.size+=result.bytes.length;
      this.finish(id,key,result.code,result.mime);
    } catch { this.finish(id,key,502,'text/plain'); }
  }
  put(id: string, key: string, data: string): void {
    const q = this.pending.get(key);
    if (id !== this.id || !q || data.length > 350000) return;
    const bytes = new util.Base64Helper().decodeSync(data);
    if (q.size + bytes.length > 8 * 1024 * 1024 || this.total + bytes.length > 32 * 1024 * 1024) {
      this.finish(id,key,413,'text/plain'); return;
    }
    q.chunks.push(bytes); q.size += bytes.length; this.total += bytes.length;
  }
  finish(id: string, key: string, code: number, mime: string): void {
    if (id !== this.id) return;
    const q = this.pending.get(key);
    if (!q) return;
    this.pending.delete(key); q.cancel(); clearTimeout(q.timer); this.total -= q.size;
    if (this.probe === key) this.probe = '';
    if (code < 200 || code >= 300 || !/^[\w.+-]+\/[\w.+-]+$/.test(mime)) {
      if (q.reply) this.failure(q.reply,code >= 400 && code <= 599?code:502);
      else if (q.page === this.page && (code === 404 || code === 410)) this.reloadPage();
      return;
    }
    const all = new Uint8Array(q.size); let offset = 0;
    for (const bytes of q.chunks) { all.set(bytes,offset); offset += bytes.length; }
    if (q.reply) this.fill(q.reply,code,mime,all.buffer as ArrayBuffer);
    try { this.observe(q, mime, all); } catch {}
  }
  close(): void {
    this.setAutoRefresh();
    this.changePage();
    this.pending.forEach((_item: PendingResource,key: string) => { this.finish(this.id,key,410,'text/plain'); });
    const ended = this.ended;
    this.id = ''; this.title = ''; this.ended = () => {}; this.send = () => {}; ended();
  }
}
export const liveResources = new LiveResources();
