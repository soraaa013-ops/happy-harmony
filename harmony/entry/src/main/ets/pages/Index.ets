import { channelFileExport } from './ChannelFileExport';
import { privacyChoice } from '../entryability/PrivacyChoice';
import { liveResources } from './LiveResources';
import { purchaseCommand } from './HarmonyPurchase';
import { pushCommand } from './PushCompanion';
import { mediaStreams } from './MediaStreams';
import { systemShare } from '@kit.ShareKit';
import { notificationManager } from '@kit.NotificationKit';
import { previewFiles } from './PreviewFiles';
import { sendAgentRequest } from './AgentTransport';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { fileIo, picker } from '@kit.CoreFileKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { asset } from '@kit.AssetStoreKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { url, util } from '@kit.ArkTS';

const PAGE_URL = 'resource://rawfile/index.html';
function isClientPage(address: string): boolean {
  return address === PAGE_URL || address.startsWith(PAGE_URL + '#');
}

const BRIDGE_PERMISSION = '{"javascriptProxyPermission":{"urlPermissionList":[{"scheme":"resource","host":"rawfile","port":"","path":"/index.html"}]}}';

class MobileBridge {
  backAvailable: boolean = false;
  setDeviceUseAllowed(accepted: boolean): void { privacyChoice.set(accepted); }
  setBackAvailable(value: boolean): void { this.backAvailable = value; }
  private onEraseFailure: () => void;
  private alertResult: (enabled: boolean) => void;
  private context: () => common.UIAbilityContext;
  private openScanner: () => void;
  private openPage: (page: string) => Promise<void>;

  private agent: (id: string, data: string) => void;

  private exportFile: (name: string, content: string) => void;

  constructor(openScanner: () => void, openPage: (page: string) => Promise<void>, exportFile: (name: string, content: string) => void, agent: (id: string, data: string) => void, context: () => common.UIAbilityContext, alertResult: (enabled: boolean) => void, onEraseFailure: () => void) {
    this.onEraseFailure = onEraseFailure;
    this.alertResult = alertResult;
    this.context = context;
    this.agent = agent;
    this.exportFile = exportFile;
    this.openScanner = openScanner;
    this.openPage = openPage;
  }

  liveOpen(id: string, title: string, path: string): void {
    liveResources.open(id,title,path,(key: string, resource: string) => this.agent(id,'live-read:' + JSON.stringify([key,resource])),
      () => this.agent(id,'live-closed'));
    this.openPage('pages/LivePage').catch(() => liveResources.close());
  }
  liveRemote(id: string, key: string, config: string): void { if(config.length<20000)liveResources.remote(id,key,config); }
  livePut(id: string, key: string, data: string): void { liveResources.put(id,key,data); }
  liveFinish(id: string, key: string, code: number, mime: string): void { liveResources.finish(id,key,code,mime); }
  previewBegin(id: string, title: string, entry: string): void { previewFiles.begin(this.context().cacheDir, id, title, entry); }
  previewPut(id: string, path: string, mime: string, offset: number, content: string): void {
    previewFiles.put(id, path, mime, offset, content);
  }
  previewCancel(id: string): void { previewFiles.cancel(id); }
  previewOpen(id: string): void {
    previewFiles.open(id);
    this.openPage('pages/ArtifactPage').catch(() => { previewFiles.clear(); });
  }

  pushRead(): string { return this.readAccount('happy.push.v1')[0] || ''; }
  pushWrite(value: string): boolean {
    if (!value) {
      try { asset.removeSync(this.accountQuery('happy.push.v1')); return true; }
      catch (error) { return (error as BusinessError).code === asset.ErrorCode.NOT_FOUND; }
    }
    if (/[\r\n]/.test(value)) return false;
    const bytes = new util.TextEncoder().encodeInto(value);
    return bytes.length <= 1024 && this.writeRecord('happy.push.v1', bytes);
  }
  pushRequest(id: string, command: string): void {
    if (command.length < 1024) this.agent(id, 'push:' + command);
  }

  requestAlerts(): void {
    notificationManager.requestEnableNotification(this.context())
      .then(() => notificationManager.isNotificationEnabled())
      .then((enabled: boolean) => this.alertResult(enabled)).catch(() => this.alertResult(false));
  }

  notifyApproval(): void {
    notificationManager.publish({
      id: 12,
      content: { notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: { title: 'Happy Harmony', text: '有新的工具请求等待审批' } }
    }).catch(() => {});
  }

