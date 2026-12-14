# 在自己的鸿蒙手机运行 Happy Harmony

手机通过 Happy relay 访问服务器上的 Happy CLI 和 Codex。服务器只需要出站网络连接。

本版覆盖经典 Happy CLI 和新版 Happy Agent。各项功能的实测结果和剩余差距见[功能对照](mobile-parity.md)。

使用 Claude Code、Antigravity 或从手机切换引擎时，按本周逐引擎核对。[多引擎真机验收与发布交接](weekly-device-e2e.md)

## 安装到手机

工程兼容 HarmonyOS API 12 及以上。用 USB 安装时，准备一台安装 DevEco Studio 的电脑、USB 数据线和华为开发者账号。

1. 在电脑上解压发行方提供的 `happy-harmony-device-project.zip`，用 DevEco Studio 打开其中的 `harmony/`。也可以从仓库下载源码，其中包含同一套客户端资源。ZIP 根目录包含客户端源码、许可证、服务器启动脚本和测试。
2. 手机开启开发者选项和 USB 调试，用数据线连接电脑，在手机上确认调试授权。
3. 在 DevEco Studio 的 **File → Project Structure → Signing Configs** 登录华为开发者账号，选择自动签名，并选中你的设备。
4. 选择 `entry` 和这台手机，点击 **Run**。IDE 会为这台设备签名、安装并启动应用。

