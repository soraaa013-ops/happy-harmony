import { webview } from '@kit.ArkWeb';

@Entry
@Component
struct DiagramPage {
  private controller: webview.WebviewController = new webview.WebviewController();
  aboutToDisappear(): void { AppStorage.setOrCreate('diagram.source',''); }

  build() {
    Column() {
      Button('返回消息').onClick(() => this.getUIContext().getRouter().back()).margin(8)
      Web({src:'resource://rawfile/diagram.html',controller:this.controller,incognitoMode:true})
        .javaScriptAccess(true)
        .domStorageAccess(false)
        .fileAccess(false)
        .blockNetwork(true)
        .onPermissionRequest(event => event?.request.deny())
        .onOverrideUrlLoading(request => request.getRequestUrl() !== 'resource://rawfile/diagram.html')
        .onPageEnd(() => {
          if (this.controller.getUrl() !== 'resource://rawfile/diagram.html') return;
          const source = AppStorage.get<string>('diagram.source') || '';
          this.controller.runJavaScript('window.drawHappyDiagram('+JSON.stringify(source)+')').catch(() => {});
        })
        .width('100%').layoutWeight(1)
    }.width('100%').height('100%')
  }
}
