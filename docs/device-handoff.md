# 换一台电脑做鸿蒙真机验收

本页保留 0.4.2 的交接记录。0.4.3 请使用[12 月 14–20 日多引擎真机验收与发布交接](weekly-device-e2e.md)。

2026-12-08 验收 Happy Harmony **0.4.2（1000005）**，包名 `org.happyharmony.demo`。这次用 USB 把应用装到手机，再用手机控制现有 Linux 服务器上的 Codex。**核心通过条件**是手机相机扫到服务器终端的二维码，手机收到任务完成回复，服务器上的 `proof.txt` 与本次随机生成的期望内容逐字节相同。

## 1. 在新电脑拉取仓库

电脑需要 Git、DevEco Studio、可登录的华为开发者账号和一根能传数据的 USB 线。测试手机需支持 HarmonyOS API 12 或以上。Linux 服务器需要 Bash、Git、Python 3、Happy CLI、已登录的 Codex CLI。手机和服务器都要能访问同一个 Happy relay。可以在新电脑上打开两个 SSH 窗口连接已有服务器。Codex 登录留在服务器上。

在新电脑终端执行以下命令。工程自带运行所需的 ArkWeb 资源，可以直接用 DevEco 打开。

```sh
git clone --config core.autocrlf=false --branch main https://github.com/soraaa013-ops/happy-harmony.git
cd happy-harmony
git rev-parse HEAD
```

把输出的提交号记入验收单。已通过服务器全量测试的应用代码基线为 `45e073211271adfdc6eefeca6f253ac3173f90a3`。本交接文档在其后加入。从仓库复制一份验收单到电脑的个人目录，记录实际结果。[真机验收单](device-acceptance.md) · [基线验证记录](validation.md)

## 2. 在新电脑安装到手机

