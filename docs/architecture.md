# 客户端架构与协议

## 数据流

鸿蒙 EntryAbility → ArkUI Web 组件 → 随 HAP 内置的 JS 客户端 → 现有 Happy relay → 已运行的 Happy CLI / 会话。

手机上完成认证签名、会话密钥解包和消息加解密。服务器收到消息密文。电脑继续执行 Claude/Codex；手机不运行模型，也不保存提供商账号密钥。

ArkWeb 只允许随包首页调用原生扫码、安全随机数和账户存取接口。Scan Kit 返回终端链接后，客户端校验公钥和待配对状态，再向 Happy 授权终端。鸿蒙系统资产库在设备解锁时提供账户密钥，按后端地址恢复。浏览器预览使用内存。用户可以在会话列表备份恢复密钥，主动退出时清除该设备保存的账户。

新版 Happy Agent 通过已配对的 HTTPS 或 Tailcat 连接。设备将认证信息保存到系统资产库，大对象在本机加密保存。聊天输入自动同步至对应会话，投递结果不明时保留加密的待发内容和原消息 ID。活动动态、搜索、文稿、模型提供商和团队功能使用 Agent 声明的权限与协议。

经典官方网页、静态作品和实时作品各自使用独立 ArkWeb 页面。原生凭据桥仅注入随包主页。静态作品可以读取所选版本资源；实时作品根据同源策略通过作品自己的 Agent 隧道读取开发服务器。后台审批提醒通过可选的独立推送服务投递。具体协议能力、平台条件见[手机端功能对照](mobile-parity.md)。

## 经典接口

| 接口 | 用途 |
| --- | --- |
| POST /v1/auth | Ed25519 签名挑战换 token |
| POST /v1/auth/account/request | 账户关联请求与轮询 |
| GET /v1/auth/request/status | 终端配对状态与 supportsV2 |
| POST /v1/auth/response | 封装后的终端配对回包 |
| GET /v2/sessions | 分页读取加密会话 |
| GET /v3/sessions/:id/messages | 按 seq 读取消息 |
| POST /v3/sessions/:id/messages | 使用 localId 去重存储加密消息 |
| Socket.IO /v1/updates | user-scoped 更新与 rpc-call |

密钥派生：HMAC-SHA512(`Happy EnCoder Master Seed`, master) → 使用 chainCode 对 `0x00 || content` 派生 → SHA512 前 32 字节作为 libsodium box seed keypair 的 secretKey。不能直接用派生的 seed 作为 X25519 私钥。

封装密钥：`0x00 || ephemeralPublicKey[32] || nonce[24] || boxCiphertext`。
会话 AES 数据：`0x00 || IV[12] || ciphertext || GCM tag[16]`。
原协议 secretbox 数据：`nonce[24] || ciphertext`。

Socket.IO 重连后重新拉取列表和 seq 后的消息。前台每五秒补充同步；没有宣称后台持续在线。发送超时被视为状态未确认，用户重试复用原编号和密文；不盲目以新编号重复发送。

## 真机验收清单

1. DevEco Studio 同步/编译、调试签名、安装和首次启动。
2. rawfile 资源离线加载、页面无横向溢出、中文键盘与长消息滚动。
3. CSPRNG 或 HarmonyRandom 可用；不存在 Math.random 密钥回退。
4. 同一个 Happy 后端下关联账户，显示已有会话；验证公有/自建服务 CORS。
5. 在电脑启动单独测试会话，发送无副作用消息，电脑收到且手机读到真实回复。
6. 在这个测试会话中验证单次权限允许/拒绝与停止。
7. 切网、飞行模式、前后台切换，回到前台可刷新，不重复投递消息。
8. 退出后不显示旧账户消息，主动退出后重启仍需登录；正常关闭后重启可恢复账户。

以上鸿蒙真机项目尚未验收。浏览器和模拟后端结果记录在 README，不替代该清单。

经典会话打开时用官方协议的 `before_seq=2147483647` 从最近 100 条消息开始。手动翻页与本地历史搜索共用较早消息的在途请求，新消息从最后序号向前同步。服务端推送会合并短时间内的刷新，前台轮询补偿断线，回到前台或网络恢复时立即补拉。会话目录只有在分页全部成功后才替换，已移除或无法解密的会话不能再发起操作。
