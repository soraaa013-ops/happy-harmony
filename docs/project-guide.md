# Happy Harmony 项目手册

Happy Harmony 是给 HarmonyOS 用户使用的独立开源 Happy 客户端。服务器上的 Codex 拥有工作目录和开发工具，手机负责下达任务、查看改动、审批操作和接收结果。项目使用 MIT 许可证，由社区独立维护，与 Happy Engineering 和华为没有官方隶属关系。

**当前版本为 0.4.3，构建号 1000006。** 可从源码构建 Release HAP 和 App Pack，个人用户可通过 DevEco Studio 为自己的手机签名安装。服务器验收已覆盖从终端二维码到真实 Codex 写文件的链路，鸿蒙真机验收和 AppGallery 上架仍待完成。[验证记录](validation.md)

本周对 Codex、Claude Code、Antigravity 分开验收，逐项记录后端登录、扫码、模型回复和服务器文件比对。[多引擎真机验收](weekly-device-e2e.md)

## 第一次从手机开发

准备一台支持 HarmonyOS API 12 或以上的手机、一台装有 DevEco Studio 的电脑，以及一台能运行 Happy CLI、已登录 Codex 的开发服务器。电脑和开发服务器可以是不同设备。以下操作使用经典 Happy CLI 连接。

1. 在电脑上克隆项目，打开其中的 `harmony/`。连接手机，开启 USB 调试，在手机上确认授权。在 DevEco Studio 的 **File → Project Structure → Signing Configs** 中选择自动签名，然后选中手机运行 `entry`。仓库包含手机启动所需的网页资源。
2. 在开发服务器上进入 Happy Harmony 仓库根目录，运行以下命令。将最后一个参数替换为希望 Codex 读写的目录。

   ```bash
   command -v happy codex
   ./scripts/start-codex.sh /path/to/your/project
   ```

3. 首次在终端选择 **Mobile App**，保持终端运行。手机打开应用，阅读数据说明后点「扫描服务器二维码」。如果使用自建 relay，在服务器设置 `HAPPY_SERVER_URL`，并在手机的「更多连接选项」填写同一 HTTPS 地址。
4. 在手机会话列表中选择显示该开发目录的在线会话。可先发送「列出当前目录的顶层文件」。要验证写入，可让 Codex 在专用测试目录创建一个指定内容的文件，按提示审批，再到服务器核对文件。下次使用相同 Happy 登录目录即可复用配对。

脚本为手机的 Happy 登录使用独立目录，Codex 复用服务器现有登录。已有 Happy 账户的用户也可在手机客户端关联设备或恢复账户，再从原有 Happy 环境启动 `happy codex`。[安装图文路径、启动参数与排障](device-demo.md)

## 两种连接方式

| 连接 | 从哪里开始 | 数据与身份 |
| --- | --- | --- |
| 经典 Happy CLI | 服务器执行 `happy codex`，手机扫描终端二维码。适合从手机继续开发现有代码仓库。 | 手机使用账户密钥认证，会话消息和附件加密后经 relay 同步。机器上的 CLI 执行任务。 |
| Happy Agent | 手机进入「Happy Agent」，扫描相应服务器提供的配对码。HTTPS 或 Tailcat 配对时在两端核对四枚表情。 | 凭据按 Agent 或团队连接独立保存。所选 Agent 或 Cloud 服务处理相应消息、文稿和文件，能力取决于服务器版本和成员权限。 |

经典账户恢复密钥用于经典账户。迁移到另一台手机时，先确认自己正在迁移哪种连接，再使用对应的恢复或重新配对流程。[协议与密钥设计](architecture.md)

## 已实现的功能

| 场景 | 手机上的操作 | 验证与条件 |
| --- | --- | --- |
| 日常开发 | 管理机器和会话，选择模型与权限，发送任务，审批或拒绝工具请求，停止运行，搜索历史。 | 两个 Happy CLI 版本均完成真实服务器写文件。失败的投递按原编号重试，切换会话可继续工作。 |
| 文件和 Git | 浏览、搜索、编辑文本文件，查看暂存和未暂存差异，引用工作区文件，传输附件。 | 已对真实后端验证核心读写。部分 RPC、工作树和 Git 比较依赖目标机器或 Agent 提供能力。 |
| 团队通信 | 浏览、加入和创建频道，管理私聊、成员、通知、已读、提及和附件。可分段续传，下载完成时校验摘要。 | 已验证协议、失败重试、加密草稿恢复和手机布局。真实 Cloud 租户之间的投递待验。 |
| 协作文稿与工作区 | 编辑 Yjs 富文本、表格及评论，管理任务、日历、Vault，并查看监控。 | 官方 Agent 双客户端已验证并发合并、删除冲突恢复。已有共享块的无损重排尚未提供。 |
| 作品与预览 | 查看静态作品、Mermaid 图表、交互卡和实时页面。更新独立样式表可保留输入及焦点，脚本变更会重新加载。 | 官方 Agent 作品隧道已验。预览使用独立页面，支持范围见实时预览说明。 |
| 语音、通知与账户 | 使用可用的语音服务、备份和恢复经典账户、配置审批通知，按权限进入云账户与团队设置。 | WebRTC 已与真实服务建立连接，使用模拟麦克风。离线推送依赖发行方部署，真实音频路由和通知到达待真机验证。 |
| 鸿蒙交互与语言 | 系统扫码、文件选择、分享、深链、安全存储，手机和平板布局、深浅色和十种界面语言。 | UI 与固定版本的官方移动端对照。部分法律正文、维护诊断和第三方内容沿用来源语言。 |

