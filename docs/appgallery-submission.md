# 个人发行者向中国大陆华为应用市场提交 Happy Harmony

核对日期为 2026-12-07。本文采用免费分发、用户连接自有 Happy/Codex 环境的发行方案。源码公开、USB 真机调试和 AppGallery 公开上架分别有自己的完成条件。个人开发者可以注册认证，能否上架这个版本取决于实际提供的服务、提交的材料和华为的审核结果。[个人开发者实名认证](https://developer.huawei.com/consumer/cn/doc/doccenter-getting-started/hdc-verification-introduction-0000002752607793) · [华为发布指引](https://developer.huawei.com/consumer/cn/doc/App/agc-help-release-app-guide-0000002287176372/)

## 需要发行者准备的材料

| 材料 | Happy Harmony 需要确认的内容 |
| --- | --- |
| 主体与应用身份 | 本人完成华为个人开发者实名认证，确定应用名称、归属账号和包名。填报公开运营者名称、用户联系渠道，以及审核人员可联系的负责人。证件在官方认证或备案系统提交。工程当前包名为 `org.happyharmony.demo`，使用前在自己的开发者账号中核实归属。[实名认证](https://developer.huawei.com/consumer/cn/doc/App/hdc-verification-faq-0000002752607795/) · [创建 HarmonyOS 应用](https://developer.huawei.com/consumer/cn/doc/App/agc-help-create-app-0000002247955506/) |
| 版权和个人承诺 | 华为要求个人开发者一并提交其模板中的个人开发者承诺函。中国大陆手机应用的“应用版权证书或代理证书”栏必填，另设的“电子版权证书”PDF 栏可选。华为将软件著作权证书本身列为非必选资质。按实际权利准备材料，说明 Happy Harmony 的独立项目身份及上游代码、图标的授权来源。若归属仍有疑问，带具体名称和素材向华为确认。[应用资质表及模板](https://developer.huawei.com/consumer/cn/doc/app/80301) · [版权材料填写说明](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-copyright-0000002278981450) · [项目第三方声明](../THIRD_PARTY_NOTICES.md) |
| APP 备案 | 在境内提供互联网信息服务前，向住所地省级通信管理局履行 APP 备案，由接入商等办理提交和身份核验。鸿蒙应用应在接入商的备案系统中选“鸿蒙”，核对应用名称、包名和主办者信息。取得该 APP 的备案编号后，在应用显著位置展示并提供备案系统查询链接，在华为待发布版本中填报同一信息。[工信部备案通知](https://wap.miit.gov.cn/jgsj/xgj/wjfb/art/2023/art_dd783a581c9644a4aee10afa582811db.html) · [华为鸿蒙备案说明](https://developer.huawei.com/consumer/cn/doc/App/50106/) |
| 隐私和用户权利 | 准备可公开访问的隐私政策、实际受理查阅和删除请求的渠道。按提交版本说明相机、麦克风、配对凭据、服务器文件及可选语音服务的数据流向。核对 App 内告知、权限触发时机、隐私标签和商店声明。华为也提供隐私政策托管。[项目隐私发布指南](privacy-publishing.md) · [华为发布指引](https://developer.huawei.com/consumer/cn/doc/App/agc-help-release-app-guide-0000002287176372/) |
| 发布签名和审核环境 | 准备与本人应用匹配的华为发布证书和发布 Profile，在自己的签名机保管私钥。准备一个审核期间可用的隔离项目和测试账户，提供可重新取得配对码的步骤，让审核员可以发任务、审批并查看测试文件。生产开发目录和个人账号凭据不应充当测试数据。[发布包要求](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-prepare-0000002306311921) · [签名步骤](resume-release-setup.md) |

### 按实际功能确认类别

向华为说明核心用途为从手机远程操作已有开发会话，列出发布包中可用的团队频道、私聊、语音和 AI 输出；根据后台实际提供的类别选择与主功能相符的分类。建议在准备行业材料前，向华为提交真实操作视频和架构说明，确认自连接服务器模式适用哪些要求。华为的资质表把聊天、通讯及生成式 AI 分别列为具有附加条件的业务。[分类标签](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-class-tag-0000002271695234) · [应用资质审核要求](https://developer.huawei.com/consumer/cn/doc/app/80301)

- 若按生成式 AI 服务申报，华为要求填写 AI 服务类型，提交对应的内容标识材料、算法备案及安全评估材料。涉及技术合作时还需核对合作方备案及双方协议。能否导出生成内容会影响标识举证方式。用审核环境说明模型在哪里运行、由谁提供、手机如何显示或导出结果。[AI 功能声明](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-ai-0000002485431261) · [生成式 AI 资质清单](https://developer.huawei.com/consumer/cn/doc/app/80301)
- 若按聊天或通讯业务审核，华为列出安全评估报告及通过结果等材料，涉及规定业务时还会要求相应的电信业务经营资质。向华为明确团队功能的使用对象、服务器运营方与权限边界。[业务资质清单](https://developer.huawei.com/consumer/cn/doc/app/80301)

## 从签名到上架

1. 在 HarmonyOS 开发者中心进入“开发者管理 → ID、证书和 Profile → APP ID”，选择 HarmonyOS，创建或选中本人名下的应用，核对包名和设备类型。为正式发布申请证书和 Profile。[创建应用](https://developer.huawei.com/consumer/cn/doc/App/agc-help-create-app-0000002247955506/) · [项目签名操作](resume-release-setup.md)
2. 取得备案号后，为大陆正式构建设置 `HAPPY_HARMONY_RELEASE_REGION=CN`、`HAPPY_HARMONY_APP_FILING_NUMBER` 及运营者、隐私、支持配置；将备案号变量设为本人获批的完整编号。运行 `npm run sign:release -- --check`，核对无误后运行 `npm run sign:release`。使用已签名的 `.app`，核对包名和版本；0.4.2 候选构建号为 1000005。[项目发行配置](commercial-release.md) · [发布包要求](https://developer.huawei.com/consumer/cn/doc/app/agc-help-release-app-prepare-0000002306311921)
3. 用目标手机完成首次安装、同意或拒绝隐私政策、相机扫码、开发任务、审批、文件读写及冷启动。确认备案号链接与隐私渠道可打开，保存真机截图和复现步骤。可先用内部或邀请测试收集反馈。华为建议在公开发布前做这些验证。[手机验收](device-demo.md) · [华为上架自检表](https://developer.huawei.com/consumer/cn/doc/App/50170/)
4. 在开发者中心进入“应用管理”，选中应用，进入“应用上架 → 版本信息”中的待发布版本。上传并选取已签名的 APP 包，选手机、中国大陆、免费；填写名称、简介、功能介绍、真实界面截图、分类、内容分级、隐私标签、AI 声明、版权和备案材料、审核账号和联系方式。核对审核环境在目标网络可用。[华为发布指引](https://developer.huawei.com/consumer/cn/doc/App/agc-help-release-app-guide-0000002287176372/) · [商店文案草稿](store-listing.md)
5. 选择审核通过后立即上架或指定时间上架，提交后在待发布版本查看审核报告。若反馈资质或功能问题，按报告修正并重新提交。最终以该版本变为“已上架”且目标地区能下载安装为准。[发布指引](https://developer.huawei.com/consumer/cn/doc/App/agc-help-release-app-guide-0000002287176372/)
6. 在目标地区用普通用户账号打开手机上的华为应用市场，搜索应用名。核对详情页的运营者和版本，在一台未装调试版的测试机上点「安装」，从桌面打开并完成一次扫码写文件。记录市场详情分享链接、下载时间、手机型号、系统与实际安装版本，以及文件比对结果。若后台显示已上架但搜不到，分别记录详情链接能否打开、能否安装，向华为反馈时附上分发地区和设备信息。[扫码与文件核对步骤](device-acceptance.md#扫码与文件写入)

## 如何安排时间

华为 FAQ 给出的常见应用审核时间为 **1 至 3 个工作日**，复杂功能、审核高峰及节假日可能延长。工信部通知中的 **20 个工作日** 是省级通信管理局收到齐全、准确的备案材料后的办理时限。接入商前置核验、补件、真机修正和华为复审应另行安排。没有确定备案、资质和用户验收结果前，无法承诺公开上架日期。[华为审核 FAQ](https://developer.huawei.com/consumer/cn/doc/App/50106/) · [工信部备案通知](https://wap.miit.gov.cn/jgsj/xgj/wjfb/art/2023/art_dd783a581c9644a4aee10afa582811db.html)