[DevEco Studio 下载](https://developer.huawei.com/consumer/cn/download/) · [自动调试签名](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/ide-signing-auto/)

发行方通过 AppGallery 邀请测试分发时，在手机上按收到的华为测试邀请链接安装。公开源码包含工程和编译资源，发布凭据由各自的发行方持有。[发布与邀请测试操作](resume-release-setup.md)

## 手机扫描服务器终端

开发服务器需要已登录的 Codex CLI，以及可从终端运行的 Happy CLI。可用 `command -v happy codex` 检查两条命令。在服务器解压项目或获取仓库源码后，进入含 `package.json` 的根目录，将以下命令的参数换成实际开发目录。

```bash
./scripts/start-codex.sh /你的开发目录
```

首次运行选择 **1. Mobile App**。手机首次打开 Happy Harmony 时，可先离线阅读数据处理说明；同意后，点欢迎页的「扫描服务器二维码」对准终端，也可以从「我的电脑 → 配对我的电脑」进入。若使用自建 relay，启动脚本前设置 `HAPPY_SERVER_URL` 为该服务的 HTTPS 地址。在手机的「配对我的电脑 → 更多连接选项」填写同一地址，再返回扫码。终端会继续启动 Codex。手机上选择显示对应目录的在线会话，发送一项任务，例如「列出当前目录的顶层文件」。需要批准工具调用时，查看工具和参数后在手机上操作。服务器终端须保持运行，可放在 tmux 中。

脚本把终端登录保存在 `~/.local/state/happy-harmony`（设置 XDG_STATE_HOME 时跟随其位置）。下次可在另一个开发目录运行同一脚本，配对过的手机能看到新会话。使用自己的 Happy CLI 环境时也可以直接运行 `happy codex`。已登录的 CLI 会直接启动会话，需要在手机上登录同一账户才能看到它。

如果手机相机不可用，可在应用的手动连接入口粘贴服务器二维码下方的 `happy://terminal?…` 链接。显示过期或已处理时，先看服务器终端是否已经完成授权；需要重新发起时在尚未登录的终端重启命令。

## 验收更多功能

1. 在「会话」点新建图标，进入「机器与新会话」并选择服务器，从手机选择一个临时开发目录并新建 Codex 会话。
2. 在会话里给 Codex 一个小任务，打开文件面板核对修改和 Git 差异。再试一次手机端文件编辑与保存。
3. 从输入框添加一张测试图片，尝试标注或裁剪后发送。重开应用，核对会话、草稿和账号。
4. 经典网页端的其他入口在「Happy 官方网页版」。首次可选 Login with mobile app，用已登录的另一台设备关联。
5. 接收进程结束后的经典审批通知，请按[后台推送](background-push.md)配置华为项目和投递服务。
6. 若使用新版 Happy Agent，从欢迎页的帮助或「设置 → Happy Agent」打开直连入口扫描其手机配对二维码。核对四枚表情，再在两端确认。经典 CLI 的终端二维码走首页的「配对我的电脑 → 扫描服务器二维码」。

## 服务器 SDK 与重复构建

Linux x64 复验使用 Huawei Command Line Tools `5.1.0.840`，其中包含 Hvigor `5.18.5`、ohpm `5.1.3` 和 SDK `5.1.0.125 / API 18`。应用的兼容版本和目标版本均为 API 12。

1. 安装 Node.js 22、npm、Python 3.9 或以上版本、OpenJDK 17、libGL、util-linux（提供 `flock`）和 GNU coreutils。下载并解压下述华为工具包。
2. 将 `HARMONY_TOOLS_DIR` 设为解压后同时含 `bin/hvigorw`、`sdk/` 和 `tool/node/` 的目录。默认位置为 `$HOME/.local/share/harmony-sdk/command-line-tools`。把 JDK 17 的 `javac` 放入 PATH，或用 `JAVA_HOME` 指定其安装目录。
3. 在工程根目录运行

```bash
npm ci
npm run package:device
python3 scripts/package-device.py --verify artifacts/happy-harmony-device-project.zip
```

产物位于 `artifacts/`。其中 `happy-harmony-unsigned.app` 是待签名的 App Pack，`happy-harmony-unsigned.hap` 是其中的安装模块，`happy-harmony-device-project.zip` 是可供 DevEco 自动调试签名的完整工程。校验命令逐项对比源文件和 ZIP 内对应内容，检查许可、资源、导出权限及清单。已有依赖和工具链时，工程包的导出与校验可离线单独运行

```bash
python3 scripts/package-device.py
python3 scripts/package-device.py --verify artifacts/happy-harmony-device-project.zip
```

SDK 来源：[华为官方镜像](https://repo.huaweicloud.com/harmonyos/ohpm/5.1.0/)。下载文件 `commandline-tools-linux-x64-5.1.0.840.zip` 校验值：

```text
1dcefa4741dc289277560b2802040e0c45b433898d8db453d711d5376e0478f1
```

与同目录官方 `.sha256` 文件一致。重装可下载该文件并核对 SHA-256，再解压到工具目录；安装 JDK 17 和 libGL。官方说明：[Linux 命令行构建](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V13/ide-command-line-building-app-V13/)。

在 Linux 终端加载工具环境。准备好与设备绑定的调试签名 HAP 并连接手机后，可以执行

```bash
source scripts/harmony-env.sh
hdc list targets
hdc -t YOUR_DEVICE_ID install -r /path/to/entry-default-signed.hap
hdc -t YOUR_DEVICE_ID shell aa start -a EntryAbility -b org.happyharmony.demo
```

用 `hdc list targets` 确认已授权的目标设备。

## 验证命令与常见问题

```bash
npm run check
npx playwright install --with-deps chromium
PORT=5174 npm run test:ui
# 可选线上测试，先启动独立 Demo，会实际调用 Codex：
PORT=5174 HH_LIVE=1 npx playwright test tests/ui/live.spec.js
```

- 看不到会话：检查启动脚本的终端是否已通过授权，并确认手机和 CLI 使用同一后端和账户。
- 仅显示离线模拟：退出，选择真实连接入口。
- 未收到回复：查看启动 Codex 的终端与手机审批区域，确认 Codex 登录仍有效。
- 无法安装：区分签名/设备 UDID/Profile 错误与系统 API 不兼容；未签名包不是最终安装包。
- 页面网络失败：记录手机上的错误文本。服务端目前允许 CORS，但 rawfile origin 和 ArkWeb 行为仍须真机验证，不关闭 TLS 或 Web 安全检查来绕过。
