# Happy Harmony 商店提交资料

本资料包含简体中文手机和平板素材。工程中的应用名为 **Happy Harmony**，包名为 `org.happyharmony.demo`。运营者在 HarmonyOS 开发者中心打开对应应用的「应用上架 → 版本信息」，选择实际发行的设备类型和简体中文，核对后台登记名称、包名及实际软件包。

## 可直接粘贴的字段

### 一句话简介

手机扫码连接服务器上的 Codex

### 应用介绍

在开发服务器的项目目录运行 Happy CLI，打开 Happy Harmony 扫描终端二维码，就能用鸿蒙手机继续开发会话。客户端可连接 Codex、Claude Code，以及兼容 Happy CLI 上的 Antigravity。你可以发送任务、查看回复和工具参数，批准或拒绝操作，也可以浏览项目文件与 Git 差异。

应用支持经典 Happy relay 和 Happy Agent 直连。模型与开发工具在你连接的服务器上运行。真实开发需要服务器保持在线，服务器需要已配置的对应引擎登录和项目权限。欢迎页帮助菜单提供离线演示，可先了解会话与审批。

Happy Harmony 由社区独立开发，项目公开源代码。

### 新版本特性

新增 Antigravity 机器能力识别，支持从手机选择已启用的 Antigravity 新建会话。可扫码连接 Happy CLI，在手机上查看开发进度并处理工具审批。经典聊天可切换会话并恢复待确认的投递。支持团队频道的附件与加密草稿、协作文稿并发编辑，以及实时作品的样式更新。

## 审核员操作说明

首次启动可先离线阅读隐私说明，再选择「同意并使用」。打开欢迎页右上角帮助菜单，点「离线演示」，选择「开发任务 · 工具审批演示」。展开审批项可查看 git status --short 命令。点「允许」后显示 README.md 的模拟变更结果；重新启动应用并从帮助菜单再次打开离线演示，可体验「拒绝」和任务停止。发送一条文本后会看到标有「离线模拟回复」的回答。此路径无需登录。

真实开发可在运营者的专用审核环境中体验。使用后台单独提供的审核用账户时，打开「我的电脑 → 配对我的电脑 → 更多连接选项」，选择「用账户恢复密钥登录」，输入审核专用恢复密钥并点「连接账户」。若另行提供了有效的终端配对码，可直接点欢迎页「扫描服务器二维码」。自建 relay 需在更多连接选项填写审核备注中的 HTTPS 地址。进入标有测试目录的在线会话，发送「创建 review-proof.txt，内容为 HARMONY-REVIEW」。若弹出工具审批，在手机核对参数并允许，然后在文件页读取该文件，预期内容为 HARMONY-REVIEW。

## 图标、截图和审核渠道

运行 `npm run store:assets` 后，上传 `artifacts/happy-harmony-store-kit.zip` 内的图标和截图到对应素材槽位。资料包中的 `listing/` 含三个纯文本字段，`reviewer-notes.txt` 可复制给审核员；`build-info.json` 记录工程的包名、版本和构建号。用工程根目录下的以下命令复核资料包。

```sh
python3 scripts/package-store.py --verify artifacts/happy-harmony-store-kit.zip
```

只有资料包时，在解压后的根目录运行 `sha256sum -c SHA256SUMS.txt`，可逐项检查解压文件的完整性。

- 手机图标使用 `icon.png`，为 216 × 216 PNG。
- 手机竖屏截图按 `screenshots/1080x1920/` 下的文件名顺序上传，共四张 JPEG，展示欢迎页、扫码入口、会话列表和工具审批。画面来自实际客户端与内置演示数据。720 × 1280 的本机预览位于 `artifacts/store/720x1280/`，供维护者作尺寸对照。
- 平板横屏页签使用 `screenshots/1920x1280/` 的四张 JPEG。截图以平板布局独立生成，可看到双栏会话列表与聊天。
- 运营者需确认应用类别、发行地区、实际主体和允许公开的客服渠道。若审核要求远程测试账号，在后台的专用审核字段单独填写一次性测试访问安排。真实开发审核宜使用可独立操作的专用账户，避免依赖短时二维码。为此准备隔离虚拟机、测试用 Codex 登录和空仓库；在其上启动 Happy CLI 并配对专用 Happy 账户，在提交前从另一设备试用一次。仅将该账户的恢复密钥和必要的 relay 地址填入私密审核字段，审核期间保持测试会话在线，结束后停止专用运行环境。公开资料包、截图、Issue 和源代码应避开个人账户、真实项目路径及配对凭据。
- 正式提审前，使用最终签名包核对画面与商店描述。确认上游名称与图形可用于计划的对外展示，再按实际上架设备选择相应素材。

手机中文一句话简介上限为 17 个字符，应用介绍上限为 8000 个字符，中国大陆新版本特性上限为 500 个字符。本次选用手机竖屏 1080 × 1920 和平板横屏 1920 × 1280，两者均需在各自页签上传 3 至 10 张。打包脚本按这些条件校验本项目采用的格式。[华为本地化基础信息](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-intro-0000002313477961/) · [华为应用素材规格](https://developer.huawei.com/consumer/cn/doc/app/agc-help-app-visual-asset-spec-0000002277607976/)

## 运营者生成正式隐私页

在发行机设置真实的环境变量 `HAPPY_HARMONY_PUBLISHER_NAME`（运营者名称）、`HAPPY_HARMONY_PRIVACY_URL`（拟公开的 HTTPS 隐私页面）以及 `HAPPY_HARMONY_SUPPORT_URL`（实际受理请求的 HTTPS 页面或 mailto 邮箱）。准备中国大陆发行时，设置 `HAPPY_HARMONY_RELEASE_REGION=CN`，把实际获批的 APP 备案号填入 `HAPPY_HARMONY_APP_FILING_NUMBER`。核对该版本启用的语音、推送和支付服务以及个人信息处理方式。以下命令读取同一组配置。

```sh
npm run check:publisher
npm run privacy:page
```

输出为 `artifacts/store/privacy.html`。运营者审阅后将该文件部署至配置的隐私网址，使用手机在未登录状态下打开，核对主体、版本、正文、联系渠道均正确。在开发者中心填写该网址，以同一组环境变量构建并签名正式应用。发行方自有的留存政策和权利受理说明可通过 `npm run privacy:page -- --addendum <正文文件>` 写入页面。资料 ZIP 通过固定清单生成，单独生成的隐私 HTML 由运营者审阅和发布。