  mediaRegister(id: string, size: number, mime: string): void { mediaStreams.register(id,size,mime); }
  mediaFinish(key: number, bytes: string): void { mediaStreams.finish(key,bytes); }
  mediaClose(id: string): void { mediaStreams.close(id); }

  takeShare(): string {
    const value = AppStorage.get<string>('incoming.share') || '';
    AppStorage.setOrCreate('incoming.share', '');
    return value;
  }

  shareText(text: string): void {
    const data = new systemShare.SharedData({utd: 'general.plain-text', content: text});
    new systemShare.ShareController(data).show(this.context(), {}).catch(() => {});
  }

  openExternal(value: string): void {
    const target = new url.URL(value);
    if (target.protocol !== 'https:' || target.username || target.password) throw new Error('需要 HTTPS 地址');
    this.context().startAbility({action: 'ohos.want.action.viewData', uri: target.href}).catch(() => {});
  }

  openDiagram(source: string): void {
    if (!source || source.length > 32000) return;
    AppStorage.setOrCreate('diagram.source',source);
    this.openPage('pages/DiagramPage').catch(() => AppStorage.setOrCreate('diagram.source',''));
  }

  openOfficial(): void { this.openPage('pages/OfficialPage').catch(() => {}); }

  takeLaunchLink(): string {
    const value = AppStorage.get<string>('launch.link') || '';
    AppStorage.setOrCreate('launch.link', '');
    return value;
  }

  takeOAuthCallback(): string {
    const pending = AppStorage.get<string>('oauth.callback') || '';
    AppStorage.setOrCreate('oauth.callback', '');
    return pending;
  }

  callRead(key: string): string {
    if (!/^billing-install$|^ledger$|^history-[a-zA-Z0-9_-]{43}$/.test(key)) throw new Error('Invalid call store key');
    const path = this.context().filesDir + '/happy-call-' + key;
    return fileIo.accessSync(path) ? fileIo.readTextSync(path) : '';
  }

  callWrite(key: string, value: string): void {
    if (!/^billing-install$|^ledger$|^history-[a-zA-Z0-9_-]{43}$/.test(key) || value.length > 262144) throw new Error('Invalid call record');
    const path = this.context().filesDir + '/happy-call-' + key;
    const output = fileIo.openSync(path + '.tmp', fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.WRITE_ONLY);
    try {
      if (fileIo.writeSync(output.fd, value) !== value.length) throw new Error('Incomplete call record');
      fileIo.fsyncSync(output.fd);
    } finally {
      fileIo.closeSync(output);
    }
    fileIo.renameSync(path + '.tmp', path);
  }

  scanTerminal(): void {
    this.openScanner();
  }

  iapRequest(id: string, data: string): void { this.agent(id, 'iap:' + data); }

  agentRequest(id: string, data: string): void { this.agent(id, data); }

  fileExport(id: string, data: string): void {
    if (data.length <= 1400000) this.agent(id, 'file:' + data);
  }
  saveFile(name: string, content: string): void {
    this.exportFile(name, content);
  }

  randomBase64(length: number): string {
    if (!Number.isInteger(length) || length < 1 || length > 256) {
      throw new Error('Invalid random byte length');
    }
    const bytes = cryptoFramework.createRandom().generateRandomSync(length).data;
    return new util.Base64Helper().encodeToStringSync(bytes);
  }

