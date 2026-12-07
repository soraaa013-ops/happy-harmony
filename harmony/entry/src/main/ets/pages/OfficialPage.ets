import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { url } from '@kit.ArkTS';

const OFFICIAL = 'https://app.happy.engineering';
function officialPage(value: string): boolean {
  try {
    const uri = new url.URL(value);
    return uri.origin === OFFICIAL && !uri.username && !uri.password;
  } catch { return false; }
}

@Entry
@Component
struct OfficialPage {
  private controller: webview.WebviewController = new webview.WebviewController();

  onBackPress(): boolean {
    if (this.controller.accessBackward()) {
      this.controller.backward();
      return true;
    }
    return false;
  }

  build() {
    Column() {
      Row() {
        Button('返回鸿蒙客户端').onClick(() => this.getUIContext().getRouter().back())
        Text('app.happy.engineering').margin({left: 12})
      }.width('100%').padding(8)
      Web({src: OFFICIAL+'/', controller:this.controller})
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .mixedMode(MixedMode.None)
        .multiWindowAccess(false)
        .onPermissionRequest((event) => {
          if (!event) return;
          const request = event.request;
          const resources = request.getAccessibleResource();
          if (!officialPage(request.getOrigin()) || !officialPage(this.controller.getUrl()) || resources.length === 0 ||
              resources.some((name: string) => name !== ProtectedResourceType.AUDIO_CAPTURE && name !== ProtectedResourceType.VIDEO_CAPTURE)) {
            request.deny(); return;
          }
          const permissions: Permissions[] = [];
          if (resources.includes(ProtectedResourceType.AUDIO_CAPTURE)) permissions.push('ohos.permission.MICROPHONE');
          if (resources.includes(ProtectedResourceType.VIDEO_CAPTURE)) permissions.push('ohos.permission.CAMERA');
          const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
          abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context,permissions).then(result => {
            if (result.authResults.length === permissions.length && result.authResults.every((r: number) => r === 0) && officialPage(this.controller.getUrl())) request.grant(resources);
            else request.deny();
          }).catch(() => request.deny());
        })
        .onOverrideUrlLoading((request) => {
          const address = request.getRequestUrl();
          if (!request.isMainFrame() || officialPage(address)) return false;
          try {
            const uri = new url.URL(address);
            if (uri.protocol === 'https:' && !uri.username && !uri.password) {
              (this.getUIContext().getHostContext() as common.UIAbilityContext)
                .startAbility({action:'ohos.want.action.viewData',uri:uri.href}).catch(() => {});
            }
          } catch {}
          return true;
        })
        .width('100%').layoutWeight(1)
    }.width('100%').height('100%')
  }
}
