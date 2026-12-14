# Happy Harmony

用鸿蒙手机连接服务器上的 Happy Codex，在手机上查看开发会话、发送任务、审批工具请求和停止当前任务。应用使用 ArkUI 和随包分发的 ArkWeb 客户端，支持经典 Happy relay 和新版 Happy Agent 直连。

**0.4.3 开源发行候选版** · HarmonyOS API 12+ · MIT · 独立社区项目。已用真实 Codex 和 Antigravity 从手机界面下发任务并在服务器核对文件。Claude Code 的工具审批已通过对照测试，真实模型仍需有效的测试账号。当前真机安装使用 DevEco Studio 自动签名；鸿蒙实机验收与 AppGallery 发布仍待完成。

[本周多引擎真机验收与发布交接](docs/weekly-device-e2e.md) · [发布与签名](docs/commercial-release.md) · [项目手册](docs/project-guide.md) · [真机安装](docs/device-demo.md) · [完整功能与差距](docs/mobile-parity.md) · [验证记录](docs/validation.md) · [如何贡献](CONTRIBUTING.md)

<p>
  <img src="tests/ui/mobile-shell.spec.js-snapshots/welcome-computer-linux.png" alt="欢迎页的电脑配对入口" width="210">
  <img src="tests/ui/classic-navigation.spec.js-snapshots/classic-mobile-approval-linux.png" alt="手机会话中的工具审批" width="210">
  <img src="tests/ui/agent-messaging.spec.js-snapshots/channel-390-linux.png" alt="团队频道的消息与提及" width="210">
</p>

以上为随仓库维护的手机视口 Chromium 截图，使用测试数据。

## 安装与首次连接

1. 下载本仓库的源码，或解压发行方提供的 `happy-harmony-device-project.zip`。以下命令均从包含 `package.json` 的工程根目录执行。从 [真机安装指南](docs/device-demo.md) 选择安装方式。USB 调试可用 DevEco Studio 自动签名并安装。邀请测试分发需要华为为 `org.happyharmony.demo` 签发的发布证书和 Profile，见[发布步骤](docs/resume-release-setup.md)。
2. 在开发服务器上准备已登录的 Codex CLI 和 Happy CLI。已验证的 Happy 版本为 1.1.9 和 1.2.8。首次安装 Happy 可执行 `npm install -g happy@1.2.8`。在服务器的 Happy Harmony 工程根目录执行

   ```bash
   ./scripts/start-codex.sh /你的开发目录
   ```

   将最后一个参数换成 Codex 应该读写的实际目录。该脚本运行 `happy codex`，使用单独的 Happy 登录目录，复用服务器已有的 Codex 登录。首次选择 **1. Mobile App**，保持二维码所在终端运行。
3. 打开手机应用，点欢迎页的「扫描服务器二维码」，对准终端中的码。需要查看服务器操作说明时，可进入「我的电脑 → 配对我的电脑」。手机和 CLI 使用同一个 Happy relay。自建服务请在扫描前填好地址。
4. 点击带有目标目录的在线会话，发送开发任务。工具需要审批时，在会话里查看参数并允许或拒绝。以后在服务器运行同一条命令即可复用配对。

想继续已有 Happy 账户的会话，可在客户端选择账户关联或用恢复密钥登录，然后在服务器原来的 Happy 环境中运行 `happy codex`。单独的登录目录适用于希望从这部手机开始配对的用户。

## 手机端功能

与本机 `happy codex` 连用时，可以在手机上管理机器和会话、选择模型与权限、查看工作目录、搜索和编辑文本文件、查看 Git 差异、发送加密图片、处理审批和使用实时语音。底部「收件箱」显示账户动态。「设置 → 账户与工具」可访问资料、设置、好友和加密文稿。

新版 Happy Agent 使用独立入口「Happy Agent」，可从欢迎页右上角的帮助或已登录后的设置进入。支持识别 Tailcat 和 HTTPS 配对码，并与桌面对照表情。配对后可查看项目、创建任务、收发消息、处理提问，以及操作文稿、待办、日历和 Vault。手机显示的内容取决于该 Agent 提供的模块和权限。

页面与操作路径按固定版本的官方 iOS 和 Android 客户端核对，附上游截图及本版适配差异。[手机界面对照](docs/ui-parity.md) · [手机端功能对照](docs/mobile-parity.md)

## 开发与验证

在 Linux 开发环境准备 Node.js 22、npm、Git、ripgrep 和 Python 3.9 或以上版本。首次安装依赖和 Chromium 需要联网。Web 预览、单元测试及默认浏览器测试都使用项目内代码或本地测试数据。

```bash
npm ci
npm run check
npx playwright install --with-deps chromium
PORT=5174 npm run test:ui:offline
```

编译鸿蒙安装包还需要华为 Linux Command Line Tools、JDK 17、libGL 和 flock。准备好工具后运行以下命令。[工具链与真机调试](docs/device-demo.md)

```bash
npm run package:device
python3 scripts/package-device.py --verify artifacts/happy-harmony-device-project.zip
```

浏览器预览使用 `npm run dev`。真机工程位于 `harmony/`。协议代码位于 `client/src/`，本地构建会把所需资源写入 `harmony/entry/src/main/resources/rawfile/`。

要复验真实引擎，请使用专用测试 VM 或系统用户、独立 Happy 账户和独立模型配额。准备 Happy CLI、tmux 和有效的测试账号后，以下命令会实际调用 Codex，在临时工作目录检查写入的文件。Claude Code、Antigravity 和从手机远程创建会话的步骤见[多引擎验收单](docs/weekly-device-e2e.md)。

```bash
PORT=5174 HH_TERMINAL_LIVE=1 npx playwright test tests/ui/terminal-live.spec.js
```

[安装与连接](docs/device-demo.md) · [验证记录](docs/validation.md) · [协议设计](docs/architecture.md) · [第三方许可](THIRD_PARTY_NOTICES.md)

## 开源协作与发行

欢迎通过 Issue 提交设备兼容性反馈或功能建议，通过 Pull Request 贡献代码、文档和翻译。涉及凭据或账户数据的问题请使用私密报告入口。[贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md)

核心开发功能可免费使用。独立维护者可按需要配置推送、商户或发行签名。项目使用 MIT 许可证，随包资源保留各自的署名与许可。[发行步骤](docs/commercial-release.md) · [许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
