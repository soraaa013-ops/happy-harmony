# 经典 Codex 后台审批推送

Happy CLI 1.1.9 在服务器上把 Codex 的人工审批写进其独立运行日志。可选服务读取这个事件并向华为 Push Kit V3 发送固定的“有新的工具请求等待审批”。点通知打开 Happy Harmony 后，应用从原来的 Happy 会话读取当前审批。通知不携带会话标题、命令、请求编号或开发目录。

## 配置

1. 在 AppGallery Connect 为安装包对应的项目启用 Push Kit，按华为要求生成服务账户密钥，并使用有推送资格的签名及 Profile 安装应用。开启服务之前签发的调试 Profile 可能需要重新生成。[华为 Push Kit 配置](https://developer.huawei.com/consumer/en/doc/harmonyos-guides-V14/push-config-setting-V14/) · [服务账户和 JWT](https://developer.huawei.com/consumer/en/doc/HarmonyOS-Guides/push-jwt-token/)
2. 在手机上先按安装指南扫描经典 Happy CLI 的码，完成一次正常配对。推送服务与 CLI 使用同一个独立登录目录。默认是 `~/.local/state/happy-harmony`，也可以为两者设置相同的 `HAPPY_HARMONY_HOME`。
3. 为推送服务准备手机系统信任的 HTTPS 域名和证书。将证书私钥和华为服务账户 JSON 放在代码仓库外，由运行 CLI 的用户持有并设置为 0600。域名用公网 CA 证书或设备已信任的内部 CA 证书均可。服务按 HTTPS 验证请求，不跟随重定向。
4. 在 CLI 所在机器用另一个终端运行下面的命令。域名、端口及文件路径均需替换。默认绑定 `127.0.0.1`，可通过现有四层 TLS 转发使用；直接接受手机连接时指定局域网地址或监听 `0.0.0.0`。

```bash
export HH_PUSH_ORIGIN=https://push.example.com:8443
export HH_PUSH_HOST=0.0.0.0
export HH_PUSH_PORT=8443
export HH_PUSH_TLS_CERT=/secure/push/fullchain.pem
export HH_PUSH_TLS_KEY=/secure/push/privkey.pem
export HH_PUSH_HUAWEI_KEY=/secure/push/huawei-service-account.json
export HH_PUSH_PROJECT_ID=123456789012345678
node scripts/push-companion.mjs
```

5. 在客户端「设备设置 → 后台审批推送」扫描服务终端的第二个二维码，或粘贴其下方的绑定码。核对显示的 HTTPS 域名，点「确认绑定」并允许系统通知。绑定码 10 分钟内有效，每个码绑定一台设备，服务终端按回车可生成新码。
6. 保持推送服务运行。在服务器启动 `scripts/start-codex.sh`，让 Codex 执行一个需要审批的操作。锁屏测试到达的通知并点开处理审批。手机设置中的「关闭后台推送」注销该设备，切换 Happy 账户也会注销旧绑定。离线注销请求会在恢复网络后重试。

## 绑定与投递

服务使用对应 CLI 已保存的内容公钥加密一次性挑战，手机使用当前 Happy 账户在本地解封。手机仅在该 HTTPS 服务上注册华为设备令牌和独立的随机设备凭据。手机通过系统资产库保存绑定。服务在 `HAPPY_HARMONY_HOME/harmony-push/` 下保存加密的设备令牌，目录权限为 0700，密钥和数据库为 0600。重新打开应用、回到前台或 Push Kit 报告换发令牌时续期。最后一次成功续期后 30 天到期。每个实例使用单独的登录目录和状态目录。

服务从开始监听后读取 CLI 的新日志条目，只识别 1.1.9 已核对的 Codex 人工审批行。CLI 变更该行格式时需更新读取器。启动推送服务之前或服务停止期间已经产生的条目不会补发；在线期间华为投递失败最多重试 10 分钟。此适配器覆盖经典 Codex 本机审批，其他计算机和新版 Agent 的事件各自需要对应的事件源。华为接口返回成功表示云端接受，通知展示、锁屏和免打扰仍由手机系统决定。请求的通知分类是工作提醒（WORK）。需要相应的工作提醒配额时应在华为项目申请消息自分类权限；未批准会按华为默认分类及相应的每日限额处理。[华为投递接口](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/push-scenes-send/) · [响应码](https://developer.huawei.com/consumer/en/doc/harmonyos-references/push-scenariozed-api-response/)

## 本机验证

`node --test tests/push-companion.test.mjs` 使用临时 TLS 证书、临时 Happy 公私钥和合成审批条目，验证注册、重试、账户校验、令牌轮换、注销、加密存储和华为请求签名。测试只连接回环地址，独立校验 PS256 签名及 V3 JSON。华为云接单和锁屏到达需提供实际服务账户及匹配的真机安装包。
