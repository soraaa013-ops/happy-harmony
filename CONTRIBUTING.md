# 参与 Happy Harmony

欢迎提交鸿蒙真机反馈、Happy 协议兼容性修复、界面改进和翻译。开始前可以在 GitHub Issues 中查找相同问题，或查看当前版本的功能对照和已验证范围。[Issues](https://github.com/soraaa013-ops/happy-harmony/issues) · [手机端功能对照](docs/mobile-parity.md) · [验证记录](docs/validation.md)

## 本地开发

准备 Node.js 22、npm、Git、ripgrep 和 Python 3.9 或以上版本，在项目根目录执行以下命令。

```bash
npm ci
npm run dev
```

打开终端显示的本机地址，从欢迎页进入帮助菜单中的离线演示。网页逻辑和页面资源在 `client/`，主要 ArkTS 代码在 `harmony/entry/src/main/ets/`。修改网页后运行 `npm run build`，把对应的随包资源一并提交。增加需要随 DevEco 工程分发的文件时，把相对路径加入 `scripts/device-project-files.txt`。[架构说明](docs/architecture.md) · [原生工程与工具链](docs/device-demo.md)

## 复现和测试

```bash
npm run check
npx playwright install --with-deps chromium
PORT=5174 npm run test:ui -- --workers=2
```

默认浏览器测试会启动单独的本机服务。真机扫码、真实 Codex、联网语音和官方 Agent 的验证条件见项目验证记录。涉及 Go 订单校验服务时，可在项目根目录用 Go 运行 `GO111MODULE=off go test ./scripts/iap`。[验证记录与联网测试命令](docs/validation.md)

GitHub CI 在 Linux 上运行 Node 测试、重建 ArkWeb 资源、检查提交的资源是否同步、测试 Go 验单服务、生成并校验 DevEco 工程 ZIP，再运行 Chromium 交互测试。CI 使用 `--ignore-snapshots`，避免托管机器的字体影响像素比较。改动布局时请在本地运行上面的浏览器命令，查看截图差异，并在 PR 中附上对应的界面。涉及原生权限、系统扫码或安装时，请注明鸿蒙版本、机型和实测结果。[手机界面对照](docs/ui-parity.md)

## 提交反馈与改动

- 报告问题时说明客户端版本、连接方式（经典 relay、HTTPS Agent 或 Tailcat）、复现步骤、预期和实际结果。请先遮盖截图和日志里的配对二维码、恢复密钥、令牌及项目私有内容。
- 协议兼容性改动请注明使用的 Happy CLI 或 Agent 版本。能用本地夹具复现时，添加一个覆盖该问题的回归用例。
- 从你的 fork 新建分支，向 `main` 提交 pull request。说明影响的用户流程、执行过的测试和仍需验证的设备行为。
- 引入第三方代码、素材或字体时，请保留原始授权，标明来源及版本，并补充项目的第三方声明。[项目许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
