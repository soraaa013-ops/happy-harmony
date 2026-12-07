import { fileIo, picker } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';

interface Command {
  method: string;
  transfer: string;
  name?: string;
  size?: number;
  content?: string;
  offset?: number;
}

class StagedFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly file: fileIo.File;
  constructor(id: string, name: string, size: number, file: fileIo.File) {
    this.id = id;
    this.name = name;
    this.size = size;
    this.file = file;
  }
  offset: number = 0;
  saving: boolean = false;
  timer: number = 0;
}

class ChannelFileExport {
  private current?: StagedFile;

  private release(state: StagedFile): void {
    if (this.current !== state) return;
    this.current = undefined;
    clearTimeout(state.timer);
    fileIo.closeSync(state.file.fd);
  }
  private renew(state: StagedFile): void {
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      if (!state.saving) this.release(state);
    }, 120000);
  }
  async command(context: common.UIAbilityContext, data: string): Promise<void> {
    const cmd = JSON.parse(data) as Command;
    if (!/^[A-Za-z0-9_-]{16}$/.test(cmd.transfer)) throw Error('无效的文件操作');
    if (cmd.method === 'begin') {
      if (this.current) throw Error('请先完成当前文件的保存');
      if (!cmd.name || cmd.name.length > 255 || /[\\/\x00-\x1f]/.test(cmd.name) ||
        cmd.name === '.' || cmd.name === '..' || cmd.size === undefined || !Number.isSafeInteger(cmd.size) ||
        cmd.size < 0 || cmd.size > 1073741824) throw Error('文件名或大小无效');
      // Unlink the scratch file while its descriptor is open. Process exit releases its contents.
      const temporary = context.cacheDir + '/hh-export-' + cmd.transfer;
      const file = fileIo.openSync(temporary, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try { fileIo.unlinkSync(temporary); } catch (e) { fileIo.closeSync(file.fd); throw Error('无法准备临时文件'); }
      const state = new StagedFile(cmd.transfer, cmd.name, cmd.size, file);
      this.current = state;
      this.renew(state);
      return;
    }
    const state = this.current;
    if (!state || state.id !== cmd.transfer) throw Error('保存任务已结束');
    if (cmd.method === 'cancel') {
      if (!state.saving) this.release(state);
      return;
    }
    if (state.saving) throw Error('正在保存文件');
    if (cmd.method === 'write') {
      if (state.offset !== cmd.offset || !cmd.content || cmd.content.length > 1398104) throw Error('文件分段无效');
      const bytes = new util.Base64Helper().decodeSync(cmd.content);
      if (!bytes.byteLength || bytes.length > 1048576 || state.offset + bytes.length > state.size) throw Error('文件分段超出范围');
      let used = 0;
      while (used < bytes.length) {
        const count = fileIo.writeSync(state.file.fd, bytes.buffer.slice(bytes.byteOffset + used, bytes.byteOffset + bytes.byteLength), {offset:state.offset});
        if (count <= 0) throw Error('文件写入失败');
        used += count; state.offset += count;
      }
      this.renew(state); return;
    }
    if (cmd.method !== 'finish' || state.offset !== state.size) throw Error('文件不完整');
    state.saving = true;
    clearTimeout(state.timer);
    try {
      const uris = await new picker.DocumentViewPicker(context).save({newFileNames:[state.name]});
      if (!uris.length) throw Error('已取消保存');
      const destination = await fileIo.open(uris[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
      try {
        await fileIo.copyFile(state.file.fd, destination.fd);
      } finally { await fileIo.close(destination); }
    } finally { this.release(state); }
  }
}
export const channelFileExport = new ChannelFileExport();
