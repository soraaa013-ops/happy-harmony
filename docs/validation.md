# 验证记录

## 0.4.3 多引擎发行候选（2026-12-14）

版本 0.4.3，构建号 1000006。表中「手机界面」指 Chromium 手机视口，二维码从真实终端图案解码后送入与华为 Scan Kit 相同的接口。物理摄像头和 ArkWeb 在真机单独签收。[个人实机验收单](weekly-device-e2e.md)

| 服务器验证 | 结果和证据 |
| --- | --- |
| Happy → Codex | **真实模型通过**。扫码后选择隔离目录，手机下发带随机标记的任务，服务器生成 proof.txt，手机收到完成回复。 |
| Happy → Antigravity | **真实模型通过**。公开 happy@1.2.8、Node 24.24.0、agy 1.5.30。手机扫码后收到随机拼接挑战的正确回复；从手机选择机器公布的 Antigravity，在第二个测试目录远程启动会话，核对写出的文件和回复。使用默认权限。 |
| Happy → Claude Code | **生产模型受账号授权阻塞**。Happy 1.1.9、Claude Code 2.1.318 完成扫码、上线和任务投递，手机显示 HTTP 401、令牌已撤销。独立对照使用真实 Claude 执行器和本地固定 Messages 响应，手机单次批准 Write 后写出 37 字节（UUID 加换行），并收到完成回复。生产模型需在测试账号授权后复验。 |
| Gemini、OpenClaw、通用 ACP | Gemini 完成配对、建立会话并投递；实际环境返回找不到 gemini 程序，模型未回复。OpenClaw 完成配对后报告缺少网关，未建立引擎会话。通用 ACP 与确定性参考程序完成配对、任务和回复，验证了协议。 |
| Happy Agent、语音和作品 | 官方预览版 v2026.12.1-preview.1 实测工作区、发现、已读、预览隧道 CSS/JS、Tailcat 扫码双边确认和任务读回。真实 WebRTC 服务使用模拟麦克风完成通话。手机音频、系统扫码与后台恢复待实测。 |
| 依赖与签名 | 当日 npm 审计返回 0 项已知漏洞。本地发布预检报告缺运营者、隐私网址、支持渠道、大陆备案号和正式证书/Profile。USB 调试可用 DevEco 自动签名；公开分发需填写正式信息并取得审核结果。 |

前段运行的 103 项基线浏览器测试全部通过，其中包含真实服务。新增的多引擎专项与基线有交集，分别记录结果。

### 隔离复验

最后一轮在独立 Linux 网络命名空间内执行。只启用回环网卡，无默认路由，测试进程使用临时 HOME 和空的认证环境。只读入已安装工具、浏览器和项目依赖，华为 SDK 使用其工具缓存。此轮没有连接日常 Happy relay、daemon 或模型账号。

| 项目 | 结果 |
| --- | --- |
| Node 与浏览器 | 88/88 项 Node、100/100 项离线 Chromium 全部通过。Chromium 含截图比对；六项有真实服务依赖的用例从该命令中排除。另行验证了真实本地 Agent。 |
| Go | 2 项 IAP 验单、2 项 Tailcat 预览测试全部通过。 |
| 真实本地 Agent | 两个浏览器直连预览版 Agent，通过文稿并发、待办、Vault、日历、监控和附件用例。另通过发现、已读、作品 CSS 热更新、脚本刷新和 Go CONNECT。此前的 Tailcat 扫码、真实中继和模型记录见上表。 |
| 发现并修复 | 系统报告无互联网时，局域网 Agent 仍可能可达。修复了此时文稿停止自动同步的问题，双端实测通过。频道消息展开操作时移除了空详情显示的 `null`，并修正未读测试过早读取异步结果的问题。 |
| 鸿蒙 Release 构建 | 编译 0.4.3（1000006），校验 App Pack 及内置 HAP。此轮未签名 APP 的 SHA-256 为 `7ad5a389e305ecd74530bd26658aeb42f4f566a10f26803cc5c9d433caf0f015`，HAP 为 `ecadab812bc4b6015d190152d608519eb6938c488822b5377d9c7086eda5371d`。真机调试签名及最终商店签名会改变文件摘要。 |
| 换机与送审资料 | 生成 DevEco 源工程 ZIP，逐项比对 333 个条目；商店素材 ZIP 的 16 个条目通过校验，包括文案、图标及手机和平板各四张截图。 |

