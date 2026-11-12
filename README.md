# Happy Harmony Demo

面向 HarmonyOS 的非官方 Happy 客户端实验项目。复用已有 Happy relay 后端和电脑上的 Happy CLI，不修改服务端。

当前版本为 **ArkUI 外壳 + 随包内置的 ArkWeb 客户端**，不是完整 ArkUI 原生重写。先验证协议和使用流程，再替换原生页面。与 Happy 官方、华为均无隶属或背书关系。

## 先跑起来

### 电脑浏览器预览

```bash
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173`，选择 **先体验离线演示**。演示不连接后端、不执行命令，回复明确标为模拟。

如果项目在远程机器上，可从自己的电脑建立转发：

```bash
ssh -N -L 5173:127.0.0.1:5173 ubuntu@你的服务器
```

### HarmonyOS 真机

1. `npm ci && npm run build`，将本地网页和所有运行依赖打包到 `harmony/entry/src/main/resources/rawfile/`。仓库已经包含首次生成的资源，无需运行时从 CDN 下载脚本。
2. 用 **DevEco Studio 打开 `harmony/` 目录**。工程采用 Stage 模型，最低/目标 SDK 配置为 `5.0.0(12)`，构建模型版本 `5.0.0`；按本机安装情况下载对应 SDK，或在 IDE 中调整兼容配置。
3. 同步工程，连接鸿蒙手机，在 Signing Configs 中配置自己的调试签名，再运行 `entry`。不要提交证书、私钥或 `local.properties`。
4. 首先运行离线演示，检查页面、本地资源和输入法，再测试真实后端。

**当前服务器未安装 DevEco Studio、HarmonyOS SDK、ohpm 或 hvigor。本项目尚未通过鸿蒙编译、签名和真机验收，没有生成可安装 HAP。** 构建 wrapper 和本机 SDK 路径由 DevEco Studio 配置，不包含虚假的安装包。

## 连接真实 Happy

需要电脑上已有 Happy CLI，且与手机选择同一个 Happy relay 服务。首版不是新 Happy Agent 的直连/SSO 客户端。

1. 在 Demo 填写与你现有 Happy 一致的后端根地址。默认地址来自 Happy CLI 的公开配置，可能随上游迁移改变。
2. 选择“用现有 Happy 扫码登录”。Demo 显示账户关联二维码，用另一台已经登录 Happy 的设备从关联设备入口扫描。二维码五分钟后失效。
3. 如果没有第二台设备，可在本机 UI 输入 Happy 的账户恢复密钥。支持原始 32 字节 base64url 和分组 base32。**不要把恢复密钥发到聊天里。**
4. 在电脑上运行 `happy codex` 或 `happy claude`，在 Demo 刷新会话、选择在线会话，再发送一条测试消息。
5. 新关联电脑可在终端运行 `happy auth login`，将其二维码里的 `happy://terminal?…` 链接粘贴到 Demo 的“关联电脑终端”入口。支持终端 v1/v2 回包；不接受新 Agent 的配对链接。

密钥、令牌、历史消息和失败重试记录只保留在内存。退出、页面离开或应用进程结束后需要重新登录。未接入系统安全存储和后台推送，切到后台不保证持续同步。

## 已实现

- 独立 HarmonyOS 工程、启动页、应用图标、INTERNET 权限。
- 内置页面与浏览器预览共用同一份客户端，响应式手机/平板布局。
- 账户关联二维码、Ed25519 挑战登录、原 CLI 终端配对。
- 内容密钥派生与 NaCl box 解包；AES-256-GCM 会话数据，兼容旧 secretbox 会话。
- 会话列表、消息分页读取、未知消息事件原始 JSON 展示。
- Socket.IO 更新触发重新同步，并在前台每五秒补充同步。
- 加密发送；失败时保留同一个 `localId`，手动重试，避免重复投递。
- 现有会话的权限允许/拒绝和停止 RPC。
- 安全随机数优先使用浏览器 CSPRNG，在 ArkWeb 中可回退到鸿蒙 CryptoArchitectureKit。

## 当前边界

- 不创建/恢复电脑端会话；先在电脑启动。离线会话禁止发送。
- 新 Happy Agent 直连中继、SSO、模型/权限模式选择、附件、语音、推送、后台保活、持久化待发队列尚未实现。
- 历史以可读文本为主，工具事件暂以原始 JSON 展示，不是完整终端镜像。
- ArkWeb 的 rawfile origin、服务端 CORS、输入法、安全随机数桥接和切后台恢复仍需真机确认。自建服务可能需要放行本地页面 origin；本 Demo 不绕过 TLS 或关闭 Web 安全检查。
- 真实用户账户和线上 Happy 服务尚未联调；模拟服务通过不等于线上兼容性验证。

## 验证

```bash
npm run check      # 协议/加密测试 + 页面打包
npm run test:ui    # 桌面/手机浏览器交互、离线演示、无意外网络连接
```

浏览器测试需要 `npx playwright install chromium`。加密测试使用 Node/OpenSSL 独立校验 Ed25519、HMAC 派生和 AES-GCM；本地模拟 Happy 服务验证账户关联、终端配对、Socket.IO、会话读写、同编号重试及权限 RPC。测试不读取个人 Happy 凭据，不向公共后端或 QQ 发消息。

## 目录

```text
client/                 客户端 UI 与协议逻辑
harmony/                可在 DevEco Studio 中打开的工程
scripts/                本地资源打包与预览服务
tests/                  协议与加密测试
 docs/                  上游来源、协议说明、浏览器验收图
```

详细设计见 [docs/architecture.md](docs/architecture.md)，上游快照见 [docs/upstream.json](docs/upstream.json)。项目采用 MIT，保留上游版权，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
