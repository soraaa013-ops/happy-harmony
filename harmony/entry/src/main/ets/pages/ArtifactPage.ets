import { webview } from '@kit.ArkWeb';
import { previewFiles } from './PreviewFiles';

@Entry
@Component
struct ArtifactPage {
  private controller: webview.WebviewController = new webview.WebviewController();

  aboutToDisappear(): void { previewFiles.clear(); }

  build() {
    Column() {
      Row() {
        Button('关闭预览').onClick(() => { this.getUIContext().getRouter().back(); })
        Text(previewFiles.title).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).margin({ left: 12 })
      }.width('100%').padding(8)
      Web({ src: previewFiles.startUrl(), controller: this.controller, incognitoMode: true })
        .javaScriptAccess(true)
        .domStorageAccess(false)
        .fileAccess(false)
        .blockNetwork(true)
        .mixedMode(MixedMode.None)
        .multiWindowAccess(false)
        .geolocationAccess(false)
        .onInterceptRequest((event) => previewFiles.response(event.request))
        .onOverrideUrlLoading((request) => !previewFiles.permitsNavigation(request.getRequestUrl()))
        .onPermissionRequest((event) => { event?.request.deny(); })
        .onShowFileSelector((event) => { event?.result.handleFileList([]); return true; })
        .width('100%').layoutWeight(1)
    }.width('100%').height('100%')
  }
}
