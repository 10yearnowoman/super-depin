# 得聘飞书招聘表同步（只读验收阶段）

当前两个云端入口都只读取飞书表。定时预检默认关闭。尚未验收长期刷新或生产同步。

## 运行顺序

1. 在可信本地环境核验官方 lark-cli v1.0.99、应用配置、最小用户权限和刷新能力。源表只授予读权限。Windows 原生 DPAPI 状态不能靠复制目录迁移。使用 Linux 独立目录并先验证在干净环境恢复后可以读取。禁止在 Runner 发起设备授权。
2. 在私有 Linux 会话中使用下方 bootstrap.sh 生成双目录加密包。检查目录不含无关文件。将密文的 Base64 值安全配置到 LARK_AUTH_STATE_BLOB，最长 49152 字符。密钥 LARK_AUTH_STATE_KEY 必须是匹配的 64 位十六进制值。凭据、密文、密钥和招聘数据不得提交或输出。配置 SOURCE_BASE_TOKEN 和 SOURCE_TABLE_ID。
3. 在 main 手动运行 feishu-auth-probe.yml。首次或重新授权时，使用新生成的 BLOB 并显式选择 bootstrap。常规运行不要选择。第一个 Runner 读取至多 10 行，第二、三个必须精确命中本次尝试上一台保存的缓存。失败后重跑整个探头，不能只重跑后半段。push 成功仅代表配置格式检查。
4. 配置 TARGET_BASE_TOKEN 和 TARGET_TABLE_ID。手动运行 main 上的 feishu-sync.yml，核对计划、删除量、关联、选项、容量及 blocked。目标主字段必须是明确标注的专用文本字段，不能与源字段同名。源记录ID、同步状态为保留文本字段。只支持父记录自关联。读取权限不证明写入权限。
5. 如需每小时第 17 分钟执行只读计划，将仓库变量 FEISHU_PLAN_SCHEDULE_ENABLED 设为 true。默认关闭。当前版本没有云端写入入口。

两个工作流串行使用同一身份的 v3 加密缓存。旧 v1、v2 缓存不自动导入。缓存可能被清理，初始 BLOB 可能因刷新轮换失效。缺失、损坏或撤销时停止，检查授权并按需重新授权。不能将三次短时读取作为实际续期证据。必须另行验证刷新后跨 Runner 恢复、保存失败告警和灾难恢复。

## 本地验证

Linux / Node.js 22，执行 `node --test depin-feishu-sync/sync.test.mjs`。使用模拟 CLI 和独立临时目录，无需真实账号。

`node depin-feishu-sync/sync.mjs --dry-run` 需要真实读取权限。省略参数也只生成计划。只读模式不调用记录写入接口，但 CLI 可能更新本地 OAuth 状态。暂定保护阈值为新增删除标记超过 100 条或已映射记录的 5%。源表为空、字段缺失可能清空数据或时间精度丢失均阻断。删除仅标记待确认删除。

历史写入逻辑保留，仅本地显式 --apply 且进程启动前 FEISHU_SYNC_WRITE_ENABLED=true 才可能运行。当前未经生产验收，禁止在取得计划确认前启用。多批写入不具备事务回滚能力。

## 授权验收边界

PR 的 fixture-1 到 fixture-3 只使用公开测试密钥和模拟序号，缓存前缀为 feishu-test-，与生产隔离。通过仅证明加密文件可以跨 Runner 传递。真实探头仍需独立验证。每次真实保存后必须精确回读并核对密文摘要。失败时按授权状态不确定处理，暂停后续调度。缓存回读不等于持久备份。

首次登录以 v1.0.99 的 JSON 结果为准。必须同时确认 authorization_complete、三项读取权限、无缺失权限和 refresh_token_issued=true。失败时禁止将该目录作为初始化状态。GitHub Actions 禁止登录。Codespaces 的浏览器交接、密钥配对和真实登录状态迁移尚未通过验收，暂不部署。

## 首次授权工具（供受控验收）

仅在已审查的固定提交、私有 Linux x86_64 终端使用。关闭录屏、终端共享和代理输入记录。不得将凭据粘贴给代理。确认已有自建应用发布，开启用户令牌刷新、具备表、字段、记录读取权限。使用专用、无其他登录的应用及账号。暂停计划任务并保证没有其他会话刷新同一份授权。

1. 在仓库根目录运行 `bash depin-feishu-sync/bootstrap.sh --check`。只下载并校验固定 CLI，检查版本、初始化参数和可用浏览器启动器，不登录。Codespaces 必须先验证浏览器能打开官方站点。如缺少启动器、环境不可信或存在硬件绑定，停止。禁止关闭 DPoP 或绕过设备绑定。
2. 仅在用户明确准备登录且安全持有现有密钥时运行 `bash depin-feishu-sync/bootstrap.sh --prepare`。本人在私有终端输入已有密钥、已有应用 ID 和 App Secret。使用官方浏览器完成授权。禁止新建应用。若密钥遗失，停止，先独立审核密钥轮换。工具不替换 KEY。成功后只输出加密文件路径。失败时删除临时工作目录。异常强制终止后应检查并清理残留临时目录。
3. 脚本使用独立 CONFIG_DIR 和 DATA_DIR，仅打包 config/config.json 和 data/lark-cli。检查单个飞书应用、用户、密钥文件、应用和用户加密条目，解密到新目录并执行 config show。仅证明配置能读。真实跨机令牌、DPoP 和续期仍需独立验证。
4. 用户授权上传后，仅在已有目标仓库 Secrets 管理权限的可信终端运行 `bash depin-feishu-sync/upload-bootstrap.sh /tmp/depin-export.XXXXXXXX/bootstrap.blob`，替换为实际输出路径。通过 gh 的标准输入仅设置缺失的 BLOB。无权限时停止，不扩大 Codespaces 默认权限。若 BLOB 已存在则停止，单独审核轮换。检查和上传不是原子操作，期间不能并行配置 Secrets。
5. 合并后，在 main 手动运行探头，仅勾选 check_pair。确认 key_pair_verified=true，此模式不读取飞书、不写缓存。校验失败时不得开启 bootstrap 或反复覆盖密钥。配对成功后删除临时密文。首次真实探头取消 check_pair，勾选 bootstrap。再次运行时两项都关闭，确认 v3 缓存恢复。核验后清理临时 Codespace。旧 BLOB 不能保证刷新后继续有效。
