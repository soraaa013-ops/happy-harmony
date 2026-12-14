# Happy Harmony 0.4.3 发行

当前交付是可用来签名、测试和送审的发行候选版本。公开发行资料尚未提供，服务器未连接鸿蒙手机，当前包使用免费配置。本轮沿用包名 `org.happyharmony.demo`，构建号为 1000006。正式分发时，签名材料与发行方名下的应用包名需一致。

本次候选的实机验收、真实发行资料和后台办理步骤见[本周多引擎真机验收与发布交接](weekly-device-e2e.md)。

## 在开发服务器复验

使用项目锁定的 npm 依赖和设备指南中的华为工具链：

```bash
npm ci
npm run check
npx playwright install --with-deps chromium
npm run test:ui:offline -- --workers=1
npm run package:device
npm run store:assets
```

上述浏览器命令排除标为 @live 的测试。联网回归在独立测试 VM 和专用模型账号下运行，需要已登录的 Codex、Happy CLI、tmux 和独立测试用的 Happy Agent。给 Codex、Claude Code 和 Antigravity 分别配置测试账号与独立配额，准备支持 `happy agy` 的 Happy CLI 和已安装的 `agy`、`claude`。在测试仓库运行 `npm run demo:init` 和 `npm run demo:start`，保留该测试终端，在第二个终端用 `npm run demo:status` 核对在线目录。语音测试需要该专用账号有可用语音额度。下面的命令启用六项真实服务用例。

```bash
HH_LIVE=1 HH_TERMINAL_LIVE=1 HH_CLAUDE_TERMINAL_LIVE=1 HH_AGY_TERMINAL_LIVE=1 HH_VOICE_LIVE=1 \
  HH_TERMINAL_CLI=/path/to/test-cli/node_modules/.bin/happy \
  HH_WORKSPACE_AGENT_BINARY=/path/to/happy-agent npm run test:ui -- --workers=1
```

可用 `HH_TERMINAL_CLI=/绝对路径/bin/happy` 对不同版本的 CLI 运行同一项测试。测试从终端输出解码实际二维码，使用手机界面让 Codex 在临时目录写入一份带随机内容的文件。普通测试使用模拟订单；运行测试不会产生手机扣款。[完整验证记录](validation.md)

## 生成运营资料

将真实主体名称设为 `HAPPY_HARMONY_PUBLISHER_NAME`，公开自定义政策的 HTTPS 地址设为 `HAPPY_HARMONY_PRIVACY_URL`，支持渠道设为 `HAPPY_HARMONY_SUPPORT_URL`，后者可使用 HTTPS 或只有一个收件人的 mailto。字段会写入客户端，并显示给用户。自行部署的隐私政策和应用使用同一份基础文案。发行方补充实际保留期限、运营流程等说明，审核后发布到该网址，并测试能收到及处理隐私请求。

```bash
mkdir -p .release
cp -n docs/publisher.env.example .release/publisher.env
# 编辑 .release/publisher.env，填写真实发行人、隐私网址、联系方式和适用的备案号
set -a
. ./.release/publisher.env
set +a
npm run check:publisher
npm run privacy:page
npm run store:assets
python3 scripts/package-store.py --verify artifacts/happy-harmony-store-kit.zip
```

`artifacts/store/privacy.html` 为有真实发行资料时生成的静态页面。`artifacts/store/` 内还有应用图标、手机竖屏截图和平板横屏截图。可校验的商店素材包为 `artifacts/happy-harmony-store-kit.zip`。图片使用内置客户端及演示数据。运营主体、公开网址、真实联系方式、审核测试材料和本次分发所需资质由发行方在 AGC 填写。[政策发布](privacy-publishing.md) · [商店文案与审核体验](store-listing.md) · [华为发布说明](https://developer.huawei.com/consumer/cn/app/submit/)

把隐私 HTML 部署到已填的公开网址后，运行 `npm run check:public-pages`；在目标地区用手机打开网页并确认支持渠道能收到请求。

## 签名、验收与提交

1. 用已有 CSR 申请与本应用包名匹配的华为发布证书和发布 Profile。服务器本地签名使用 `.cer` 和 `.p7b`，已有私钥留在签名机。构建使用同一组发行者、购买渠道和隐私配置。
2. 运行 `npm run sign:release -- --check` 检查本地资料；资料齐备后运行 `npm run sign:release`。签名脚本会重新构建，校验包名、版本、资源和签名，最终生成 `artifacts/happy-harmony-release-signed.app`。选择云托管签名时运行 `npm run build:store` 生成 `artifacts/appgallery/happy-harmony-unsigned.app`，再在本账号支持的 DevEco/AGC 流程中完成签名。[签名材料与云签名](resume-release-setup.md)
3. 用受邀测试或 DevEco 调试安装到目标手机。完成首次拒绝/同意、相机扫码、实际开发、权限审批、中文输入、网络切换、冷启动、退出以及清除本机数据。确认从上一版本升级时保留原有账户和草稿。真实付费渠道还需以商户沙盒账号检验计价、付款、重装恢复、退款与到期。[手机安装步骤](device-demo.md) · [商户沙盒验收](commerce.md)
4. 在 AGC 核对签名版本、商店信息、隐私申报及分发地区。先通过小范围测试再提交审核。在 AGC 显示版本已分发，并从商店独立安装验收后，才记录为上线。保留验收机型、系统版本、版本号和包哈希，以便复核上线问题。

审核需要独立测试服务器、已配对的专用账户和可读写的演示仓库。把测试访问方式填入后台私密审核字段，提交前从另一台设备走通审核路径。[审核员操作与商店素材](store-listing.md) · [大陆资质、分类及官方入口](appgallery-submission.md)

| 本次送审记录 | 发行人填写 |
| --- | --- |
| 运营主体、地区、应用 ID、包名、备案（如适用） | |
| 提交版本名/构建号、App Pack SHA-256、签名方式 | |
| 真机报告、审核账号可用性、隐私网页和支持渠道核查日期 | |
| 提交日期、审核单号、补件及实际分发状态 | |
| 普通账号的市场下载链接、安装及扫码写文件结果 | |

## 运营范围

核心配对、会话与工具审批使用用户选定的 relay 和服务器，发行方无需持有用户的 Codex 账户。华为后台推送、真实租户 OAuth、订阅商品和服务方代付的模型或语音，分别依赖对应的运营主体、权限或服务。默认版本未配置商户，当前订阅实现只提高本机 v3 语音工具上限。跨平台已购订单统一、隧道目标自身的 HTTPS、保留组件状态的开发框架热更新，以及部分平台专属功能仍有差距。[手机功能范围](mobile-parity.md)
