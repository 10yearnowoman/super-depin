# Cloudflare Pages 上线前最终清单

## 当前部署记录（2026-12-07）

本文件后半部分保留早期准备记录，其中的提交号、分支名和“简历匹配方案仍是云端入口”不再描述当前工作台。当前可追溯路径是：

- 仓库根目录 `wrangler.toml` 只记录 Pages 项目名 `super-depin`、`compatibility_date` 和 `pages_build_output_dir = "dist"`。数据库 ID 与 Secrets 不写进这个文件，继续留在 Cloudflare 控制台。
- `npm run build` 生成前端、同步 `/assessment`，并在设置了 `CF_PAGES_COMMIT_SHA` 或 `GITHUB_SHA` 时把提交写入 `functions/_generated/build-meta.ts`。`GET /api/health` 的 `build_commit` / `build_source` 用来区分本次构建来自 Pages、GitHub Actions 还是本地。
- `.github/workflows/pages-ci.yml` 在 push 和 pull request 上运行测试与 `npm run check:deploy`，不部署。手动运行且目标为 preview 时，才用 `wrangler pages deploy` 发到 `preview-<commit>` 别名。目标为 production 时工作流直接失败。
- 顾问解析是 `POST /api/customer/assessment/resolve`，校验得聘 Agent 会话。它不是企业微信登录。
- 本文件不表示 Production 已经发布，也不授权修改 Production Secrets 或 D1。发布前仍要记录当前 Production deployment id，并只对选中的数据库应用尚缺的 `003`、`004`，以及在决定启用岗位库后才应用 `001` 和 `005`。

## 早期记录（2026-11-11，仅供对照）

本段以下的旧结论不能证明当前 Cloudflare 项目、绑定、Secrets 或生产部署状态。不要把旧提交 `a7ccd71` 或已移除的简历匹配按钮当作当前云端行为。

