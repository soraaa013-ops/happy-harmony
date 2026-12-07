import { pushService } from '@kit.PushKit';
import { privacyChoice } from './PrivacyChoice';
import { readShare } from './IncomingShare';
import { UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  private shareSequence: number = 0;
  private accepted: boolean = false;
  private pendingWants: Want[] = [];

  private receiveOrWait(want: Want): void {
    if (this.accepted) { this.receive(want); return; }
    if (want.action !== 'ohos.want.action.sendData' && !want.uri) return;
    this.pendingWants = this.pendingWants.filter((item: Want) => item.action !== want.action);
    this.pendingWants.push(want);
    if (this.pendingWants.length > 4) this.pendingWants.shift();
  }

  private applyPrivacy(accepted: boolean): void {
    if (!accepted) {
      if (this.accepted) {
        try { pushService.off('tokenUpdate'); } catch {}
      }
      this.shareSequence++;
      this.pendingWants = [];
      AppStorage.setOrCreate('incoming.share', '');
      AppStorage.setOrCreate('launch.link', '');
      AppStorage.setOrCreate('oauth.callback', '');
      this.accepted = false;
      return;
    }
    if (this.accepted) return;
    this.accepted = true;
    try { pushService.on('tokenUpdate', this, () => { AppStorage.setOrCreate('push.rotation', Date.now()); }); } catch {}
    const pending = this.pendingWants;
    this.pendingWants = [];
    for (const want of pending) this.receive(want);
  }

  private receive(want: Want): void {
    if (want.action === 'ohos.want.action.sendData') {
      const sequence = ++this.shareSequence;
      readShare(want).catch((error: Error) => JSON.stringify({error: error.message || '无法读取分享内容'}))
        .then((content: string) => {
          if (sequence === this.shareSequence) AppStorage.setOrCreate('incoming.share', content);
        });
    }
    if (want.uri && want.uri.length <= 16384 && /^happy:\/\/oauth\/callback\?/.test(want.uri)) {
      AppStorage.setOrCreate('oauth.callback', want.uri);
    } else if (want.uri && want.uri.length <= 16384 && /^happy:\/\/(terminal\?|direct\?|\/account\?|cloud\/join[?#]|[a-zA-Z0-9_-]{24}\/server\?)/.test(want.uri)) {
      AppStorage.setOrCreate('launch.link', want.uri);
    }
  }

  onCreate(want: Want): void {
    privacyChoice.listen((accepted: boolean) => this.applyPrivacy(accepted));
    this.receiveOrWait(want);
  }
  onDestroy(): void {
    privacyChoice.stop();
    this.applyPrivacy(false);
  }

  onNewWant(want: Want): void { this.receiveOrWait(want); }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index');
  }
}
