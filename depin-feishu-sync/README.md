# 得聘飞书招聘表同步

常规任务读取飞书表，首次总表导入使用单独的手动操作。

## 首次写入招聘岗位总表

1. 在飞书开放平台准备一个专门写入总表的企业自建应用。进入「权限管理」，选择应用身份的「新增记录」（`base:record:create`）和「更新记录」（`base:record:update`）。发布包含这两项权限的版本，如企业要求则由管理员审批。
2. 打开「DEPIN CAREER｜招聘岗位数据库」，在「更多」中选择「添加文档应用」，添加上一步的应用并授予编辑权限。如果启用了高级权限，把可新增、可编辑的范围限定在「招聘岗位总表」。源表、归档和总表回读由原来的用户身份负责。
3. 在 GitHub 仓库 Settings → Environments 中建立 `feishu-master-write`，部署分支限制为本次核对分支 `cursor/feishu-history-check-dfad`。在 Environment secrets 保存 `FEISHU_WRITER_APP_ID` 和 `FEISHU_WRITER_APP_SECRET`，值来自写入应用的「凭证与基础信息」。仅将密钥输入 GitHub 的 Secret 输入框。
4. Actions → Feishu hiring sync → Run workflow，选同一分支，operation 选 `import-master`。可在同一仓库用 `gh workflow run feishu-sync.yml --ref cursor/feishu-history-check-dfad -f operation=import-master` 发起相同的手动运行。若 Environment 配置了审批，请核对分支和提交后批准。
5. 任务读取最新源表和归档，保留暂缓项，以稳定主键分批写入，只补已确认的关联。查看日志末尾的 `master_verified: true`、`created`、`verified_business_rows` 和 `verified_total_rows`，并确认整个任务最终成功。若中途失败，先看日志，再用同一提交重跑：已核实的相同行会跳过，发现冲突会停止。

## 总表预检和保护

- 手动选择 `plan`。工作流内统一设置 `FEISHU_HISTORY_EXPECTED_ROWS=8964`，不再读取同名旧仓库变量。归档最晚开始日来自仓库变量 `FEISHU_HISTORY_EXPECTED_CUTOFF`，本次核对为 2026-10-02。每次都会比对归档快照的实际行数与最晚日期。
- 首次导入和定时同步都按北京时间从 2026-02-25 开始筛选新岗位。已有空行、人工行和过期行占用容量，不能靠删除它们腾空间。总表路径禁止物理删除，独立的历史归档清理不属于同步步骤。
- 对已绑定、状态正常的岗位，确认来源消失或失去有效日期后仅标记「待确认删除」。先完成正常写入和关联复核，再标记和回读。超过 100 条或绑定行的 5% 则拦截。重新出现且原绑定一致的有效岗位可恢复正常。
- 先核对 `master_snapshot`、`master_preview` 与 `blocked`。只读任务成功表示计算完成，`blocked=true` 时不能导入。`option_stats.column` 按代码中业务列编号，1 为公司、2 为公司行业、3 为招聘类型、4 为工作地点、7 为是否免笔试、11 为届次、12 为学历要求。缺失选项或不兼容选择值会拦截写入。无 `target_limits` 数据时需另核对平台额度，不能把程序上限当作飞书实际额度。
- 任务合并到 main 且确认环境允许 main 后，只有将仓库变量 `FEISHU_MASTER_DAILY_ENABLED` 设为 `true` 才运行每日正式同步，计划时间为北京时间 03:17。默认关闭。读取 OAuth 和临时写入身份隔离。

## 运行顺序

