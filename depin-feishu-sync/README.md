# 得聘飞书招聘表同步

此目录复用已完成全量同步与回读核验的 Node.js 同步程序，不重新实现业务逻辑。源表只读；目标表以源记录 ID 去重并增量更新。源表删除会标记“待确认删除”，不物理删除目标记录。源数据快照不完整或校验失败时，程序会在写入前停止并保留目标数据。

## GitHub Actions

工作流位于 `.github/workflows/feishu-sync.yml`，每小时运行，并支持手动触发。普通定时运行会恢复 OAuth 状态、运行同步、加密并保存更新后的状态。通过手动运行并将 `reauthorize` 设为 `true`，可以初始化或重新授权飞书用户身份。

在仓库 **Settings → Secrets and variables → Actions** 配置以下 Secrets：

- `SOURCE_BASE_TOKEN`：源 Base 标识
- `SOURCE_TABLE_ID`：源数据表 ID
- `TARGET_BASE_TOKEN`：得聘目标 Base 标识
- `TARGET_TABLE_ID`：得聘目标数据表 ID
- `LARK_AUTH_STATE_KEY`：32 字节随机值的 64 位十六进制字符串，用于加密 OAuth 状态

Base 和数据表标识来自本机被忽略的 `.env`，不得提交到仓库。官方 lark-cli 使用其内置 OAuth 客户端；本流程不需要自定义 App Secret。不要把 Access Token、Refresh Token、App Secret 或招聘数据写入仓库或日志。

## OAuth 续期与持久化

官方 lark-cli 在访问令牌临近过期时自动刷新，并更新本机用户令牌存储。Linux 上该存储包含 AES-GCM 密文与主密钥文件。每次 Actions 运行会把整个 CLI 状态目录再用 `LARK_AUTH_STATE_KEY` 做 AES-256-GCM 外层加密，再存入 GitHub Actions Cache；下一次运行先恢复并解密。密钥只存在 Actions Secrets，缓存只包含密文。并发组串行运行，避免两个任务同时刷新并覆盖轮换后的 Refresh Token。同步失败时也会保存已更新的凭据。

缓存按 GitHub 默认保留策略维护，计划每小时运行可持续刷新缓存。缓存缺失/被清理或 OAuth 被撤销后，手动运行工作流并勾选 `reauthorize`，完成飞书官方设备授权即可恢复。

## 日志与安全

每次执行写入 `logs/sync.jsonl`，包含时间、源/目标数量、增量数量和安全错误摘要，不含招聘记录内容；工作流把日志作为 7 天保留的 Actions artifact。同步会在源表和目标表分页读取、修订号、字段结构和容量预检通过后才开始写入；写后会回读核验。进程锁、记录 ID 去重、失败保护和删除待确认标记均由原程序保留。

`.env`、日志、临时数据、OAuth 状态及密钥都不会提交。
