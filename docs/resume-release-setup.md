# Happy Harmony 上架签名与商店发布

更新于 2026-12-07。

## 目标

使用 Huawei Command Line Tools 5.1 生成 AppGallery 的 Release App Pack。邀请测试可用于审核发布前的真实安装、升级和扫码验收。

## 发布材料

本工程配置的包名为 `org.happyharmony.demo`。独立发行的分支需要使用自己注册的包名，并同步调整 `harmony/AppScope/app.json5`、AGC 开发者项目及相关推送或付费服务。维护同一已发布应用时，保留原有签名身份以支持升级。

### 1. 准备签名密钥和 CSR

签名脚本从工程根目录的 `.release/` 读取材料。已有发行密钥的维护者使用原有密钥和对应的 CSR。如果是首次创建独立发行应用，可以在自己的签名机上，从工程根目录执行以下命令。按 `keytool` 提示填写实际组织名称和地区，并安全备份密钥和密码文件。

```bash
(
  set -eu
  umask 077
  mkdir -p .release
  cd .release
  for name in happy-harmony-release.p12 happy-harmony-release.csr keystore.password; do
    if [ -e "$name" ]; then echo "签名材料已存在，请使用原文件：$name" >&2; exit 1; fi
  done
  openssl rand -base64 36 > keystore.password
  keytool -genkeypair -storetype PKCS12 -alias happy_harmony_release \
    -keyalg EC -groupname secp256r1 -sigalg SHA256withECDSA -validity 3650 \
    -keystore happy-harmony-release.p12 -storepass:file keystore.password
  keytool -certreq -alias happy_harmony_release -sigalg SHA256withECDSA \
    -keystore happy-harmony-release.p12 -storepass:file keystore.password \
    -file happy-harmony-release.csr
)
```

向华为提交 `.release/happy-harmony-release.csr`。私钥和密码留在签名机。

### 2. 申请发布证书

