# 得聘 Agent 1.2 本地客户侧栏开发

本轮新增加密客户档案、会话上下文、受保护客户接口及 `/wecom/sidebar`。完整配置、存档依赖和虚构演示步骤见 [1.2审查与验收说明](docs/AGENT_1_2_REVIEW.md)。真实企微/一维/官方存档/生产D1尚未接通，普通浏览器只能使用明确标记的本地虚构演示。未提交、推送或部署。

对客Writer已移除统一风控尾句；完整内部判断留在Brain。正式职业规划继续零销售。

---

# 得聘 Agent 1.1 本地开发分支

学生回复和产品咨询已改为共享销售状态机、岗位条件函数和受规则约束的回复草稿。配置模型后，模型只补充内部解释，不决定匹配或报价权限；职业规划保持独立零销售。工作人员在事实面板录入已确认信息，未接客户长期档案。

已读取本轮三份资料，2136条源记录在私有本地目录清洗为2147条检索记录（两个电影节拆分），另有8类行业JD参考。源资料全部标记具体项目及报价待核验，代码保留这些限制。私有岗位默认不加载；设置 JOBS_LOCAL_ENABLED=true 后仅本地 Node 服务可读取私有目录。Pages 没有公开岗位查询 API。Agent 会话通过后，`/api/generate` 才在服务端读取已绑定的 PRIVATE_JOBS；私有源文件不进入前端包。未绑定该库时，状态是“未绑定”，不是库内零条匹配。

运行、数据准备及Cloudflare上线依赖见 [本轮审查说明](docs/AGENT_1_1_REVIEW.md)。

以下为原版本说明，涉及旧产品价格、语言回炉及本地/云端行为的表述以当前代码及上述说明为准。

---

# 求职老师工作台（Cloudflare Pages 适配版）

这是一个 Vite + Cloudflare Pages Functions 工作台，提供学生聊天回复、产品咨询和职业规划逐字稿和测评交付四个入口。简历匹配仍是本地 `tools/resume-matcher/`，不是 Pages 工作台入口。没有 API Key 时，职业规划逐字稿进入明确的 Demo，响应里的 `model_call_made` 为 false；销售回复仍由规则引擎生成，不能把 Demo 当成真实模型成功。

## 启动

1. 安装 Node.js 18+ 与 pnpm。
2. 在项目目录执行 `pnpm install`。
3. 直接双击 `启动原型.bat`，或执行 `pnpm dev`。
4. 浏览器打开 `http://localhost:5173`。

如需本地真实模型：复制 `.env.example` 为 `.env.local`，只在服务端填写 `DEEPSEEK_API_KEY`、可选 `DEEPSEEK_BASE_URL` 与 `DEEPSEEK_MODEL`，然后重启 API。密钥不会进入前端构建产物或日志。Cloudflare Pages 上必须把 `DEEPSEEK_API_KEY` 配置为 Secret；可选配置 `DEEPSEEK_BASE_URL` 和 `DEEPSEEK_MODEL`，未配置模型时默认使用 `deepseek-v4-flash`。

本地「测评交付」使用 Node 和加密 SQLite，旧访问码可经代理访问 FastAPI；内部 Key 只在本地服务端。Cloudflare Pages 构建另将同一份 `/assessment` 学生问卷作为静态资产，并由 Pages Function 在 `CRM_DB` D1 内保存新提交、计分和签发访问码。原本地 SQLite 历史数据不会上传，旧访问码仍由本地后端解析。Pages 版顾问解析使用得聘 Agent 会话，在服务端直接查询 D1；不会调用本地 FastAPI，也不改成企业微信登录。云端绑定、Secrets、原 Pages 项目与部署状态须按 [Cloudflare 测评接入说明](docs/CLOUDFLARE_ASSESSMENT.md)核对后再部署。`.github/workflows/pages-ci.yml` 不会在普通推送时发布 Production。

如本机默认端口 5173/8787 被占用，可在启动终端设置 `PORT=8788`、`LOCAL_AGENT_WEB_PORT=5174` 后运行 `pnpm dev`；Vite 会将 `/api` 转发到相同的 Node 端口。两项只影响本地监听端口。

老师在「测评交付」输入学生访问码，打开档案，点「生成咨询材料」。PDF 面向学生，PPTX 用于腾讯会议，TXT 是老师可照读的面谈稿。25 或 30 分钟含学生回答，测评讨论约五分钟。老师可直接改稿、复制和下载，点「归档此版本」留存历史记录。重新生成会更新演示页和口播，保留新版中手改的报告章节。旧版档案首次重新生成前可归档留底。

学生交卷后只收到访问码。104 题原始答案可以在老师端展开查看，不发送给模型。职业咨询模式使用[面谈提示](knowledge-base/assessment/consultation.md)和[中文接话示例](knowledge-base/assessment/conversation-style.md)，不运行事实核验、内容评分或人工复核流程。

如需使用“简历匹配方案”，另行双击 `tools/resume-matcher/start.bat`（或在该目录运行 `python app.py`），再从本工作台点击“简历匹配方案”；其页面会在 `http://127.0.0.1:5000` 打开。该模块要求上传简历并粘贴渠道老师人工匹配结果，社招候选人不会生成 Word。

没有配置 Key 时，页面会显示“当前为演示模式，未调用真实模型”，可用于完整体验界面和结构化输出，但不代表真实模型质量。关闭方式：关闭由 `启动原型.bat` 打开的 API/网页窗口，或在启动终端按 `Ctrl+C`。

常见问题：若页面无法打开，先确认 `http://localhost:8787/api/health` 可访问，再检查 5173 端口是否被占用；若真实模型报配置错误，检查 `.env.local` 的 Key 和模型名后重启 API。模型无法解析时，界面只显示中文错误提示，不展示系统提示词或堆栈。

## Cloudflare Pages

Pages Functions 路由包括 `GET /api/health`、`POST /api/generate`、`POST /api/assessment/submit` 与受得聘 Agent 会话保护的 `POST /api/customer/assessment/resolve`。学生问卷保留在 `/assessment`；构建时从原学生端源码同步，不重做题面。Pages Function 只保存新云端提交，学生回执不返回分数；本地历史 SQLite 不上传。构建前仍会从显式白名单生成 `functions/_generated/runtime-knowledge.ts`，不会在 Functions 中读取本地文件或使用 `process.env`。

GitHub Private Repository 的分支、构建命令、输出目录、Secret 和本地/云端功能边界见 [CLOUDFLARE_DEPLOYMENT_READY.md](CLOUDFLARE_DEPLOYMENT_READY.md)。

## 当前边界

简历优化、微信自动发送、DeepSeek 以外的 Provider 和历史本地测评记录云端迁移均未实现；简历匹配方案作为独立本地 Flask 模块维护，不与主工作台的三种回复模式混用。Cloudflare Pages 的 D1 绑定、员工身份 Secrets 与原项目 Preview/Production 部署仍需在原账户内核验，代码存在不代表云端已启用。灰色入口标注为“后续开发”。

运行时知识读取遵循 [agent/RUNTIME_LOAD_POLICY.md](agent/RUNTIME_LOAD_POLICY.md)，不会扫描整个项目 Markdown。
