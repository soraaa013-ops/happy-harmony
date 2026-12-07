# Agent 作品预览

在「Happy Agent 直连 → 文稿与清单」选中 HTML 作品并打开其版本。文件作品的「打开交互预览」会分段读取该版本的 HTML、脚本、样式和媒体，校验清单里的大小及 SHA-256 后交给独立的隐私模式 ArkWeb。Vault 中的 HTML 作品也可这样预览。

Agent 使用 `create_artifact` 发布 HTTP 开发服务时，点版本页里的「打开实时开发服务」。应用确认该作品当前的发布源地址和网络仍与所选版本一致。Tailcat 配对经作品专属 CONNECT 路由，HTTPS 配对经同一路由的 WebSocket 接口。页面显示的是作品所属远端机器上的服务。HTML、脚本、样式、图片和由页面发起的同源 GET 都在需要时读取。

开发时可打开预览顶部的「自动刷新」。应用每 4 秒通过同一作品隧道轮流检查一个已加载的资源，最多跟踪 16 个资源，每个不超过 512 KiB，范围包括当前 HTML 页面、JavaScript 和 CSS。独立 CSS 文件改变时，应用把隧道刚读到的样式应用到匹配的样式表链接。输入内容、焦点及 JavaScript 状态会保留。HTML、脚本、文件类型变化或资源删除会刷新整页。样式含 `@import`、页面没有匹配的链接、完整性校验阻止替换或替换失败时也会刷新整页，未保存的输入会重置。网络短暂中断时保留当前页面，下次检测会重试。切换到后台会暂停检查，退出预览后释放资源。持续输出时间戳等动态 HTML 的服务可以关闭自动刷新。[鸿蒙页面生命周期](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-references/ts-custom-component-lifecycle/)

预览使用独立 `.invalid` 来源。开发页面没有手机凭据桥；应用只将设备或 OAuth 凭据用于外层 Agent 连接。跨来源、写入、重定向、保留组件状态的框架 HMR WebSocket、需要登录 Cookie 的页面、流式服务和隧道内目标自身为 HTTPS 的场景尚未覆盖。每个资源上限 8 MiB；页面关闭后释放会话。官方 Agent 的 REST 不能创建 live URL，需要让其 Agent 使用作品工具发布。[Happy Agent 作品协议](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent/API.md) · [官方移动客户端的浏览器设计](https://github.com/slopus/happy/blob/main/packages/happy-ios/docs/browser-proxy.md)

Gen UI 版本由客户端读取服务器编译的 `.genui/render.json`。支持正文、表格、图表、同版本图片和图集，以及复制、HTTPS 链接、回复来源 Agent 和由服务器授权的密钥表单。服务有插件能力时，插件按钮打开服务器自己的插件详情。聊天中的内联卡片遵循聊天协议，可用动作由对应会话决定。

## 本机协议验证

项目根目录运行 `node --test tests/artifact-preview.test.mjs tests/live-preview.test.mjs`。发布作品的集成测试需要 Node、Go、Playwright Chromium 和官方 Happy Agent 二进制。从工程根目录运行

```bash
npx playwright install chromium
node tests/fixtures/live-agent.mjs /path/to/happy-agent
```

测试在同一台电脑启动临时官方 daemon、仅回环的合成模型和测试网页，调用真实 `create_artifact` 工具创建 live 版本，然后检查作品的 CONNECT 和 WebSocket 路由。集成测试把 Chromium 的页面请求交给原生资源处理器，通过官方作品 WebSocket 隧道读取 HTML、CSS 和 JavaScript。修改服务端 CSS 后，测试核对页面计算颜色已改变，输入值、焦点及内存计数仍保留；再修改同一服务的 JavaScript，核对恰好一次整页刷新、第二版脚本生效且旧内存状态已清除。运行 `npx playwright test tests/ui/live-styles.spec.js` 可验证样式连续修改后输入、焦点和脚本状态保持，以及脚本、导入样式和无匹配链接的样式回退整页刷新。系统需有 `go`；也可用 `HH_LIVE_GO` 指定 Go 可执行文件。真机需验证 ArkWeb 导航和资源拦截。