1. 登录 [HarmonyOS 开发者中心](https://developer.huawei.com/consumer/cn/)。
2. 进入“开发者管理 → ID、证书和 Profile → 证书”。
3. 点击“新增证书”。
4. 证书名称填写 `Happy Harmony Release`。
5. 证书类型选择“发布证书”。
6. CSR 选择刚下载的 `happy-harmony-release.csr`。
7. 提交后下载生成的 `.cer` 文件。

官方说明：[申请发布证书](https://developer.huawei.com/consumer/cn/doc/app/agc-help-add-releasecert-0000001946273961/)。

### 3. 申请发布 Profile

1. 进入“开发者管理 → ID、证书和 Profile → Profile”。
2. 点击“添加”。
3. 应用名称选择包名为 `org.happyharmony.demo` 的正确应用。
4. Profile 名称填写 `Happy Harmony Release`。
5. 类型选择“发布”。
6. 证书选择上一步创建的 `Happy Harmony Release`。
7. 本应用使用系统扫码页，无额外受限 ACL 申请。
8. 添加后下载生成的 `.p7b` 文件。

官方说明：[申请发布 Profile](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-profile-0000002248341090/)。

### 4. 将证书和 Profile 放回签名机

把华为下载的发布证书（`.cer`）及 Profile（`.p7b`）复制到签名机上的工程 `.release/` 目录，各保留一份。核对二者与上一步 CSR、AGC 应用、签发渠道一致。目录示例

```text
.release/happy-harmony-release.p12
.release/happy-harmony-release.csr
.release/keystore.password
.release/HappyHarmonyRelease.cer
.release/HappyHarmonyRelease.p7b
```

### 5. 生成发行包

本机签名流程使用 Linux、Python 3.9 或更高版本、OpenSSL 3、JDK 的 keytool 和华为命令行工具。中国大陆发行时，将[配置样本](publisher.env.example)复制到签名机的 `.release/publisher.env`，填写实际运营者全称、已公开的隐私政策地址、用户支持渠道及获批的 APP 备案编号，地区保留 `CN`。确认文件由本人维护后，在同一个终端加载配置并签名。

```bash
set -a
. ./.release/publisher.env
set +a
npm ci
npm run check:public-pages
npm run sign:release -- --check
npm run sign:release
```

第一项签名命令仅核对发行配置、签名材料、Profile 的签名链和 AppGallery 签发者、包名、`app_gallery` 分发类型、有效期以及证书与私钥的匹配关系。第二项命令重建应用，在独立临时目录内签名并调用华为 SDK 验签，核对签名前后 entry HAP、嵌入的 Profile 和证书。只有命令成功并打印当次 SHA-256 后，才使用当次产物 `artifacts/happy-harmony-release-signed.app`。失败会保留先前已成功生成的文件。

为内部邀请测试签名可执行 `npm run sign:release -- --channel invitation`，生成 `artifacts/happy-harmony-invitation-signed.app`。邀请测试也需要有效的 AppGallery 证书和 Profile。USB 真机调试另用设备绑定的调试签名。[华为签名与发布](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/ide-publish-app/) · [真机安装](device-demo.md)

DevEco Studio 26.0.0 及以上还支持开发者登录 AppGallery Connect，通过 IDE 上传时使用云托管证书重新签名。运营方可以在该环境选择此发布路径。当前服务器使用前述本地签名流程。[华为版本与签名说明](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/ide-publish-app/)

### 6. 建立测试或商店发布版本

1. 在 AppGallery Connect 选择包名 `org.happyharmony.demo`，核对版本名和版本号。升级版本的 versionCode 应高于该应用此前提交的版本。
2. 邀请测试时创建测试版本，上传已签名的测试 App Pack，填写说明、受邀用户和有效期。通过华为分发链接安装，再按[真机步骤](device-demo.md)验证扫码、真实 Codex 写文件、前后台切换和升级后账户保留。
3. 正式发布时，在对应的应用分发页面提交已签名的商店 App Pack。填写实际主体、商店名称、说明、图标、实机截图、支持与隐私地址，以及 AppGallery Connect 针对目标地区和功能要求的资料。启用了账号或付费服务时，按审核页面要求提供可使用的测试条件。
4. 以 AppGallery Connect 的审核和分发状态为准。保存本次提交的 versionCode、APP 文件的 SHA-256 和真机型号/系统版本，便于核对后续更新。[华为发行包与提交准备](https://developer.huawei.com/consumer/en/doc/app/agc-help-release-app-prepare-0000002306311921/)

Profile 签发者校验使用随工程提供的 Huawei CBG Root CA G2 公钥证书和 HOS Profile Management 服务身份。该根证书的 DER SHA-256 为 `df21a3c09f7954579305f85c64f80cad86f79853ee3a887c1dec95d218df3a37`。如果新的合法 Profile 签发者或根发生轮换，运营方可把从华为独立渠道核实的 **Profile 签发者叶证书** PEM 路径设置为 `HAPPY_HARMONY_AGC_PROFILE_SIGNER_PEM`。脚本要求签名确实使用该证书，并打印其 SHA-256，便于与核准记录逐次比对。不能把此次待验 Profile 自带的证书直接设为信任锚。[华为公开根证书](https://pki.consumer.huawei.com/ca/cer/RootCaG2Ecdsa.cer) · [Profile 签发链示例](https://developer.huawei.com/consumer/cn/blog/topic/03179581745484037)

### 本地工程导出

`npm run package:device` 生成未签名的 APP、HAP 和 DevEco 工程 ZIP。构建对照 `scripts/device-project-files.txt` 核对 App Pack 的包名、版本、Release 模式、模块、运行时资源和归档 CRC。源工程 ZIP 仅纳入清单逐项列出的输入，统一时间戳、权限和顺序。同一组文件使用相同 Python/zlib 环境重复导出，可比对 SHA-256。新增随包资源或源码时同步更新此清单。

签名密钥、开发者账号会话及商户服务凭据应保存在工程导出范围之外。真实发行证书和 Profile 的缺失会阻止本机签名。AGC 审核、审核材料和真实设备验证另行在运营方环境完成。