  private accountQuery(alias: string = 'happy.account.v1'): asset.AssetMap {
    const query: asset.AssetMap = new Map();
    query.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto(alias));
    return query;
  }

  private readAccount(alias: string = 'happy.account.v1'): string[] {
    const query = this.accountQuery(alias);
    query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    try {
      const records = asset.querySync(query);
      if (!records.length) return [];
      const bytes = records[0].get(asset.Tag.SECRET) as Uint8Array;
      try {
        return util.TextDecoder.create('utf-8').decodeToString(bytes).split('\n');
      } finally {
        bytes.fill(0);
      }
    } catch (error) {
      if ((error as BusinessError).code === asset.ErrorCode.NOT_FOUND) return [];
      throw new Error('无法读取系统资产库');
    }
  }

  loadServer(): string {
    return this.readAccount()[0] || '';
  }

  loadAccount(server: string): string {
    const record = this.readAccount();
    return record[0] === server ? record[1] : '';
  }

  saveAccount(server: string, secret: string): boolean {
    if (!server || /[\r\n]/.test(server) || !secret || /[\r\n]/.test(secret)) return false;
    const bytes = new util.TextEncoder().encodeInto(server + '\n' + secret);
    return bytes.length <= 1024 && this.writeRecord('happy.account.v1', bytes);
  }

  loadAgent(): string {
    return this.readAccount('happy.agent.v1')[0] || '';
  }

  saveAgent(value: string): boolean {
    if (!value || /[\r\n]/.test(value)) return false;
    const bytes = new util.TextEncoder().encodeInto(value);
    return bytes.length <= 1024 && this.writeRecord('happy.agent.v1', bytes);
  }

  clearAgent(): boolean {
    try {
      asset.removeSync(this.accountQuery('happy.agent.v1'));
      return true;
    } catch (error) {
      return (error as BusinessError).code === asset.ErrorCode.NOT_FOUND;
    }
  }

  loadCloud(): string {
    return this.readAccount('happy.cloud.v1')[0] || '';
  }

  saveCloud(value: string): boolean {
    if (!value || /[\r\n]/.test(value)) return false;
    const bytes = new util.TextEncoder().encodeInto(value);
    return bytes.length <= 1024 && this.writeRecord('happy.cloud.v1', bytes);
  }

  clearCloud(): boolean {
    try {
      asset.removeSync(this.accountQuery('happy.cloud.v1'));
      return true;
    } catch (error) {
      return (error as BusinessError).code === asset.ErrorCode.NOT_FOUND;
    }
  }

  loadGuest(): string {
    return this.readAccount('happy.guest.v1')[0] || '';
  }

  saveGuest(value: string): boolean {
    if (!value || /[\r\n]/.test(value)) return false;
    const bytes = new util.TextEncoder().encodeInto(value);
    return bytes.length <= 1024 && this.writeRecord('happy.guest.v1', bytes);
  }

  clearGuest(): boolean {
    try {
      asset.removeSync(this.accountQuery('happy.guest.v1'));
      return true;
    } catch (error) {
      return (error as BusinessError).code === asset.ErrorCode.NOT_FOUND;
    }
  }

  private writeRecord(alias: string, bytes: Uint8Array): boolean {
    const record = this.accountQuery(alias);
    record.set(asset.Tag.SECRET, bytes);
    record.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED);
    record.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
    record.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE);
    try {
      asset.addSync(record);
      return true;
    } catch {
      return false;
    } finally {
      bytes.fill(0);
    }
  }

  eraseDeviceData(): void {
    // The caller restarts into the local reset screen before requesting erasure.
    const aliases: string[] = ['happy.account.v1', 'happy.agent.v1', 'happy.cloud.v1', 'happy.guest.v1', 'happy.push.v1'];
    try {
      for (const alias of aliases) {
        try {
          asset.removeSync(this.accountQuery(alias));
        } catch (error) {
          if ((error as BusinessError).code !== asset.ErrorCode.NOT_FOUND) { this.onEraseFailure(); return; }
        }
      }
      this.context().getApplicationContext().clearUpApplicationData().catch(() => this.onEraseFailure());
    } catch {
      this.onEraseFailure();
    }
  }

  clearAccount(server: string): boolean {
    try {
      if (this.loadServer() === server) asset.removeSync(this.accountQuery());
      return true;
    } catch {
      return false;
    }
  }
}

@Entry
@Component
struct Index {
  onBackPress(): boolean {
    if (!this.bridge.backAvailable || !isClientPage(this.controller.getUrl())) return false;
    this.controller.runJavaScript('window.happyGoBack()').catch(() => {});
    return true;
  }
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: MobileBridge = new MobileBridge(() => { this.scan(); },
    (page: string) => this.getUIContext().getRouter().pushUrl({url: page}), (name: string, content: string) => { this.save(name, content); }, (id: string, data: string) => { this.requestAgent(id, data); },
    () => this.getUIContext().getHostContext() as common.UIAbilityContext, (enabled: boolean) => {
      if (isClientPage(this.controller.getUrl())) {
        this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-alert-permission",{detail:{enabled:' + enabled + '}}))').catch(() => {});
      }
    }, () => {
      if (isClientPage(this.controller.getUrl())) {
        this.controller.runJavaScript('window.dispatchEvent(new Event("harmony-erase-failed"))').catch(() => {});
      }
    });
  @StorageProp('push.rotation') @Watch('refreshPush') private pushRotation: number = 0;
  private refreshPush(): void {
    try {
      if (isClientPage(this.controller.getUrl())) this.controller.runJavaScript('window.dispatchEvent(new Event("harmony-push-refresh"))').catch(() => {});
    } catch {}
  }
  @StorageProp('oauth.callback') @Watch('oauthArrived') private oauthCallback: string = '';
  private scanning: boolean = false;

