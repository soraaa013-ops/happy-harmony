# 商用订阅

默认包可免费使用扫码、Codex 会话、审批和开发功能。配置商户后可销售月度订阅，权益为本安装的 v3 语音工具计费月上限由 20 分钟提高至 120 分钟。用户可以从「设置 → 订阅」查看当前价格、恢复购买，或打开华为订阅管理。

v3 语音连接用户获授权的 ElevenLabs 助手。通话记录和限额保存在本机，换设备时可以恢复商店权益，通话时长不会跨设备合并。这个商品不能用于按分钟向用户销售运营方代付的第三方语音服务。收银台和客户端均应准确描述所售权益。

## 发行方配置

1. 在 AppGallery Connect 为应用启用商户和 IAP 服务，创建月度自动续订商品（周期为一个月）。核对注册包名与 `harmony/AppScope/app.json5` 的 `bundleName`。将 AGC 的公开 Client ID 写入 `harmony/entry/src/main/module.json5` 的 `module.metadata`，例如 `{"name":"client_id","value":"你的实际ClientID"}`。在 AGC 的商品资料中填写自动续费价格、权益、服务条款和取消方式。[华为 IAP 开发准备](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V13/iap-dev-guide-V13/) · [配置应用身份](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides-V14/iap-config-app-identity-info-V14/)
2. 发行方在服务器配置本项目提供的 Go 验单服务。需要 AGC 分配的 App ID、Issuer ID、Key ID 和 EC P-256 PKCS#8 私钥。将私钥文件保存在发布工程和 Web 目录以外，仅授权服务账号读取。客户端构建只使用月度商品 ID 和 HTTPS 服务地址。
3. 在手机端启用原生订阅前，为当前构建环境准备独立的 HTTPS 域名和验单实例。项目实现了华为官方列出的中国站点 `iap.cloud.huawei.com`。收费区域须与发行方商户支持的地区一致。[站点和传输要求](https://developer.huawei.com/consumer/en/doc/harmonyos-references/iap-rest-common-statement/)

### 运行验单服务

在项目根目录使用 Go 1.22 或更新版本。在服务器绑定回环地址，通过正式域名的 TLS 反向代理公开两个接口。为服务配置超时、并发和流量限制，关闭代理请求正文记录。服务进程无需本地交易库。每次核对以华为当前有效订单为准。

```bash
go build -o /tmp/happy-iap-verifier scripts/iap/main.go
export HAPPY_HARMONY_IAP_PRODUCT_ID='实际商品ID'
export IAP_APP_ID='实际AppID' IAP_BUNDLE_NAME='实际应用包名'
export IAP_KEY_ID='实际KeyID' IAP_ISSUER='实际IssuerID'
export IAP_KEY_FILE='/发行方密钥目录/iap.p8'
export IAP_ENVIRONMENT=NORMAL IAP_LISTEN=127.0.0.1:8771
/tmp/happy-iap-verifier
```

- `GET /v1/harmony-iap/catalog` 返回商品 ID 与环境。手机会核对系统商店当前沙盒状态及商品周期，显示商店返回的本地价格。
- `POST /v1/harmony-iap/verify` 接收单个 `{"receipt":"华为返回的订阅JWS"}`。服务限制请求大小和并发，固定华为 CBG Root CA G2 证书指纹，验证三段证书链、IAP 叶证书 OID 与 ES256 签名，再核对应用、包名和环境。服务使用商户 JWT 对请求体签名，向华为查询最新状态并验证返回 JWS。签名和来源不匹配返回 422，上游失败返回 503。只有当前有效商品可提高上限。过期或撤销的旧单不享有权益。[订单验签](https://developer.huawei.com/consumer/en/doc/harmonyos-references/iap-verifying-signature/) · [商户 JWT](https://developer.huawei.com/consumer/en/doc/harmonyos-references/iap-jwt-description) · [实时订阅查询](https://developer.huawei.com/consumer/en/doc/harmonyos-references/iap-query-subscription-status/)
- 证书指纹来自华为发布的 `RootCaG2Ecdsa.cer`。如遇根证书轮换，应从华为文档核对新根、更新验单服务并复测。服务不会接受收据自带的其他根。[华为根证书](https://pki.consumer.huawei.com/ca/cer/RootCaG2Ecdsa.cer)

### 构建带商户配置的客户端

```bash
export HAPPY_HARMONY_IAP_PRODUCT_ID='实际商品ID'
export HAPPY_HARMONY_IAP_VERIFIER_ORIGIN='https://实际验单域名'
npm run package:device
```

无商户配置时不会展示原生购买按钮。有配置时，客户端调用 IAP Kit 获取商品、购买、当前有效订阅、未确认订单和管理订阅。购买返回后、恢复购买或再次进入应用时重新核对，最终确认成功才交付权益并按订单号调用 `finishPurchase`。如网络在付款后中断，可点「恢复购买」，再次查单不叠加时长。华为对同账号不同设备的购买恢复由系统商店负责。[购买及确认交付](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/iap-integrate-subscription/) · [IAP Kit 接口](https://developer.huawei.com/consumer/en/doc/harmonyos-references/iap-iap/)

已有 RevenueCat Web 购买入口仍可用于另行配置的浏览器发行渠道。使用 `HAPPY_HARMONY_REVENUECAT_WEB_KEY` 和 `HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK`。网页构建禁止同时配置两个渠道。鸿蒙发行构建和签名前检查会拦截网页收银台配置。发行到 AppGallery 的数字商品采用上面的华为商店路径。第三方平台既有订单跨渠道合并需要运营方的账号绑定和订单迁移。

## 验证

```bash
GO111MODULE=off go test ./scripts/iap
node --test tests/iap.test.mjs tests/subscription.test.mjs
npx playwright test tests/ui/iap.spec.js tests/ui/subscription.spec.js
```

本仓库的测试用临时证书和独立的模拟商店覆盖验签、查询签名、支付延迟、已撤销或过期、重放、分页、重复回调、交付失败及恢复。正式商户上线前，用独立沙盒验单实例配置 `IAP_ENVIRONMENT=SANDBOX`，在官方沙盒账号与设备测试购买、续订、重装恢复、取消、退款和网络中断重试。之后切换正式验单实例与发布签名，核实商品审核、税务和结算资料。当前交付没有连接真实商户或发起扣款。
