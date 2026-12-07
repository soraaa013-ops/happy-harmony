# Happy 手机界面对照与验收

界面基线为 2026 年 12 月 3 日核对的 Happy iOS 和 Android 源码，提交为 `5ec079083202ce057d9762b9d2a2e8c9ff94975d`。上游同时维护经典 Happy CLI 账户和新版 Happy Agent 连接。请用同一类账户、相同数据和语言比较同一页面。功能覆盖、真实服务验证和已知缺项见[手机功能对照](mobile-parity.md)和[验证记录](validation.md)。

12 月 7 日复核时，官方主分支已新增 200 次提交。首页新增的扫码入口已接入鸿蒙扫描器，当前仍保留「我的电脑」图文引导和 Happy Harmony 标识。文中的旧版官方画面继续用于检查已有页面。经典与 Agent 的手机首页已有侧边菜单，可从屏幕边缘打开，进入会话后保留正常返回手势。经典和 Agent 抽屉分别有手机截图基线。频道和私聊按本地日期、未读起点、作者及五分钟间隔分组；显示 Markdown、提及、媒体、消息操作与投递重试。390 像素频道画面已纳入截图回归，320 像素宽度检查可操作性。消息背景、系统手势和动效的实机观感仍待对照。[本次官方版本变更](https://github.com/slopus/happy/compare/5ec079083202ce057d9762b9d2a2e8c9ff94975d...9c627dd71e3499f0faad3bb984a7581beef4e2d5)

## 官方手机截图

下表五张图取自上游 Android 手机截图输入目录。原图均为 1080 × 2424，已按该提交的 Git 对象校验。打开原图可查看字号、边距和系统栏。首页配对、经典账户收件箱与工具审批没有列在这组截图内，下面分别给出相应的代码或验证方式。

| 手机画面 | 用来核对的细节 |
| --- | --- |
| [Agent 首页][home-image] | 左上是头像与当前服务器名，搜索和设置在右。列表按浅灰色卡片分组，底部有语音和新建入口。 |
| [动态][feed-image] | Activity 与 Following 在页首切换。日期下方有成组的条目、头像、时间和未读圆点。 |
| [聊天与模型菜单][model-image] | 用户消息靠右，助手回复靠左。底部编辑区的模型入口展开后，选项按账户分组，用勾标出当前值。 |
| [服务器切换][server-image] | 点当前服务器头像后在原处展开服务器列表。正在使用的服务器有勾，添加在列表末尾。 |
| [通话中的聊天][voice-image] | 顶部显示正在通话和持续时间。聊天仍显示工具结果、可打开的成果、图表和输入框。 |

## 页面验收

| 场景 | 在手机上执行 | 对照要点及官方依据 |
| --- | --- | --- |
| 初次启动 | 在浅色和深色下分别打开，切换「我的电脑」与 Happy Cloud，轻扫或点选分页圆点。 | 顶部 Happy 字标宽 88 dp，帮助位于右上。中间展示场景、标题、说明、分页；底部放置分段选择和当前路线的主按钮。电脑 4 页、云端 5 页，手机常规插图区域 96 dp，短屏 56 dp，宽屏 128 dp；云标放大到 1.3 倍。背景填满屏幕，正文避开系统栏。[Android 首页][start]、[画廊][gallery]、[iOS 布局][ios-start] |
| 电脑连接 | 选「我的电脑」并继续。在连接说明打开扫描器，再返回；打开更多菜单，尝试手动输入链接、恢复账号、更换服务。 | 电脑连接说明与首页共用背景，沿用插画和文字的位置。扫码主按钮在下方。终端二维码用于授权 Happy CLI；Happy Desktop/Agent 二维码进入相应的服务器配对，配对需要核对表情时显示匹配和不匹配两种选择。[电脑连接][desktop-start]、[扫描器][scanner]、[表情确认][pairing] |
| 云连接 | 选 Happy Cloud 并继续，完成或取消登录。登录后从服务器选择器切回之前连接。 | 首页云路线的主操作是登录。用云标、云端说明和独立登录步骤让用户辨认目标服务。真实租户登录、浏览器回调、权限和订阅取决于测试账户。[Android 连接界面][connections] |
| 经典会话首页 | 连接真实 CLI，打开有工作目录的会话；返回后打开另一个。分别检查无机器、离线及无会话状态。 | 顶部显示账户与设置，滚动区按项目或会话展示。新建入口在右下，首页保留原列表位置。核对标题、目录、运行状态和无法解密行的提示。[经典首页][classic-home] |
| Agent 首页及服务器 | 配对 Agent，打开服务器列表，搜索已有任务，返回首页创建任务，随后切换服务器。 | 头像和连接名标明当前上下文，卡片分组、搜索、新建入口和返回次序参考官方截图。启用抽屉的官方构建会把部分操作放进抽屉。[Agent 首页][agent-home]、[服务器切换图][server-image] |
| 聊天 | 发送问题、阅读长回复，打开工具、文件、模型或选项菜单，切到输入法后再返回。 | 助手回复可阅读和滚动；用户消息与工具状态可辨认。编辑区靠近底部，附件位于左侧，模型、推理选项与发送键紧邻。经典和 Agent 的模型选择受当前后端支持范围约束。[经典聊天][chat]、[Agent 编辑区][agent-composer]、[模型菜单图][model-image] |
| 审批与提问 | 分别让经典 Codex 请求权限、让支持表单的 Agent 发出问题。提交后离开并重新打开会话。 | 经典工具审批紧邻工具详情，选项纵向排列；提交中避免重复发送，回答后可辨认结果。Agent 无法直接显示在消息里的问题可在输入框上方提示并打开表单。[经典审批][permission]、[Agent 提问][question] |
| 动态与收件箱 | 在 Agent 打开动态、读取一条、切换关注来源。经典账户另行打开「收件箱」并读取记录。 | Agent 动态按日期分组，区分未读和已读，并可进入主题或管理关注。经典收件箱取自账户自己的数据，两者分别验收。[Agent 动态][feed]、[动态图][feed-image]、[鸿蒙经典账户实现](../client/src/account-hub.js) |
| 设置与导航 | 从当前账户打开设置，进入外观、语言、备份或连接管理，再用系统返回。切换账户后重复。 | 官方经典设置含身份、账户列表、备份恢复、外观和语言等分组，行带图标。Agent 设置随服务器能力和角色显示入口。核对行的层级、可操作状态以及返回时的账户、选中项和草稿。[经典设置][settings]、[Agent 设置][agent-settings] |

## 截图回归

Linux Chromium 的固定测试数据和截图基线随工程提供。欢迎页、Cloud 登录、服务器扫码、深色设置、经典会话列表与审批，以及新版 Agent 的首页、服务器菜单、审批、聊天和模型菜单均有图像断言。运行以下命令对比本地渲染和已存基线。

```bash
npx playwright test tests/ui/mobile-shell.spec.js tests/ui/classic-navigation.spec.js tests/ui/agent-visual.spec.js
```

另有 320 像素宽窄屏、小屏横屏、深色平板双栏、缩放字号和中文草稿的交互断言。官方截图用于人工对照结构；自动截图比对使用鸿蒙客户端自身的已审阅画面。

## 本版的操作差异

首次启动默认选择「我的电脑」，方便从服务器终端扫码。官方会根据 Cloud 是否可用选择初始路线。电脑连接页显示 CLI 使用的 `happy codex` 和 Mobile App 选项。已登录的经典客户端在会话标题栏提供新建入口，底部提供收件箱、会话和设置。新版 Agent 的新建、语音和服务器切换各自沿用 Agent 首页布局。实际按钮和数据取决于所连接的服务器及账户权限。

## 首页资源

本项目的[首页素材](../client/assets/start)可从安装包离线加载。深浅色字标分别取自上游 Android 的 `drawable-xhdpi/logotype_dark.png` 和 `logotype_light.png`。两张 780 × 1688 的 WebP 背景与 384 × 384 的透明云标，使用上游的浅色、深色调色板和静态渲染算法在时间零生成。[字标资源][wordmarks]、[原生静态着色器][stills]、[云标纹理][cloud-field]

外星怪物、魔杖、机器人和闪光从上游 MIT 动画导出，随包提供播放一次的 WebP 和静止末帧 PNG。动画每秒 20 帧。原生会播放的颗粒背景和液态云在鸿蒙素材中采用静止帧。上游在电视、羊驼、锁和摊手四个动画的来源记录中未列出再发布许可，这四张使用相同主题的 Google Noto Emoji 静态 PNG。授权说明随发布包提供。[Happy 动画来源][scene-provenance]、[Google Noto 原图][noto]、[第三方声明](../THIRD_PARTY_NOTICES.md)

## 鸿蒙真机签验

在同一台设备上保留系统版本、屏幕尺寸、应用构建号、连接类型，以及浅色与深色实拍。截图中的名称、终端路径和聊天内容宜使用测试数据。

1. 冷启动后检查打孔、状态栏、底部手势区，再分别以普通和放大字号看完电脑与云端画廊。小屏横向切换时标题、正文、圆点与主按钮均应可读可点。
2. 服务器运行 `happy codex`，手机扫码并确认。等待对应会话出现，发送开发任务，接收回复和审批。返回再进入同一目录，确认消息、状态和草稿。
3. 在聊天框唤起中文键盘。检查最新消息、输入框、审批选项和发送按钮的位置，连续使用系统返回关闭键盘、子页面并回到原列表。在浅色和深色下各完成一次。
4. 使用实际的 Agent 或 Cloud 账户检查登录返回、服务器切换、动态来源、设置分组和模型选择。通话时检查录音权限、音频路由和返回聊天后的布局。

官方 Android 截图和桌面浏览器回归可验证信息层级、内容与导航。鸿蒙相机权限、系统手势、字体度量、输入法避让、屏幕阅读器和真机图像效果仍需在目标手机验收。官方与鸿蒙的系统栏和系统权限弹窗各自采用平台样式。

[home-image]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/scripts/mobile-captures/inputs/android/01-home.png
[feed-image]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/scripts/mobile-captures/inputs/android/02-feed.png
[model-image]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/scripts/mobile-captures/inputs/android/03-model-accounts.png
[server-image]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/scripts/mobile-captures/inputs/android/04-servers.png
[voice-image]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/scripts/mobile-captures/inputs/android/05-voice.png
[start]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/start/StartScreen.kt
[gallery]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/start/StartGallery.kt
[desktop-start]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/start/InstallDesktopScreen.kt
[scanner]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/connect/QrScannerScreen.kt
[pairing]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/connection/PairingScreen.kt
[classic-home]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/home/HomeScreen.kt
[agent-home]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/connection/AgentHome.kt
[chat]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/chat/ChatScreen.kt
[agent-composer]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/conversation/ConversationComposer.kt
[permission]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/chat/PermissionFooter.kt
[question]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/chat/AgentQuestionBanner.kt
[feed]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/feed/FeedScreen.kt
[settings]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/settings/SettingsScreen.kt
[agent-settings]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/connection/AgentConnectionSettings.kt
[stills]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/start/ShaderStills.kt
[ios-start]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-ios/Sources/HappyLayout/StartLayout.swift
[connections]: https://github.com/slopus/happy/tree/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/kotlin/com/slopus/happy/ui/connection
[wordmarks]: https://github.com/slopus/happy/tree/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/res/drawable-xhdpi
[cloud-field]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-android/app/src/main/res/drawable-nodpi/cloud_liquid_metal.png
[scene-provenance]: https://github.com/slopus/happy/blob/5ec079083202ce057d9762b9d2a2e8c9ff94975d/packages/happy-ios/Sources/HappyUI/Resources/Animations/PROVENANCE.md
[noto]: https://github.com/googlefonts/noto-emoji/tree/d79d23e6822e0f6e5731b114cbfb26b2a4e380da/png/128
