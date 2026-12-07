import { webview } from '@kit.ArkWeb';
import { liveResources } from './LiveResources';
import { updateStyleScript } from './LiveStyles';

@Entry
@Component
struct LivePage {
  private controller: webview.WebviewController = new webview.WebviewController();
  @State autoRefresh: boolean = false;
  onPageShow(): void { this.applyRefresh(); }
  onPageHide(): void { liveResources.setAutoRefresh(); }
  private applyRefresh(): void {
    if (this.autoRefresh) liveResources.setAutoRefresh(() => this.controller.refresh(),
      async (source: string, previous: string, next: string): Promise<boolean> => {
        const result = await this.controller.runJavaScript(updateStyleScript(source, previous, next));
        return result === 'true';
      });
    else liveResources.setAutoRefresh();
  }
  aboutToDisappear(): void { liveResources.close(); }
  build() {
    Column() {
      Row() {
        Button('关闭预览').onClick(() => { this.getUIContext().getRouter().back(); })
        Text(liveResources.title).maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis}).margin({left:8}).layoutWeight(1)
        Toggle({type:ToggleType.Button, isOn:this.autoRefresh}) { Text('自动刷新') }
          .accessibilityText('自动更新样式，其他变更时重新加载预览')
          .onChange((enabled: boolean) => { this.autoRefresh = enabled; this.applyRefresh(); })
      }.width('100%').padding(8)
      Web({src:liveResources.start(),controller:this.controller,incognitoMode:true})
        .javaScriptAccess(true).domStorageAccess(false).fileAccess(false).blockNetwork(true)
        .mixedMode(MixedMode.None).multiWindowAccess(false).geolocationAccess(false)
        .onInterceptRequest(event => liveResources.response(event.request))
        .onOverrideUrlLoading(request => !liveResources.path(request.getRequestUrl()))
        .onPermissionRequest(event => { event?.request.deny(); })
        .onShowFileSelector(event => { event?.result.handleFileList([]); return true; })
        .width('100%').layoutWeight(1)
    }.width('100%').height('100%')
  }
}
