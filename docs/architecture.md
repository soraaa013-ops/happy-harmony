# Demo 架构与验收

## 数据流

鸿蒙 EntryAbility → ArkUI Web 组件 → 随 HAP 内置的 JS 客户端 → 现有 Happy relay → 已运行的 Happy CLI / 会话。

手机上完成认证签名、会话密钥解包和消息加解密。服务器收到消息密文。电脑继续执行 Claude/Codex；手机不运行模型，也不保存提供商账号密钥。

Web 组件仅暴露一个有限的安全随机数方法，不暴露文件或 shell；阻止页面导航到其他来源。页面不加载远程脚本、不使用 localStorage、密钥不写日志。凭据只留内存。退出会擦除持有的 byte array，但 JS 运行时不能保证所有临时拷贝都被物理清零。

## 现有接口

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
8. 退出后不显示旧账户消息，进程重启后不自动登录。

以上鸿蒙真机项目尚未验收。浏览器和模拟后端结果记录在 README，不替代该清单。

## 后续原生化顺序

1. 先验证鸿蒙打包和真实 Happy 兼容性，固定目标协议版本。
2. 使用 ArkUI 原生会话/聊天页面，保留独立的协议测试向量。
3. 使用鸿蒙 Asset Store / Keystore 设计安全持久化，再实现恢复登录。
4. 独立适配新 Agent 的直连、配对与能力发现。
5. 最后实现鸿蒙推送和前后台生命周期。

暂定工程名 Happy Harmony Demo，发布前决定独立产品名。
