# 得聘飞书招聘表同步（只读验收阶段）

当前两个云端入口都只读取飞书表。定时预检默认关闭。尚未验收长期刷新或生产同步。

## 运行顺序

1. 在可信本地环境核验官方 lark-cli v1.0.99、应用配置、最小用户权限和刷新能力。源表只授予读权限。Windows 原生 DPAPI 状态不能靠复制目录迁移。使用 Linux 独立目录并先验证在干净环境恢复后可以读取。禁止在 Runner 发起设备授权。
2. 仅在可信本地使用 auth-state.mjs 的 seal 命令打包专用 CLI 状态目录。检查目录不含无关文件。将密文的 Base64 值安全配置到 LARK_AUTH_STATE_BLOB，最长 49152 字符。密钥 LARK_AUTH_STATE_KEY 必须是匹配的 64 位十六进制值。凭据、密文、密钥和招聘数据不得提交或输出。配置 SOURCE_BASE_TOKEN 和 SOURCE_TABLE_ID。
3. 在 main 手动运行 feishu-auth-probe.yml。首次或重新授权时，使用新生成的 BLOB 并显式选择 bootstrap。常规运行不要选择。第一个 Runner 读取至多 10 行，第二、三个必须精确命中本次尝试上一台保存的缓存。失败后重跑整个探头，不能只重跑后半段。push 成功仅代表配置格式检查。
4. 配置 TARGET_BASE_TOKEN 和 TARGET_TABLE_ID。手动运行 main 上的 feishu-sync.yml，核对计划、删除量、关联、选项、容量及 blocked。目标主字段必须是明确标注的专用文本字段，不能与源字段同名。源记录ID、同步状态为保留文本字段。只支持父记录自关联。读取权限不证明写入权限。
5. 如需每小时第 17 分钟执行只读计划，将仓库变量 FEISHU_PLAN_SCHEDULE_ENABLED 设为 true。默认关闭。当前版本没有云端写入入口。

两个工作流串行使用同一身份的 v2 加密缓存。旧 v1 缓存不自动导入。缓存可能被清理，初始 BLOB 可能因刷新轮换失效。缺失、损坏或撤销时停止，检查授权并按需重新授权。不能将三次短时读取作为实际续期证据。必须另行验证刷新后跨 Runner 恢复、保存失败告警和灾难恢复。

## 本地验证

Linux / Node.js 22，执行 `node --test depin-feishu-sync/sync.test.mjs`。使用模拟 CLI 和独立临时目录，无需真实账号。

`node depin-feishu-sync/sync.mjs --dry-run` 需要真实读取权限。省略参数也只生成计划。只读模式不调用记录写入接口，但 CLI 可能更新本地 OAuth 状态。暂定保护阈值为新增删除标记超过 100 条或已映射记录的 5%。源表为空、字段缺失可能清空数据或时间精度丢失均阻断。删除仅标记待确认删除。

历史写入逻辑保留，仅本地显式 --apply 且进程启动前 FEISHU_SYNC_WRITE_ENABLED=true 才可能运行。当前未经生产验收，禁止在取得计划确认前启用。多批写入不具备事务回滚能力。

## 授权验收边界

PR 的 fixture-1 到 fixture-3 只使用公开测试密钥和模拟序号，缓存前缀为 feishu-test-，与生产隔离。通过仅证明加密文件可以跨 Runner 传递。真实探头仍需独立验证。每次真实保存后必须精确回读并核对密文摘要。失败时按授权状态不确定处理，暂停后续调度。缓存回读不等于持久备份。

首次登录以 v1.0.99 的 JSON 结果为准。必须同时确认 authorization_complete、三项读取权限、无缺失权限和 refresh_token_issued=true。失败时禁止将该目录作为初始化状态。GitHub Actions 禁止登录。Codespaces 的浏览器交接、密钥配对和真实登录状态迁移尚未通过验收，暂不部署。