全部功能组、上游提交、依赖的后端以及逐项实测情况记录在功能对照表中。手机截图基线来自 Chromium，设备体验另有验收清单。[功能对照](mobile-parity.md) · [UI 对照](ui-parity.md) · [实时预览](live-preview.md)

## 开发、构建与测试

在 Linux 上使用 Node.js 22、npm、Git、ripgrep 和 Python 3.9 或以上版本。从新克隆的仓库根目录执行以下命令可启动本地预览。

```bash
git clone https://github.com/soraaa013-ops/happy-harmony.git
cd happy-harmony
npm ci
npm run dev
```

在浏览器打开终端显示的本机地址。欢迎页帮助菜单中的离线演示使用测试数据，可以体验会话、工具审批和返回操作。修改代码后按需要运行以下验证。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 运行 Node 测试并重新生成随包网页资源。 |
| `npx playwright install --with-deps chromium` | 为 Linux 环境准备匹配版本的 Chromium 和系统依赖。 |
| `PORT=5174 npm run test:ui -- --workers=2` | 运行浏览器功能、交互和视觉回归。默认跳过需要真实登录或官方 Agent 可执行文件的用例。 |
| `npm run package:device` | 用华为工具链编译 Release，并在 `artifacts/` 生成未签名 HAP、App Pack 和可独立打开的 DevEco 工程 ZIP。 |
| `python3 scripts/package-device.py --verify artifacts/happy-harmony-device-project.zip` | 对照公开文件清单逐项核对工程归档。 |

鸿蒙命令行构建还需 JDK 17、华为 Command Line Tools、libGL 和 flock。真机使用设备调试签名。自行公开发行的维护者需要配置自己的发行主体、隐私和支持渠道，并取得与包名匹配的发布证书和 Profile。[华为工具链配置](device-demo.md) · [发行与签名](commercial-release.md)

**0.4.2 的验收结果**为 87 项 Node、103 项 Chromium、2 项独立 Go 验单测试通过。本机全量 Chromium 运行启用了全部联网用例和截图比对。真实 CLI 生成二维码后，测试从终端像素解码，将结果交给手机界面的扫码回调，再让真实 Codex 写入随机内容并核对。官方 Agent 的 Tailcat 配对、文稿并发与实时作品隧道也做过独立实测。复验命令、样例和外部服务条件均记录在验证文档中。[验证记录](validation.md)

## 代码在哪里

| 路径 | 维护内容 |
| --- | --- |
| `client/src/` | 经典 relay、Agent 和 Cloud 协议，账户、加密、聊天、文件、协作编辑以及手机页面逻辑。 |
| `client/`、`client/tailcat/` | 页面骨架、样式与资源，以及 Tailcat WebAssembly 客户端的 Go 源码。 |
| `harmony/AppScope/`、`harmony/entry/src/main/ets/` | 应用身份和版本、EntryAbility、ArkUI 页面、扫码、系统文件选择器、资产库及 ArkWeb 桥接。 |
| `harmony/entry/src/main/resources/rawfile/` | 随 HAP 分发的客户端资源。修改界面时编辑 `client/` 的源文件，再运行构建。 |
| `scripts/` | 本地预览、隔离 Demo、构建、签名、打包，以及可选的推送和验单服务。 |
| `tests/`、`docs/` | 协议测试、浏览器回归、真实后端夹具、截图基线、架构说明和验收记录。 |

手机上的原生桥只向随包主页提供系统能力。官方网页、静态作品和实时作品在独立页面打开。经典会话和团队频道的数据处理方式不同，涉及账户、附件、推送或语音的修改要同时核对相应的数据说明。[架构](architecture.md) · [隐私与数据操作](privacy-publishing.md)

## 真机验收和可选运营

12 月首发的发行人操作、配置模板、真机记录和中国大陆提交材料集中在[发布交接](release-week.md)。

个人使用可直接从源码签名安装并连接自有开发服务器。优先在目标手机检查冷启动、系统相机授权、扫码配对、中文输入法、审批、断线恢复和实际文件写入。媒体、系统分享、实时预览、音频路由和后台通知也需要按目标设备核验。[真机指南](device-demo.md)

独立发行方可配置后台审批推送、购买渠道及订阅验单服务。免费使用核心开发功能无需部署商户服务。商店文案、截图生成、隐私页、证书和升级签名有各自的操作说明。[审批推送](background-push.md) · [商户集成](commerce.md) · [签名与分发](resume-release-setup.md) · [商店素材](store-listing.md)

## 参与项目

普通问题和功能建议可提交 GitHub Issue。报告设备问题时请提供机型、系统版本、客户端版本、连接类型和可复现的操作。敏感安全问题通过仓库的私密渠道报告。提交修改前可按贡献指南选择相应的测试。[贡献指南](../CONTRIBUTING.md) · [问题反馈](https://github.com/soraaa013-ops/happy-harmony/issues) · [安全反馈](../SECURITY.md)

本项目采用 MIT 许可证。上游代码、字标、插画和依赖的许可与署名见第三方声明及随包许可文件。[许可证](../LICENSE) · [第三方声明](../THIRD_PARTY_NOTICES.md)
