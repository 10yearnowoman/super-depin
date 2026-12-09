# Cloudflare Pages 的299测评接入

## 代码路径

- `GET /assessment`：构建时从 `assessment/student-source/index.html` 同步到 `public/assessment/index.html`，继续使用原104题页面。
- `POST /api/assessment/submit`：Pages Function 在服务端校验版本、同意、104题答案与资料，计分后把整份档案以 AES-GCM 密文写入 D1；学生收到的响应只有访问码与提交时间。
- `POST /api/customer/assessment/resolve`：由 `functions/api/customer/assessment/resolve.ts` 处理，要求得聘 Agent 的 `preview_session`。它不使用企业微信 `crm_session`，也不调用 FastAPI。未登录时返回 `agent_session_required`。`functions/api/customer/[[path]].ts` 仍是其他客户接口的企微入口，不承接这条更具体的解析路由。
- `/api/generate`：沿用当前 `career_script` 与 DeepSeek Functions；测评页面只向其填入必要背景、19维摘要及顾问输入，不发送访问码或104题原始答案。

Cloudflare 使用 `database/003_assessment.sql` 的新增表。学生资料、答案和评分存入同一加密记录；访问码摘要唯一，重复提交用 `submission_key` 幂等，提交记录和审计事件用 D1 `batch()` 原子写入。计分代码读取原104题题库元数据；`scripts/check-assessment-score-parity.mjs` 用32组测试答案与原 Python `questions.py` 逐项核对结果及 P0 访问码派生格式。

## Pages 配置前置条件

代码沿用 `CRM_DB` D1 binding 作为现有员工会话与测评表的数据库。它不要求把本地 SQLite 历史数据导入云端。正式配置应分别检查 Preview 与 Production：Preview 测试不能指向 Production D1；Production 的绑定应是已确认的业务 D1。若账户没有合适的 D1，需要新建数据库；本次代码没有创建云资源或执行远端迁移。

运行 Pages Functions 还需在服务端配置现有员工身份能力的变量/Secrets，以及新测评专用 `ASSESSMENT_ACCESS_CODE_SECRET`。加密所需的 `CUSTOMER_DATA_KEYS` 与 `CUSTOMER_ACTIVE_KEY_ID` 必须保持在 Worker 环境，不能出现在前端、公开仓库或构建产物。`DEEPSEEK_API_KEY` 保持现有配置，不由此功能改写。

若 D1 是新数据库，先按既有员工身份实现应用 `database/002_customer_context.sql`，再应用 `database/003_assessment.sql` 与 `database/004_agent_access_attempts.sql`；若已存在员工表，只应用尚缺的迁移。`003` 和 `004` 全部为 `CREATE ... IF NOT EXISTS`，不删除或重置旧表。`CRM_DB` 已绑定但缺少 `004` 时，登录返回 `agent_access_rate_limit_schema_missing`，访问码不会被静默判错，也不会发会话。缺少 `003` 时，提交和解析返回 `assessment_schema_missing`。远端迁移只应针对明确选中的 Preview/Production 数据库执行。岗位库是可选的 `PRIVATE_JOBS` 绑定，迁移为 `database/001_private_jobs.sql` 与 `database/005_industry_reference.sql`；未绑定不是“库内零条匹配”。

## 本地与历史数据边界

本地开发仍可使用 `http://127.0.0.1:8765` FastAPI 和原 SQLite；Node 代理只绑定回环地址。Pages 上的顾问解析走 Agent 会话和 D1，不要求先登录企业微信。原 SQLite、原记录和旧访问码继续留在本机；它们不能通过 Pages 查到，因为本轮不上传旧数据。Cloudflare 新记录由 Pages 专用 Secret 签发；改动该 Secret 会使云端已发访问码无法解析，部署配置必须保持稳定。

`npm run build` 会把 `CF_PAGES_COMMIT_SHA` 或 `GITHUB_SHA` 写入 `functions/_generated/build-meta.ts`，`GET /api/health` 返回 `build_commit` 与 `build_source`。本地构建没有这些变量时来源是 `local`。`.github/workflows/pages-ci.yml` 在推送和 Pull Request 上只测试和构建；只有手动选择 preview 才会部署 Preview 别名，选择 production 会失败。不要把 Production 部署交给这条工作流。

Preview 验收只使用虚构测试答卷，不使用真实学生访问码或资料；确认 Preview 的 D1 与 DeepSeek 配置独立后，才可发布。若必须创建 D1 或改动账户 Secrets，先由项目负责人确认资源和配置；本文档不授权创建资源、导入数据或更换 Secrets。