Cloudflare Pages 使用根目录 `functions/` 的文件路径生成 Pages Functions 路由；本项目的 `functions/api/health.ts`、`functions/api/generate.ts` 与 `functions/api/preview.ts` 分别对应 `/api/health`、`/api/generate` 与 `/api/preview`。参考：[Pages Functions 入门](https://developers.cloudflare.com/pages/functions/get-started/) 和 [Functions 路由](https://developers.cloudflare.com/pages/functions/routing/)。

## Pages 配置

| 项目 | 配置 |
|---|---|
| GitHub 仓库 | `https://github.com/10yearnowoman/super-depin.git`（当前公开；P1 工作区改动尚未推送） |
| 生产分支 | 旧记录为 `main`；本轮未能在 Cloudflare 控制台核实 |
| 根目录 | `/`（仓库根目录） |
| 构建命令 | `npm run build` |
| 输出目录 | `dist` |
| Node.js | 18+；需能执行 `node`、`npm` 与项目依赖 |
| Functions 目录 | 根目录 `functions/`，不要放入 `dist/` |

React/Vite 的 Pages 默认组合也是 `npm run build` + `dist`，见 [Cloudflare Vite 部署说明](https://developers.cloudflare.com/pages/framework-guides/deploy-a-vite3-project/)。

## 必须配置的环境变量/Secret

- `DEEPSEEK_API_KEY`：Cloudflare Pages Production 与 Preview 均配置为 Secret；只在 Functions Runtime 读取，不能写入前端代码、仓库或构建输出。
- `DEEPSEEK_MODEL`：可选，未配置时使用 `deepseek-v4-flash`；配置后可覆盖默认模型。
- `DEEPSEEK_BASE_URL`：可选，默认为 `https://api.deepseek.com`。
- `ALLOWED_ORIGIN`：如需限制自定义域名，可配置为完整的站点 Origin；同源部署可不配。
- `PREVIEW_ACCESS_CODE`：如需保护 Preview 环境则配置；配置后 `/api/generate` 需要预览会话 Cookie。
- `PREVIEW_PROTECTION_DISABLED`：仅在明确需要关闭 Preview 保护时设为 `true`，生产环境不建议关闭。
- `ASSESSMENT_ACCESS_CODE_SECRET`：新 Cloudflare 测评访问码专用 Secret。需在 Preview 与 Production 各自稳定配置；不要复用本地访问码密钥或把它放入 Vite 环境变量。
- `CUSTOMER_DATA_KEYS`、`CUSTOMER_ACTIVE_KEY_ID`：现有员工身份数据加密配置；Pages D1 测评档案依赖服务端加密。沿用现有值，缺失时不得开放档案读取。

不把任何 `.env`、`.env.local`、`.dev.vars` 内容复制到 Pages 构建变量；生产密钥使用 Cloudflare 的 Secret 配置入口。

## 云端会进入的范围

- `dist/`：Vite 生成的静态前端资产（本地 Git 忽略，Pages 构建时生成）。
- `functions/api/health.ts`、`functions/api/generate.ts`、`functions/api/preview.ts`：实际 HTTP 路由；其中 `/api/preview` 用于建立预览访问 Cookie。
- `functions/_lib/` 与 `functions/types.ts`：校验、访问保护、限流、HTTP 响应、DeepSeek 调用和运行时类型。
- `functions/_generated/runtime-knowledge.ts`：由 `node scripts/build-runtime-knowledge.mjs` 在构建前从显式白名单生成的公开知识包。
- 运行时知识包中的公开 `agent/system/`、`agent/knowledge/`、`agent/examples/` 选定文件和 `agent/knowledge/public-product-config.json`。

运行时不会使用 Node 文件系统读取知识，也不会使用 `process.env` 读取密钥；模型调用通过 Pages `context.env.DEEPSEEK_API_KEY` 完成。

## 只允许本地使用的范围

- `.env`、`.env.local`、`.dev.vars` 及其中的任何值；示例文件只允许保留空值模板。
- `migration/`：原始导出、规范化聊天记录、报告、附件和迁移中间资料。
- `INTERNAL_RESTRICTED_KNOWLEDGE.md`、`AGENT_SPEC.md`、`STUDENT_DISCLOSURE_MATRIX.md`、`agent/RUNTIME_LOAD_POLICY.md`、未列入运行时白名单的旧知识/案例及历史/阶段报告。
- `tools/resume-matcher/`：Python/Flask 简历匹配模块、岗位数据、上传简历、人工匹配结果和生成的 Word 文件。
- 真实简历、聊天原始导出、未经脱敏附件、临时输出和 Python `__pycache__`。
- `server/`：仅用于本地 Node API 开发，不是 Cloudflare Pages Functions 运行时入口。

`.gitignore` 已覆盖上述本地范围；提交前仍应运行 `git status --ignored` 与部署安全检查确认没有误纳入文件。

## 当前功能状态

| 功能 | 状态 |
|---|---|
| 学生聊天回复 | 云端可用；配置 Secret 后调用 DeepSeek，未配置时显示明确 Demo 模式 |
| 产品咨询 | 云端可用；价格、交付、边界和人工核验状态保留 |
| 职业规划逐字稿 | 现有云端生成路由保留；本地 P1 可把解析后的测评上下文导入 `career_script` |
| 299测评 Pages 代码 | 已适配静态 `/assessment`、D1 提交/计分/访问码及受员工会话保护的解析路由；远程 D1、Secrets 和 Preview 尚未验证 |
| 推荐回复/内部判断分区 | 已保留，未做大幅 UI 改版 |
| 简历匹配方案 | Python/Flask 仍只能本地运行；云端入口明确显示“云端暂未启用”，不静默失败 |
| 简历匹配结果与人工核实入口 | 本地 Flask 页面保留；正式方案仍要求上传简历并粘贴人工匹配结果 |
| 简历优化 | 未启用，继续显示后续开发 |

## 已执行检查

- `npm run build`：通过；当前受限终端使用等价的 `pnpm run build` 执行同一脚本。
- `npm run typecheck`：通过；当前使用 `pnpm run typecheck`。
- `npm test`：通过，11 tests passed；当前使用 `pnpm test`。
- 部署检查：`pnpm run check:deploy` 通过。
- `dist/`：已生成 `index.html` 与前端 assets。
- `/api/health`：`functions/api/health.ts` 存在，并已通过路由测试。
- `/api/generate`：`functions/api/generate.ts` 存在，接受当前前端 POST 请求格式，并已通过 Demo 路由测试；缺少预览 Cookie 时返回 `401 + code_required`，前端会引导输入访问码后自动重试。
- `/api/preview`：`functions/api/preview.ts` 存在，校验访问码并通过 `credentials: include` 建立预览会话 Cookie。
- Functions 运行时扫描：未发现 `node:`、文件系统读取或 `process.env`。
- 当前 Git 检查：本地功能分支与远程 `main` 指向相同旧提交；本地改动尚未提交/推送，不可用旧部署结论覆盖。

## 部署后必须人工测试

1. 用真实 Pages 域名访问 `/api/health`，确认 `ok=true`、`runtime=cloudflare-pages-functions`，且响应不包含 Secret。
2. 在 Preview 和 Production 分别配置 Secret，使用脱敏输入测试学生回复、产品咨询、职业规划三种模式。
3. 检查 DeepSeek 成功调用、超时、非 JSON 返回和上游错误时，页面只显示用户可读错误，不泄露密钥、提示词或堆栈。
4. 检查同源策略、Preview 访问码和限流行为；确认浏览器 Network 中没有 API Key。
5. 验证语言回炉不会改变事实、价格、风险和人工核验状态；验证“重新分析”仍可重新判断。
6. 验证职业规划逐字稿不出现产品、报价或促签内容。
7. 验证产品咨询中需要人工确认的价格/交付明确显示人工核验。
8. 点击“简历匹配方案”：云端应显示“云端暂未启用/等待人工核实”，本地启动 Flask 后仍能进入原有页面，并验证人工匹配结果缺失时不会生成正式方案。
9. 使用独立 Preview D1 和员工身份配置通过完整端到端测试后，才沿原 Pages 流程发布 Production；避免让 Preview 写入 Production D1。