1. 在 DevEco Studio 选择 **Open**，打开刚拉取的 **`happy-harmony/harmony/`**，其中有 `build-profile.json5`。等待工程同步；若 IDE 提示缺少 HarmonyOS SDK，按提示安装相应组件。
2. 在手机打开开发者选项和 USB 调试，连接数据线，解锁手机并确认调试授权。确认 DevEco 的运行设备列表出现这台手机。
3. 在 **File → Project Structure → Signing Configs** 登录华为开发者账号，选择自动调试签名和该手机。选中 **entry** 和这台设备，点 **Run**。个人调试签名由这台电脑生成。若手机已有旧版及重要草稿，先备份或改用测试设备。
4. 首次打开应用，点「不同意，仅阅读离线说明」，确认能阅读，再点「同意并使用」。欢迎页应出现「扫描服务器二维码」。记录机型、系统版本和安装方式。[DevEco 下载与自动签名说明](device-demo.md#安装到手机)

## 3. 在 Linux 服务器终端 A 生成二维码

SSH 登录平时运行 Codex 的用户。进入**服务器上**的 Happy Harmony 仓库根目录；若服务器尚无仓库，可在该机重做第 1 节的克隆。以下命令会创建独立 Happy 登录和空的 Git 测试目录。记录服务器的提交号，以及随后打印的「测试路径」和「手机要写入的内容」。

```bash
git rev-parse HEAD
command -v happy codex
codex login status
```

两条命令路径都应出现，Codex 应显示已登录。若缺少 Happy，仓库 README 有经验证版本的安装命令。使用自建 relay 时，先在 A 设置实际的 HTTPS `HAPPY_SERVER_URL`，并在手机「配对我的电脑 → 更多连接选项」填同一地址。使用默认 relay 可直接继续。[服务器准备](../README.md#安装与首次连接)

```bash
umask 077
qa_run=$(mktemp -d "${TMPDIR:-/tmp}/happy-harmony-phone.XXXXXX")
mkdir "$qa_run/project"
git -C "$qa_run/project" init -q
python3 -c 'import secrets; print("HH-" + secrets.token_hex(12))' > "$qa_run/expected.txt"
printf '测试路径 %s\n手机要写入的内容 ' "$qa_run"
cat "$qa_run/expected.txt"
HAPPY_HARMONY_HOME="$qa_run/happy" ./scripts/start-codex.sh "$qa_run/project"
```

首次选择 **Mobile App**。让二维码在新电脑的 SSH 窗口完整显示，保持终端 A 运行。测试目录和登录目录会保留到本轮验收结束，方便复查。

## 4. 手机扫码，终端 B 核对结果

1. 手机欢迎页点「扫描服务器二维码」。先取消一次，再点一次，用系统相机扫 A 的码。记录权限提示和扫码结果。这个入口对应经典 Happy CLI；「Happy Agent」使用另一种配对码。
2. 手机进入会话列表后，选择路径以本次 `happy-harmony-phone.…/project` 结尾的在线会话。发送下方指令，**把方括号整段换成 A 打印的实际值**。如果出现工具审批，核对路径和操作，选择单次允许。

   > 请在当前目录创建 proof.txt，只写一行「[本次 HH- 开头的完整内容]」，去掉引号，行末保留一个换行。完成后回复文件名。

3. 手机收到回复后，在连接**同一台服务器**的终端 B 执行以下命令。在提示处粘贴 A 打印的完整测试路径并回车。

```bash
read -r -p '请粘贴终端 A 打印的测试路径：' qa_run
cmp "$qa_run/expected.txt" "$qa_run/project/proof.txt" && echo '通过：文件逐字节一致'
git -C "$qa_run/project" status --short
```

看到「通过：文件逐字节一致」后，在验收单分别记录相机扫码、在线目录、手机回复和文件比对的实际结果。随后按验收单完成单次审批的拒绝/允许、Wi-Fi 与移动网络切换、冷启动和草稿恢复。记录未触发审批时使用的权限模式。[扩展验收步骤及结果栏](device-acceptance.md#审批切网与冷启动)

## 5. 遇到阻塞时

| 现象 | 下一步 |
| --- | --- |
| DevEco 看不到手机 | 解锁手机并确认 USB 调试授权，换一根数据线或 USB 接口。可以在已配置 HDC 的电脑运行 `hdc list targets`。 |
| 能识别手机，安装时报签名错误 | 核对运行目标与自动签名绑定的设备是否相同，保留 IDE 的错误码；检查是否已有其他签名的同包名版本。此时先保留已有数据。 |
| 没有二维码、二维码过期 | 查看 A 是否进入了本轮独立 Happy 登录的 Mobile App 步骤。未完成授权时可退出该次命令，用同一测试路径重新运行。已完成授权时先在手机查看会话。 |
| 相机无法识别或扫码后无会话 | 调整终端字号，使二维码完整可见；核对手机和 CLI 的 relay、终端授权状态、在线会话路径。可粘贴终端链接作对照，并单独记录相机结果。 |
| 手机收到回复，但文件缺失或比对失败 | 对照会话标题、终端 A 和 B 的测试路径；查看 A 的 Codex 输出和手机端待审批请求。保留 `cmp` 的结果，在该测试目录继续排查。 |

结束时在 A 按 Ctrl+C 退出测试会话。如要停止本次测试账户的 daemon，在仍保有 `qa_run` 的 B 执行 `HAPPY_HOME_DIR="$qa_run/happy" happy daemon stop`。将结果保存在自己的验收单。反馈问题时附提交号、机型、系统版本、失败步骤和脱敏错误信息；遮盖二维码、配对链接、恢复密钥与设备标识。

## 验完以后

该候选在服务器上通过 87 项 Node、103 项 Chromium 和 2 项 Go 测试；Happy CLI 1.1.9 和 1.2.8 都完成过真实 Codex 写文件。明天补上的是物理安装、系统相机、ArkWeb、系统权限和设备网络切换的证据。USB 验收通过后，发行人按发布交接办理正式签名、运营者与隐私资料、适用地区备案及送审，再从应用市场进行一次普通用户下载安装验收。[发布交接](release-week.md) · [功能覆盖与待验项](mobile-parity.md)