1. 在可信本地环境核验官方 lark-cli v1.0.99、应用配置、最小用户权限和刷新能力。源表只授予读权限。Windows 原生 DPAPI 状态不能靠复制目录迁移。使用 Linux 独立目录并先验证在干净环境恢复后可以读取。禁止在 Runner 发起设备授权。
2. 在私有 Linux 会话中使用下方 bootstrap.sh 生成双目录加密包。遗失初代密钥时按下方 V2 迁移步骤操作。检查目录不含无关文件。将密文的 Base64 值安全配置到 LARK_AUTH_STATE_BLOB_V2，最长 49152 字符。密钥 LARK_AUTH_STATE_KEY_V2 必须是匹配的 64 位十六进制值。凭据、密文、密钥和招聘数据不得提交或输出。配置 SOURCE_BASE_TOKEN 和 SOURCE_TABLE_ID。
3. 在 main 手动运行 feishu-auth-probe.yml。首次或重新授权时，使用新生成的 BLOB 并显式选择 bootstrap。常规运行不要选择。第一个 Runner 读取至多 10 行，第二、三个必须精确命中本次尝试上一台保存的缓存。失败后重跑整个探头，不能只重跑后半段。push 成功仅代表配置格式检查。
4. 配置 TARGET_BASE_TOKEN 和 TARGET_TABLE_ID。手动运行 main 上的 feishu-sync.yml，核对计划、删除量、关联、选项、容量及 blocked。目标主字段必须是明确标注的专用文本字段，不能与源字段同名。源记录ID、同步状态为保留文本字段。只支持父记录自关联。读取权限不证明写入权限。
5. 手动运行选择 plan 时只做预检。

两个工作流串行使用同一身份的 v4 加密缓存。旧 v1 至 v3 缓存不自动导入。缓存可能被清理，初始 BLOB 可能因刷新轮换失效。缺失、损坏或撤销时停止，检查授权并按需重新授权。不能将三次短时读取作为实际续期证据。必须另行验证刷新后跨 Runner 恢复、保存失败告警和灾难恢复。

## 字段预检诊断

先看两条 `schema_side` 的 `field_count` 和 `field_total`。v1.0.99 的 `+field-list` 返回一页字段和总数。字段清单缺失、为空或不完整时会在读取记录前停止。再看 `schema_check` 的布尔值和计数。诊断不包含字段名、选项值、表标识或行内容。

- 若目标表 v3 字段清单完全没有 `primary` 和 `is_primary` 标记，使用同一官方 CLI 和用户身份执行只读 `GET /open-apis/bitable/v1/apps/{app_token}/tables/{table_id}/fields`。逐页核对两份清单的全部字段 ID 和名称，要求 v1 唯一标记的索引列在两份清单中都为文本。成功后打印 `schema_check=bitable_v1` 的 JSON 统计，再执行原有字段校验。不会根据名称或列顺序猜测主字段。
- `schema_primary_missing` 表示缺少可验证的主字段。若 v3 有标记但全为 false，直接阻断。`schema_index_*` 表示补充核验的清单或分页异常。接口无权限时也停止，禁止自动扩大授权。
- `schema_primary_invalid` 或 `schema_primary_multiple` 表示标记格式不正确、相互矛盾或多个字段同时被标记。
- `schema_primary_collision`、`schema_primary_reserved`、`schema_reserved_collision` 分别对应主字段与源字段、主字段与辅助字段、源字段与保留字段之间的名称冲突。
- `schema_mismatch` 报告缺失字段数和不兼容字段数。其他 `schema_source_*`、`schema_target_*` 错误指明问题所在表。

## 本地验证

Linux / Node.js 22，执行 `node --test depin-feishu-sync/*.test.mjs`。使用模拟 CLI 和独立临时目录，无需真实账号。

`node depin-feishu-sync/sync.mjs --dry-run` 需要真实读取权限。省略参数也只生成计划。只读模式不调用记录写入接口，但 CLI 可能更新本地 OAuth 状态。暂定保护阈值为新增删除标记超过 100 条或已映射记录的 5%。源表为空、字段缺失可能清空数据或时间精度丢失均阻断。删除仅标记待确认删除。

历史写入逻辑保留，仅本地显式 --apply 且进程启动前 FEISHU_SYNC_WRITE_ENABLED=true 才可能运行。当前未经生产验收，禁止在取得计划确认前启用。多批写入不具备事务回滚能力。

## 授权验收边界

PR 的 fixture-1 到 fixture-3 只使用公开测试密钥和模拟序号，缓存前缀为 feishu-test-，与生产隔离。通过仅证明加密文件可以跨 Runner 传递。真实探头仍需独立验证。每次真实保存后必须精确回读并核对密文摘要。失败时按授权状态不确定处理，暂停后续调度。缓存回读不等于持久备份。