  @StorageProp('incoming.share') @Watch('shareArrived') private incomingShare: string = '';
  private shareArrived(): void {
    if (!this.incomingShare) return;
    try {
      if (isClientPage(this.controller.getUrl())) {
        this.controller.runJavaScript('window.dispatchEvent(new Event("harmony-share"))').catch(() => {});
      }
    } catch { /* Initial page load also reads the pending share. */ }
  }

  @StorageProp('launch.link') @Watch('linkArrived') private launchLink: string = '';
  private linkArrived(): void {
    if (!this.launchLink) return;
    try {
      if (isClientPage(this.controller.getUrl())) this.controller.runJavaScript('window.dispatchEvent(new Event("harmony-link"))').catch(() => {});
    } catch {}
  }

  private oauthArrived(): void {
    if (!this.oauthCallback) return;
    try {
      if (!isClientPage(this.controller.getUrl())) return;
      this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-oauth",{detail:{url:' + JSON.stringify(this.oauthCallback) + '}}))').catch(() => {});
    } catch { /* The page will take the pending callback once its controller is ready. */ }
  }

  private async requestAgent(id: string, data: string): Promise<void> {
    if (!isClientPage(this.controller.getUrl())) return;
    if (/^[a-z0-9]{24}$/.test(id) && (data.startsWith('live-read:') || data === 'live-closed')) {
      const detail = JSON.stringify(id) + ',request:' + (data === 'live-closed' ? 'null' : JSON.stringify(data.substring(10)));
      await this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-live",{detail:{id:' + detail + '}}))');
      return;
    }
    if (!/^[A-Za-z0-9_-]{16}$/.test(id)) return;
    if (data.startsWith('file:')) {
      let error = '';
      try { await channelFileExport.command(this.getUIContext().getHostContext() as common.UIAbilityContext, data.substring(5)); }
      catch (e) { error = (e as Error).message || '保存文件失败'; }
      if (isClientPage(this.controller.getUrl())) {
        await this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-file-export",{detail:{id:' +
          JSON.stringify(id) + ',error:' + JSON.stringify(error) + '}}))');
      }
      return;
    }
    if (data.startsWith('iap:')) {
      let value = 'null';
      let code = 0;
      try {
        value = await purchaseCommand(this.getUIContext().getHostContext() as common.UIAbilityContext, data.substring(4));
      } catch (err) { code = Number((err as BusinessError).code) || -1; }
      if (!isClientPage(this.controller.getUrl())) return;
      const payload = '{"id":' + JSON.stringify(id) + ',"code":' + code + ',"value":' + value + '}';
      await this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-iap",{detail:' + payload + '}))');
      return;
    }
    let result = 'null';
    let error = '';
    try {
      result = data.startsWith('push:')
        ? await pushCommand(data.substring(5), this.getUIContext().getHostContext() as common.UIAbilityContext)
        : await sendAgentRequest(data);
    } catch (e) {
      error = (data.startsWith('push:') ? 'Push Kit 或推送网络请求失败 ' : 'Agent 网络请求失败 ') + ((e as BusinessError).code || '');
    }
    if (!isClientPage(this.controller.getUrl())) return;
    const detail = '{"id":' + JSON.stringify(id) + ',"error":' + JSON.stringify(error) + ',"result":' + result + '}';
    await this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-agent-response",{detail:' + detail + '}))');
  }

  private async save(name: string, content: string): Promise<void> {
    let error = '';
    try {
      if (!name || name.length > 255 || /[\/\\\x00-\x1f]/.test(name) || content.length > 16 * 1024 * 1024) {
        throw new Error('文件名或文件大小无效');
      }
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const dialog = new picker.DocumentViewPicker(context);
      const uris = await dialog.save({ newFileNames: [name] });
      if (!uris.length) throw new Error('已取消保存');
      const bytes = new util.Base64Helper().decodeSync(content);
      const file = await fileIo.open(uris[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC);
      try {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const count = await fileIo.write(file.fd, bytes.buffer.slice(offset), { offset: offset });
          if (count < 1) throw new Error('写入失败');
          offset += count;
        }
      } finally {
        await fileIo.close(file);
      }
    } catch (e) {
      error = (e as Error).message || '保存文件失败';
    }
    if (isClientPage(this.controller.getUrl())) {
      await this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-save",{detail:{error:' + JSON.stringify(error) + '}}))');
    }
  }

  private async scan(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    let url = '';
    let error = '';
    try {
      const context = this.getUIContext().getHostContext();
      if (!context) throw new Error('页面已关闭');
      const result = await scanBarcode.startScanForResult(context, {
        scanTypes: [scanCore.ScanType.QR_CODE],
        enableMultiMode: false,
        enableAlbum: true
      });
      if (!result.originalValue || result.originalValue.length > 16384) {
        error = '无法读取二维码内容';
      } else {
        url = result.originalValue;
      }
    } catch (caught) {
      const code = (caught as BusinessError).code;
      error = code === 1000500002 ? '已取消扫码' : '扫码失败（' + code + '），可以粘贴配对链接';
    } finally {
      this.scanning = false;
    }
    try {
      if (!isClientPage(this.controller.getUrl())) return;
      const detail = '{"url":' + JSON.stringify(url) + ',"error":' + JSON.stringify(error) + '}';
      await this.controller.runJavaScript(
        'window.dispatchEvent(new CustomEvent("harmony-scan",{detail:' + detail + '}))'
      );
    } catch {
      // The user may have closed the page while Scan Kit was active.
    }
  }

  build() {
    Column() {
      Web({ src: PAGE_URL, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .mixedMode(MixedMode.None)
        .javaScriptProxy({
          object: this.bridge,
          name: 'HarmonyRandom',
          methodList: ['setBackAvailable', 'eraseDeviceData', 'setDeviceUseAllowed', 'randomBase64', 'scanTerminal', 'loadServer', 'loadAccount', 'saveAccount', 'clearAccount', 'saveFile', 'fileExport', 'loadAgent', 'saveAgent', 'clearAgent', 'loadCloud', 'saveCloud', 'clearCloud', 'loadGuest', 'saveGuest', 'clearGuest', 'agentRequest', 'iapRequest', 'requestAlerts', 'notifyApproval', 'pushRequest', 'pushRead', 'pushWrite', 'openExternal', 'shareText', 'takeShare', 'mediaRegister', 'mediaFinish', 'mediaClose', 'takeOAuthCallback', 'takeLaunchLink', 'openOfficial', 'openDiagram', 'callRead', 'callWrite','previewBegin','previewPut','previewCancel','previewOpen','liveOpen','livePut','liveFinish','liveRemote'],
          permission: BRIDGE_PERMISSION,
          controller: this.controller
        })
        .onPermissionRequest((event) => {
          if (!event) return;
          const request = event.request;
          const resources = request.getAccessibleResource();
          if (!isClientPage(this.controller.getUrl()) || resources.length !== 1 ||
            resources[0] !== ProtectedResourceType.AUDIO_CAPTURE) {
            request.deny();
            return;
          }
          const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
          abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context, ['ohos.permission.MICROPHONE'])
            .then((result) => {
              if (result.authResults[0] === 0 && isClientPage(this.controller.getUrl())) {
                request.grant([ProtectedResourceType.AUDIO_CAPTURE]);
              } else {
                request.deny();
              }
            }).catch(() => request.deny());
        })
        .onInterceptRequest((event) => {
          if (!event || !event.request.getRequestUrl().startsWith('https://happy-media.invalid/')) return null;
          return mediaStreams.read(event.request, (key: number, id: string, start: number, end: number) => {
            if (!isClientPage(this.controller.getUrl())) { mediaStreams.finish(key, ''); return; }
            const payload = JSON.stringify({key:key, id:id, start:start, end:end});
            this.controller.runJavaScript('window.dispatchEvent(new CustomEvent("harmony-media-range",{detail:'+payload+'}))')
              .catch(() => { mediaStreams.finish(key, ''); });
          });
        })
        .onShowFileSelector((event) => {
          if (!event || !isClientPage(this.controller.getUrl())) return false;
          const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
          const types = event.fileSelector.getAcceptType();
          const count = event.fileSelector.getMode() === FileSelectorMode.FileOpenMultipleMode ? 20 : 1;
          if (types.length > 0 && types.every((t: string) => /^(image|video)\//.test(t))) {
            new photoAccessHelper.PhotoViewPicker().select({
              MIMEType: types.some((t: string) => t.startsWith('video/')) ? photoAccessHelper.PhotoViewMIMETypes.IMAGE_VIDEO_TYPE : photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE, maxSelectNumber: count, isPhotoTakingSupported: true
            }).then((result: photoAccessHelper.PhotoSelectResult) => event.result.handleFileList(result.photoUris))
              .catch(() => event.result.handleFileList([]));
            return true;
          }
          const dialog = new picker.DocumentViewPicker(context);
          dialog.select({ maxSelectNumber: count })
            .then((uris: Array<string>) => event.result.handleFileList(uris))
            .catch(() => event.result.handleFileList([]));
          return true;
        })
        .onOverrideUrlLoading((request) => {
          return !isClientPage(request.getRequestUrl());
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#FAF9F5')
  }
}
