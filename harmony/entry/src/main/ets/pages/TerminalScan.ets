import { BusinessError } from '@kit.BasicServicesKit';

const SCAN_TIMEOUT_MS: number = 300000;

class ScanRequest {
  id: string;
  deadline: number;
  timer: number = 0;
  result: string = '';
  constructor(id: string) {
    this.id = id;
    this.deadline = Date.now() + SCAN_TIMEOUT_MS;
  }
}

export class TerminalScan {
  private current?: ScanRequest;
  private read: () => Promise<string>;
  private notify: (id: string) => void;

  constructor(read: () => Promise<string>, notify: (id: string) => void) {
    this.read = read;
    this.notify = notify;
  }

  private release(request: ScanRequest): void {
    if (this.current !== request) return;
    clearTimeout(request.timer);
    request.result = '';
    this.current = undefined;
  }

  private pending(): ScanRequest | undefined {
    const request = this.current;
    if (request && Date.now() >= request.deadline) this.release(request);
    return this.current;
  }

  start(id: string): boolean {
    if (!/^[A-Za-z0-9_-]{16}$/.test(id) || this.pending()) return false;
    const request = new ScanRequest(id);
    this.current = request;
    request.timer = setTimeout(() => this.release(request), SCAN_TIMEOUT_MS);
    this.capture(request);
    return true;
  }

  private async capture(request: ScanRequest): Promise<void> {
    let url = '';
    let error = '';
    try {
      const value = await this.read();
      if (value && value.length <= 16384) url = value;
      else error = '无法读取二维码内容';
    } catch (caught) {
      const code = (caught as BusinessError).code;
      error = code === 1000500002 ? '已取消扫码' : '扫码失败（' + code + '），可以粘贴配对链接';
    }
    // Scan Kit can return after its system sheet outlives the original web request.
    if (this.pending() !== request) return;
    request.result = JSON.stringify({url: url, error: error});
    this.notify(request.id);
  }

  take(id: string): string {
    const request = this.pending();
    if (!request || id !== request.id || !request.result) return '';
    const result = request.result;
    this.release(request);
    return result;
  }

  abandon(id: string): void {
    const request = this.current;
    if (request && id === request.id) this.release(request);
  }
}