首次登录以 v1.0.99 的 JSON 结果为准。必须同时确认 authorization_complete、三项读取权限、无缺失权限和 refresh_token_issued=true。失败时禁止将该目录作为初始化状态。GitHub Actions 禁止登录。Codespaces 的浏览器交接、密钥配对和真实登录状态迁移尚未通过验收，暂不部署。

## 首次授权工具（供受控验收）

仅在已审查的固定提交、私有 Linux x86_64 终端使用。关闭录屏、终端共享和代理输入记录。不得将凭据粘贴给代理。确认已有自建应用发布，开启用户令牌刷新、具备表、字段、记录读取权限。使用专用、无其他登录的应用及账号。暂停计划任务并保证没有其他会话刷新同一份授权。

### 初代 KEY 遗失且没有历史 BLOB 时

1. 确认飞书应用已发布且审核生效，具备三项用户读取权限和刷新能力。独立检出受审核的 PR 提交，不要在其他业务的工作区中运行。仅使用已获授权的私有环境。Codespaces 默认 GitHub 身份可能无权管理仓库 Secrets。
2. 在仓库根目录运行 `bash depin-feishu-sync/bootstrap.sh --check-rotation`。该命令核验源表 Secret 名称、V2 空位、固定版本 CLI 和浏览器启动器。不发起 OAuth，不保证写入权限。没有 Secrets 管理权限、无法交接浏览器、已有旧 BLOB 或已有任一 V2 条目时停止，禁止通过给公共工作流添加权限解决。
3. 有权配置仓库且用户本人在场时，在不会被代理记录的私有终端运行 `bash depin-feishu-sync/bootstrap.sh --rotate`。本人输入 PREPARE，隐藏输入已有应用 ID 与 App Secret，浏览器完成授权。工具在内存生成 32 字节随机密钥，不读取或覆盖旧 Secret。授权和加密回读成功后，ROTATE 确认添加 LARK_AUTH_STATE_KEY_V2，UPLOAD 确认添加 LARK_AUTH_STATE_BLOB_V2。检查和上传不是原子事务，切勿并行操作。仅加密输出保留在私有临时目录。旧密钥不能解密新包，新密钥也无法找回历史凭据。
4. 如果只写入 KEY_V2，保留原加密输出，核对它确实来自本次已成功写入密钥的终端。确认无并发修改且 BLOB_V2 仍缺失时，使用 `bash depin-feishu-sync/upload-bootstrap.sh /tmp/depin-export.XXXXXXXX/bootstrap.blob` 续传原文件。不得重新生成。如果未能确定密钥上传结果、丢失密文或发现其他冲突，请停止并审核。已存在完整 V2 时跳过新建，使用 check_pair 验证。不打印任何凭据。
5. 两项 V2 都准备好后，再由部署负责人审核合并。此版本的云端工作流只认 V2，不自动回退。首次在 main 手动运行探头，仅开启 check_pair，确认 key_pair_verified=true，真实探头全部跳过。此模式只验证密钥和包结构，不能证明飞书授权。验证失败立即停止。成功后清理本次临时输出。
6. 首次真实只读探头取消 check_pair，开启 bootstrap。确认三台 Runner 均成功且 oauth_ciphertext_readback=verified。第二次运行时两项都关闭，验证 v4 缓存恢复。不要重放已经轮换的 BLOB。真实续期必须跨令牌到期另验。未经批准禁止启用计划任务、写入目标表或清理旧 Secrets。

### 工具边界

脚本隔离 CLI 配置与 Linux 密钥目录，只封装 config/config.json 和 data/lark-cli。解密至新目录并运行 config show 不代表真实跨机令牌可用。浏览器无法安全打开、硬件绑定阻止迁移时应停止，不降低 DPoP 安全性。强制中止后检查本次会话的临时目录并安全清理。仅在另有受控 V2 密钥备份时才可使用 --prepare 离线准备密文；该命令不适用于初代 KEY 丢失场景。