从 GitHub 匿名拉取实现提交 `0887bc3` 后，用该副本再次逐项核对了交付工程 ZIP。在仅回环的网络中，给新副本设置合成发行资料，执行 `npm run build:store` 和 `npm run privacy:page`。从生成的 APP 内读取 HAP 和随包页面，验证运营者、备案查询、同意后进入扫码入口、重开后保留同意。合成发行包只用于测试。该实现提交的公开流水线也全部通过。[GitHub CI 记录](https://github.com/soraaa013-ops/happy-harmony/actions/runs/49237576086)

在新电脑上安装、用系统摄像头扫码、验证手机网络与权限，以及普通账号从应用市场下载安装，均在[最终真机签收单](weekly-device-e2e.md)逐项记录。需要再次调用真实模型时，请使用独立测试账号与配额。[复验命令及发行步骤](commercial-release.md)

## 0.4.2 真机验收与上架候选

2026-12-07 在 Linux 完成 **87 项 Node、103 项 Chromium 和 2 项 Go 验单测试**。整套 Chromium 包含联网用例和本机截图比对，零跳过；npm 公共仓库审计报告 0 项已知漏洞。包名为 `org.happyharmony.demo`，版本 0.4.2，构建号 1000005。

| 场景 | 本轮检查结果 |
| --- | --- |
| 从手机发起开发 | 真实 Happy CLI 在终端绘出二维码，测试程序从像素解码后将结果交给扫码接口。390 像素手机视口连接真实 relay，选中实验目录，将开发任务交给 Codex，在服务器文件系统核对文件内容，并在手机界面看到完成回复。 |
| 系统扫码返回 | 对实际 ArkTS 请求状态做了时钟测试。扫描页迟到、一直没有回调、网页通知丢失、超时重试及旧结果隔离均有回归。扫码通知只传操作编号，结果按编号读取并清除。物理镜头、系统权限以及真实 ArkWeb 的切换留给真机验收。 |
| 模型输出与分享 | 按真实协议区别模型回复、用户文本、工具结果和状态，并检查混合消息。模型回复旁显示「AI 生成」，系统分享文本带来源，复制保留原文。模型归属、窄屏多语言、系统分享接口和截图经过回归。 |
| Agent、通话与工作区 | 真实预览版 Agent 完成文档、待办、Vault、日历、监控和附件操作。校验官方作品隧道的 CSS 局部更新、脚本变更刷新及 Go CONNECT。真实 WebRTC 服务使用模拟麦克风完成通话、静音和挂断。 |
| 正式构建流程 | 华为命令行工具编译 Release HAP 和 APP。另在隔离副本使用合成运营资料运行 `npm run build:store`。直接从生成的 APP 读取 HAP 并载入页面，核对运营主体、隐私和支持网址、备案号、工信部链接、隐私选择和欢迎页。合成版本只用于测试。 |
| 商店资料 | 可复现的商店 ZIP 包含 16 项：简中商店字段、审核说明、图标、4 张手机竖屏截图、4 张平板横屏截图及版本和摘要信息。归档按允许的文件名、字节和截图尺寸校验。 |

本机 CSR 已校验，公钥与本机签名密钥匹配；正式发行预检显示缺少实际运营主体、隐私网址、支持渠道和大陆备案号。本机尚无华为签发的发布证书或 Profile，HDC 未发现鸿蒙设备。真机测试结果、正式签名或云签名、公开商店链接均待发行人办理或填写。[12 月发布交接](release-week.md) · [真机验收记录](device-acceptance.md) · [功能差距](mobile-parity.md)

## 0.4.1 开源发行候选验证

2026-12-07 在 Linux 上通过 82 项 Node 测试、100 项 Chromium 测试（启用全部联网用例，零跳过）和 2 项独立 Go 验单测试。npm 公共仓库审计返回 0 项已知依赖漏洞。

本轮采用 Happy 主分支 `9c627dd71e3499f0faad3bb984a7581beef4e2d5` 对照移动端，包名 `org.happyharmony.demo`，版本号 0.4.1，构建号 1000004。[官方频道改动](https://github.com/slopus/happy/commit/9c627dd71e3499f0faad3bb984a7581beef4e2d5)

| 使用场景 | 在服务器上验证的结果 |
| --- | --- |
| 扫码开发 | Happy CLI 1.1.9 及独立安装的 1.2.8 均生成真实终端二维码。Chromium 从欢迎页打开扫描入口，使用从终端像素解码的内容授权，连接真实 relay 并向 Codex 发送任务。在隔离开发目录逐字核对写入的随机内容。鸿蒙相机回调由测试注入。 |
| 经典消息可靠性 | 模拟延迟和断线，让两个会话并行发送。重启从最近 100 条以外识别原密文，重复文本不误确认；图片上传期间可切换会话，上传完成后的部分回执重试可复用原附件。 |
| 团队频道与私聊 | 对照官方协议，在带身份的测试后端上传纯附件、恢复中断的分段、按原编号重试，加密恢复未发送草稿，文件引用失效时重新授权。下载按段验长度及 SHA-256，再提交目标文件。测试包含空文件、部分写入、损坏、取消、大小限制和 390 像素频道截图。 |
| 文稿并发 | 两个客户端直连官方预览版 Agent，同段并行修改保持合并，选区随远端插入移动。提交回执丢失时相同变更编号只产生一个版本，保存期间远端删块时，本地文字可恢复到新块。 |
| 私网配对 | 用随包 Tailcat WASM 从扫码入口连接隔离的官方 Agent 预览版，两端四枚表情一致。确认后，手机界面通过认证 API 读回本轮专门新建的任务。 |
| 在线作品 | 官方 Agent 的作品 WebSocket 隧道传回更新的 CSS，Chromium 的计算色值随之改变，输入、焦点和脚本计数保持。随后修改脚本，页面完整刷新一次并运行其新版。另通过 Go CONNECT 校验。 |
| 多语言与账号 | 678 条客户端文案逐条核对九组译文和命名参数。320 像素宽度下验证频道、模型、通话和 Cloud 登录；英文团队管理通过协议夹具验证邀请、凭据和模型端点提交。测试未发送真实邀请。 |

独立复验需先准备隔离的联网 Demo 和已登录的 Codex。将以下路径改为已校验的官方 Agent 可执行文件。不同 CLI 版本可通过 `HH_TERMINAL_CLI` 指定。

```bash
npm ci
npm test
npx playwright install chromium
HH_LIVE=1 HH_TERMINAL_LIVE=1 HH_VOICE_LIVE=1 HH_WORKSPACE_AGENT_BINARY=/path/to/happy-agent npm run test:ui -- --workers=2
node tests/fixtures/tailcat-pair-live.mjs /path/to/happy-agent
node tests/fixtures/live-agent.mjs /path/to/happy-agent
```

使用鸿蒙手机时先在 DevEco Studio 选择该手机自动签名。实际安装、系统相机、ArkWeb、文件选择器、麦克风、后台推送和多设备体验需在目标设备验收。真实云租户的邀请和付费商户交易需要相应服务账号。[手机验收](device-demo.md) · [完整功能边界](mobile-parity.md)

## 0.4.0 商用发行候选验证

2026-12-07 在 Linux 上通过 72 项 Node 测试、80 项 Chromium 测试和 2 项独立 Go 验单测试。整套浏览器运行启用所有真实服务用例，无跳过。npm 公共仓库安全公告检查当日返回 0 项已知依赖漏洞。华为命令行工具可构建 Release HAP 和 APP。本次本地发布预检返回缺少运营者、隐私网址、支持渠道、发布证书和 Profile。HDC 未连接真机。[发行步骤](commercial-release.md) · [功能与差距](mobile-parity.md)

| 场景 | 实际操作与边界 |
| --- | --- |
| 首次扫码并开发 | 分别使用本机 Happy CLI 1.1.9 与独立安装的 1.2.8，在各自终端实际生成二维码，从终端画出的黑白方格重建像素并用 ZXing 解码，核对结果与 CLI 显示的链接。手机视口上从欢迎页打开扫码入口，将解码结果送入 Scan Kit 回调接口。用手机界面发送开发指令，直接在服务器文件系统核对 Codex 写入的随机内容及回复。镜头对焦、鸿蒙权限和物理安装仍需设备。 |
| 会话同步 | 221 条消息的跨页搜索与向前加载、离线草稿和恢复，另用真实 relay 验证 CLI 配对与加密会话。 |
| 开发与协作 | 官方 Agent 运行实例验证文件、附件、文档、待办、Vault、日历和监控。新建文稿表格、填写后保存并从服务器重新打开。另用 2 份上游 iOS 表格样例验证单元格编辑不破坏 Yjs 结构。 |
| 通话和实时预览 | 以测试麦克风和真实 WebRTC 服务建立通话；通过真实 Agent 隧道读同源 CSS，两次相同内容未刷新，改动后触发一次整页刷新。 |
| 本机数据和支付 | 验证首次同意或拒绝、撤回、清除失败后的重试、数据披露导出和本机复制诊断摘要。华为订单以测试证书和模拟订单验证购买、恢复、退款、重放、延迟与到期。真实商户扣款与真机清除仍待验证。 |
| 安装包与商店素材 | 核对包名、构建号、Release 模式和打包后的网页资源。工程 ZIP 校验清单逐项对照来源；商店图标和两套截图从实际界面生成，截图使用离线演示数据。 |

## 0.3.0 手机界面回归

2026-12-03 对照官方 iOS、Android 固定提交更新页面。在 Linux 上运行的 50 项 Node 测试与 47 项 Chromium 浏览器测试全部通过，整套运行启用了真实后端用例。工程附带 12 张手机截图基线及对应断言。[页面对照与差异](ui-parity.md)

- 在 390 × 844 的页面用真实 Happy CLI 新生成的配对链接模拟 Scan Kit 返回值，登录后选择在线会话，发送实际 Codex 指令。在服务器工作目录读取 `proof.txt`，逐字核对临时生成的内容。另行测试了手机端发起账户关联、Codex 回复和 WebRTC 通话。
- 官方 Happy Agent `v2026.12.1-preview.1` Linux x64 通过发布校验和后，使用独立运行实例验证了文档、待办、Vault、日历、监控和分段附件。其余界面测试包含隔离的模拟账户、加密会话和权限请求。
- 使用 320 × 568、390 × 844、844 × 390 与平板视口检查主要操作、系统返回模拟、深浅色、减少动态效果、输入栏和底部安全区布局。截图基线针对 Chromium。未连接鸿蒙手机，扫码由回调注入，麦克风使用模拟设备。安装、实际扫码和输入法需在手机验证。
- Hvigor 编译生成 Release HAP 与 APP，构建步骤逐字节核对包中全部网页资源。DevEco 工程包含欢迎页离线资源、视觉基线和第三方素材许可证。USB 运行使用设备授权的华为签名。

## 0.2.0 交付回归

2026-12-03 的交付版本通过 50 个 Node 测试和 34 个 Playwright 测试。浏览器套件启用了真实 relay、CLI 终端二维码、Codex 写文件、WebRTC 通话和正式预览版 Agent 的工作区测试；其余用例含协议替身。正式稳定版工作区另行复跑。鸿蒙 Release 构建成功，工程 ZIP 的 CRC、内置网页与 HAP 资源逐项相符，当前 HDC 没有连接设备。


## 2026-12-03 经典官方客户端、分享与媒体

在隔离 Chromium 配置中打开官方 https://app.happy.engineering，选择 Login with mobile app。新建临时经典 Happy 账户，按手机端的加密设备授权协议批准网页申请。网页进入 Sessions、Inbox 和 Settings。独立 ArkWeb 页面还需真机核验。

浏览器自动化验证了外部分享只加入所选草稿、系统打开的配对链接需要确认、多图轮转和撤销/重做、日语扫码入口，以及大媒体按给定 Range 只请求指定字节。

## 2026-12-03 文件、Agent 工作区和插件

| 客户端操作 | 实测环境与结果 |
| --- | --- |
| 浏览会话目录，新建、读取、修改及搜索文件 | Chromium 对接真实 Happy CLI 1.1.9 和 relay。文件写入独立测试目录，服务器直接读取并核对了内容。已处理该版 ripgrep 启动器在标准输出前追加的提示行。 |
| Git 变更与 diff | 单元测试建立真实 Git 仓库，覆盖子目录、同时存在 staged/unstaged 变更、未跟踪文件、特殊文件名及并排视图的行号。 |
| 文稿、Todo、日历、Vault | 在 Chromium 中分别对接两个隔离的 Happy Agent 官包，实际创建文档、提交 Yjs 编辑并读回，添加并完成 Todo，新建日程并读回当月列表，上传 Vault 文件并从版本中读回原文。11 月版走 Surface API，12 月预览版走协作 Artifact API。 |
| Agent 会话附件 | 向两个官包各上传 2,097,283 字节随机文件，核对 1 MiB 分段边界、服务器返回的 SHA-256 及实际下载字节。另模拟分段端点返回 404，验证老式单次 PUT 和真实下载。 |
| 协作文稿的块、标记与评论 | 两版官方 Agent 均能读取并保存已有文本的粗体和新增二级标题，服务器 Markdown 返回相同内容。Yjs 两客户端测试验证重叠评论、回复、解决、原有文字修改及未知块同时保留。真实团队评论仍待验证。 |
| 已发布的 Gen UI 版本 | 两版官方 Agent 均可将 index.genui.json 编译到 .genui/render.json。浏览器从文稿目录进入版本，打开预览并核对统计卡的文字和数字。 |
| Agent 会话工作区 | 两版 Agent 对临时 Git 仓库返回真实目录和文件。浏览器引用路径、上传工作区文件，在服务器文件系统直接核对 UTF-8 内容。预览版官包的 Git 扫描在该宿主返回 comparison=unavailable。协议用例覆盖变更、基准版本、重命名和重复写入冲突。 |
| 经典 Rig 工作区 | 使用移动端实际调用的加密 RPC 请求格式和模拟机器能力，Playwright 从新会话入口选项目，新建工作区，在 pending 后以同一请求重试并进入服务器返回的会话。 |
| 系统监控 | 在相同两套官包中打开监控，读取真实 CPU、内存、进程快照。稳定版走 system_monitor Surface，预览版走 /v0/system-monitor。 |
| 插件 | 两套官包均未提供插件安装端点。Playwright 使用与 Happy Cloud 一致的测试响应验证了安装、配置字段、发起 OAuth、回到应用刷新、确认卸载。真实 Cloud 权限、身份提供商回调及鸿蒙打开系统浏览器待验。 |
| Agent 全局消息搜索 | 两版官包分别在新的临时目录启动。由本机回环地址的模型替身接收随机消息，Agent 返回 202，随后全局搜索返回 200。命中结果的 agentId、messageId 和正文片段与本轮生成的消息一致。 |
| 活动动态与已读 | 两版均实测获取动态和活动来源列表、查看任务来源详情、按条目标记已读和全部已读。测试 Agent 生成作品后出现 1 条未读，按该条目的 cursor 写回 seen 后降到 0。稳定版仅有统一动态，read-all 不传 view。预览版有 main/team，同一无团队成员实例上的 team 为空。团队成员之间的可见范围需使用团队实例验证。 |
| 服务商状态 | 仅请求 GET。两版 /v0/config 均将 providers 包装在 config 内。预览版可读取 Codex、Claude、Grok 的 /sign-in，Bedrock 返回 409 not_supported。稳定版该路由返回 404，客户端使用 /v0/usage 的 signIn。测试实例的登录状态为 unknown，预览版 Codex 凭据来源为 system。未发起外部登录或更改订阅。 |
| Pipelines | 实现流程、版本、运行及节点日志读取和中止入口。真实云端执行尚待具有 Pipelines 权限的 Happy Cloud 账号验证。 |

测试所用官包均核对了发布页的 SHA-256。设备扫码、ArkWeb 来源、系统文件选择器和摄像头另行在真机验收。[v2026.11.10](https://github.com/slopus/happy-agent/releases/tag/v2026.11.10) · [v2026.12.1-preview.1](https://github.com/slopus/happy-agent/releases/tag/v2026.12.1-preview.1) · [协议依据](https://github.com/slopus/happy-agent/blob/8983e2a211b58a434dde8101be5b19a71ae9b9ab/packages/happy-agent/API.md)


从项目目录可复跑两版真实 Agent 验收。以下 Linux x64 命令下载官方可执行文件并核对发布校验值。用例为每次运行新建临时 Happy 目录，通过仅本机可访问的 Unix socket 请求测试实例，结束后关闭实例并删除目录。

```bash
(
set -eu
hh_test_tools=$(mktemp -d)
trap 'rm -rf -- "$hh_test_tools"' EXIT
for tag in v2026.11.10 v2026.12.1-preview.1; do
  archive="happy-agent-${tag#v}-linux-x64.tar.gz"
  release="https://github.com/slopus/happy-agent/releases/download/$tag"
  (
    set -e
    mkdir "$hh_test_tools/$tag"
    cd "$hh_test_tools/$tag"
    curl -fsSLO "$release/$archive"
    curl -fsSLO "$release/$archive.sha256"
    sha256sum -c "$archive.sha256"
    tar xzf "$archive"
  )
  PORT=5351 HH_WORKSPACE_AGENT_BINARY="$hh_test_tools/$tag/happy-agent-linux-x64" \
    npx playwright test tests/ui/agent-workspace-live.spec.js
  node tests/fixtures/live-agent.mjs "$hh_test_tools/$tag/happy-agent-linux-x64" --discovery
done
)
```

## 2026-12-03 手机扫描服务器二维码

- 在这台服务器用 `scripts/start-codex.sh` 启动真实 Happy CLI 1.1.9。测试使用独立的 Happy 登录目录和临时项目目录，首次选择 Mobile App 生成终端配对二维码。
- 390 像素宽的 Chromium 客户端从原生扫码回调接收二维码对应的真实 `happy://terminal?…` 链接。客户端创建账户，完成 v2 授权，发现并解密服务器新启动的 Codex 会话。
- 客户端发送创建文件任务。服务器上的 Codex 写入 `proof.txt`，测试直接读取文件，比对每次新生成的随机标记，并在客户端核对 Codex 的完成回复。两次独立配对均通过。
- 另一条真实用例验证了已有账户的关联、会话选择和 Codex 回复。
- 8 项 Node 测试覆盖加密、协议、权限 RPC、发送重试和大消息。6 项本地浏览器测试覆盖离线演示、账户恢复、取消扫码及退出。冷启动恢复测试使用浏览器桥接替身。
- Release 构建通过 ArkTS 检查，生成未签名 HAP、APP 和 DevEco 工程 ZIP。构建脚本核对包名、release 模式及内置网页资源，工程 ZIP 已通过完整性检查。
- 真机待验收项包括系统扫码器返回、ArkWeb 的资源来源及跨域连接、资产库读写、输入法和应用前后台切换。

复现服务器侧验收：

```bash
npm run check
PORT=5318 HH_TERMINAL_LIVE=1 npx playwright test
```

## 历史记录

日期：2026-11-13

- `npm test`：7 项 Node 测试通过，覆盖协议/加密及新版 Codex session envelope 文本解析。
- `PORT=5174 npm run test:ui`：4 项 Chromium 浏览器测试通过（390px 手机/1280px 桌面、离线无远程请求、恢复密钥输入校验、浏览器原生 fetch 配对回归）；线上用例默认跳过。
- `PORT=5174 HH_LIVE=1 npx playwright test tests/ui/live.spec.js`：1 项真实线上测试通过。手机尺寸页面创建账户关联请求，服务器授权独立 Demo 账户，页面进入在线会话、发送并显示真实 Codex 回复，无未捕获 JS 错误。
- `npm run demo:smoke`：同一客户端协议经真实 Happy relay 发送提示，收到真实 Codex 返回的唯一标记。
- `npm run build:hap`：Huawei Command Line Tools 5.1.0.840 / SDK 5.1.0.125 API 18 / JDK 17；ArkTS 检查和 HAP 编译成功，工程声明兼容与目标 API 12。产物 `artifacts/happy-harmony-unsigned.hap`。
- `hdc -v`：3.1.0e；`hdc list targets`：Empty。

线上测试仅使用项目 `.demo/` 的独立账户和工作目录；使用服务器已有的 Codex 登录。没有读取用户原有 Happy 会话，也没有改动原有 Happy 登录。

本次真实联调发现并修复：浏览器 fetch 作为对象方法调用导致 Illegal invocation；新版 Codex 回复位于 session.content.ev，原页面退回 JSON 显示；Hvigor 与上层过新的 @types/node 声明不兼容。

离线演示截图随浏览器回归写入 `artifacts/preview-*.png`，真实 Codex 浏览器流程截图写入 `artifacts/live-mobile.png`。

尚未验证：设备绑定的调试签名、HAP 真机安装、ArkWeb rawfile origin/CORS/随机数桥接、输入法、后台恢复和真机权限 RPC。完整设备步骤见 [device-demo.md](device-demo.md)。

## 2026-12-03 账户、配对和服务器切换

| 场景 | 验证结果 |
| --- | --- |
| 经典 Happy 账户 | 用新建测试账户连接真实 relay，读取资料、设置、用量、好友、收件箱和文稿。写入加密设置后重读，并完成文稿新建、编辑、读取和删除。好友邀请与 GitHub 授权未使用真实个人账号测试。 |
| Agent 公网与私网配对 | 独立运行 v2026.11.10 官包。HTTPS 测试使用仅监听本机、带受信任测试证书的 TLS 转发；Tailcat 测试使用 Chromium 中的 WASM 和实际中继。两次均扫描或输入 Agent 签发的配对内容，核对四枚表情，在桌面确认并读回服务器 Codex 针对随机标记的准确回复。HTTPS 路径还对相同消息 ID 重试并核对回执。 |
| 多服务器 | 可从「Happy Agent 直连 → 已保存的服务器」打开、重新连接或移除单台服务器。「断开 Agent」保留登录，重启后仍处于断开状态。单元测试覆盖旧单连接迁移、同一团队的不同成员、密钥更新和移除失败；Chromium 用两个测试 HTTPS 源验证切换、重启、断开及单独移除。 |
| 团队与 Cloud 登录 | 单元测试覆盖 PKCE、回调归属、令牌受众、刷新与撤销。Chromium 使用模拟系统浏览器和原生网络桥完成团队登录、查看成员与邀请权限。Happy Cloud 邮箱验证码、第三方身份提供商回调、创建真实云服务器及邀请投递需有相应账号和租户权限。 |

服务器切换和团队回调可用以下命令独立复验。

```bash
node --test tests/agent-directory.test.mjs tests/team-auth.test.mjs tests/agent-connection.test.mjs
npx playwright test tests/ui/team-auth.spec.js tests/ui/agent-hub.spec.js
```

桌面和旧手机迁移依据官方 Android 的 [DesktopMigrationScreen](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/migration/DesktopMigrationScreen.kt) 与 [AccountLinking](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/auth/AccountLinking.kt)。在真实 relay 上，用新建的测试账户授权另一份临时客户端的账户二维码，请求双方资料并核对了账户身份。另用 Chromium 读入加密备份，确认其中的后端地址，核对认证签名所用公钥，并导出备份后再次解密。错误口令、篡改、超长文件和带路径后端地址均有回归测试。鸿蒙备份仅包含经典账户的恢复密钥和后端地址，保存在以 scrypt 派生密钥保护的 XSalsa20-Poly1305 密文中。桌面直连凭据通过新设备重新配对取得。

## 2026-12-03 凭据请求与订阅

在独立的 v2026.12.1-preview.1 官包中，使用无效测试值创建凭据，确认返回资料和目录均只包含 ID、变量名称等元数据。浏览器测试覆盖已有凭据过滤、输入隐藏、创建后清空、答复失败后用同一 ID 重试。重试不会再次创建凭据。

Android 官方版通过 Google Play 取商品和交易证明，再向 RevenueCat 确认 `pro` 权益。iOS 通过 StoreKit 取得交易。鸿蒙版本可通过发行方配置的 RevenueCat Web Billing 将结账与当前安装身份关联。构建时使用同一商户项目的 `HAPPY_HARMONY_REVENUECAT_WEB_KEY`（以 `rcb_` 开头的公开 SDK key）和 `HAPPY_HARMONY_REVENUECAT_PURCHASE_LINK`（已配置为接收买家 ID 的生产 Web Purchase Link）。仅配置 key 时可查询本安装权益。测试发行不包含付费渠道；切换正式构建时须使用对应发行方已开通的生产渠道。[Android 实现](https://github.com/slopus/happy/tree/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/payments) · [RevenueCat 配置](https://www.revenuecat.com/docs/web/web-billing/web-purchase-links)

用模拟权益服务测试了购买链接的安装身份绑定、结账返回时保持免费额度、服务器确认后提供每个计费月 120 分钟，以及月末、宽限期、过期和身份校验。没有发起真实付费。AppGallery 原生订阅还需要当前应用的华为商户协议、商品 ID、事件通知和服务端 JWS 验签；现有上游 iOS/Android 交易协议未接收这种购买凭证。原平台购买恢复仍由对应商店处理。[华为 IAP 激活](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V5/store-iap-config-agc-V5/) · [华为订阅与 JWS 验签](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/iap-integrate-subscription/)

## 2026-12-03 访客邀请与连接隔离

官方手机端的邀请桥只公布兑换、读写访客消息、举报和退出。Agent 的导出配置和访客访问管理通过管理员 Bot 处理。鸿蒙所有者入口把操作、目标 Bot、读写权限、人数与有效期放入同一台服务器的管理员会话草稿，由本人确认发送。客户端不会向其他人投递邀请。签发 `app.happy.engineering/bot/invite/…` 链接取决于已部署的访客提供方。2026-12-03 对该正式域名兑换接口发送不含令牌的空请求，返回 HTML HTTP 405；未使用真实邀请或修改真实导出配置。[官方移动端邀请桥合约](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-ios/docs/APP-CLIP.md#bridge-contract) · [官方管理员 Bot 工具](https://github.com/slopus/happy-agent/blob/8983e2a211b58a434dde8101be5b19a71ae9b9ab/docs/recipe/exported-bot-bridge.md)

Playwright 验证了所有者准备和撤销请求时不产生写请求，普通成员看不到操作按钮，也验证了访客首次兑换响应丢失后，重启复用同一 32 字节 nonce，以及服务端改为只读后禁止发送。经典 relay 断开会取消未完成的请求。已切换的 Agent、团队和云账户丢弃旧连接的延迟应答；后台或过期访客操作不会清理其他会话。相关回归测试位于 `tests/connection-isolation.test.mjs`、`tests/ui/guest-owner.spec.js` 和 `tests/ui/guest.spec.js`。

## 2026-12-03 Bot 设置与云模型连接

独立运行的 v2026.12.1-preview.1 Agent 中，新建测试 Bot 并更名，使用旧版 `If-Match` 重试时收到 409。向头像端点上传 JPEG 后读回 32 × 32 像素的 WEBP，再成功移除。该版本的 Bot 没有 `instructions` 字段，云模型目录返回 404。Chromium 模拟团队服务器，验证了只有可编辑 Bot 显示指令设置、只发送改动字段、选图转 JPEG、独立的头像版本更新与移除。测试还覆盖普通成员的个人密钥目标、管理员的团队订阅授权目标和同一凭据的保密处理。未创建真实云端模型端点、订阅或 AWS 资源。[Bot 协议实现](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/agent/Bots.kt) · [云连接协议实现](https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/agent/CloudProviders.kt)
