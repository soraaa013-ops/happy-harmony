import { webview } from '@kit.ArkWeb';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';

// Only native capability exposed to the bundled page. No file or shell access.
class SecureRandomBridge {
  randomBase64(length: number): string {
    if (!Number.isInteger(length) || length < 1 || length > 256) {
      throw new Error('Invalid random byte length');
    }
    const bytes = cryptoFramework.createRandom().generateRandomSync(length).data;
    return new util.Base64Helper().encodeToStringSync(bytes);
  }
}

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private randomBridge: SecureRandomBridge = new SecureRandomBridge();

  build() {
    Column() {
      Web({ src: $rawfile('index.html'), controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(false)
        .fileAccess(false)
        .mixedMode(MixedMode.None)
        .javaScriptProxy({
          object: this.randomBridge,
          name: 'HarmonyRandom',
          methodList: ['randomBase64'],
          controller: this.controller
        })
        .onOverrideUrlLoading((request) => {
          return !request.getRequestUrl().startsWith('resource://rawfile/');
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#FAF9F5')
  }
}
