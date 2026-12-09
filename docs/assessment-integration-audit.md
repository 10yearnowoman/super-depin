# 得聘 104 题测评 P0 实施审计

日期：2026-11-05  
分支：`codex/p0-real-access-code`，从当前本地 `feature/agent-1-1-sales-sop` 工作基线创建。该基线已有未提交的 Agent 1.1/1.2 变更；本轮没有改写、暂存或提交这些内容。

## 复用检查

- 阅读了开发包根目录说明、`03_Codex执行路线` 和 SHA-256 清单。打包素材中的 01 学生端与 02 FastAPI 后端共 27 个清单文件均通过哈希核对。
- 把 01/02 源码副本放入本分支的 `assessment/student-source/` 和 `assessment/backend-source/`，在副本上实施。原始开发包未修改。
- 比对学生端生成题库、服务端 `questions.py` 和 `questions.server.json`：104 个题目 ID、题干、模块、计分维度和正反向键一致；复用原 `score()`，没有重写量表或评分。
- 保留原学生问卷的资料填写、104 题、进度与本机草稿交互；删除演示自动填答和浏览器伪造访问码，改为提交后显示服务器签发码。
- 沿用 FastAPI 应用和其 SQLite 文件，只新增 P0 收卷、答案及审计表。Agent 主应用、员工登录和旧 token 流程未接入或改写。

## P0 数据流

```text
原学生问卷 /assessment
  └─ POST /api/assessment/submit
       ├─ 校验完整 104 题、资料、版本与同意
       ├─ 调用原题库评分函数
       ├─ 一个 SQLite 事务保存资料、分数、104 个答案、同意记录
       └─ 返回访问码和时间（不返回分数/结果）

已验证身份的员工 Agent 服务端
  └─ POST /api/internal/assessment/resolve + X-Internal-API-Key
       └─ 返回匹配的资料、答案和评分结果；错误码统一为 404
```

两个 P0 接口、学生端页面都在现有 FastAPI 后端内。查询密钥只由服务端读取。Agent 到查询接口的真实代理和员工身份映射没有在本轮实现。

## 数据完整性与访问码

- 新增 `assessment_submissions`、`assessment_answers`、`assessment_access_audit`。资料、服务端评分、版本、同意时间及答案写入同一 SQLite 事务；答案表按 `(submission_id, question_id)` 主键约束，答案字段有 1–5 检查约束和外键。
- 具体失败场景：服务器已提交成功，但响应在网络中丢失，浏览器重发会造成重复答卷。仅有 Git/版本、主键或事务不能把两次 HTTP 请求认定为同一业务提交：主键每次可不同，事务只保证每次写入的原子性。`submission_key` 唯一约束加内容一致性检查使完全相同的重试返回同一码，变化内容返回 `409`；并发测试覆盖这个场景。
- 访问码由随机提交 ID 和 HMAC 秘钥确定性派生，使用 100 位码空间；数据库只保存另一个带密钥的 HMAC 查找摘要，不保存可直接兑换资料的明文访问码。具体威胁场景是备份数据库外泄：若库中存明文 bearer code，持有副本的人可直接批量查询学生资料和答案。Git、版本、主键、事务、唯一约束、类型和普通功能测试都不能保护备份中泄露的凭证；带密钥摘要缩小数据库副本单独泄露的影响。HMAC 秘钥须持久保存；本轮没有实现密钥轮换。
- 相同提交键复用不同正文返回 `409`；访问码摘要有唯一约束并在冲突时重试生成；内部接口要求恒时比较的服务端密钥并限制错误鉴权/猜码频率；无效访问码使用统一 `404`。学生页面 localStorage 只在成功回执后保留访问码及提交状态，失败重试保留同一键和答案。
- 按用户提供的 AGENTS.md 原则，没有新增冻结 contract、baseline 或发布 gate。

## 修改文件

- `assessment/backend-source/app.py`：页面路由、P0 API、增量 SQLite 表和服务端密钥配置。旧学生 token 报告路由保持原样。
- `assessment/backend-source/.env.example`：仅增加内部服务密钥和持久访问码密钥占位符。
- `assessment/backend-source/tests/test_e2e.py`：P0 API/SQLite 端到端用例。
- `assessment/student-source/template.html`、`assessment/student-source/index.html`、`assessment/student-source/README_复现说明.md`：学生表单的服务端提交、重试、码回执和 UUID 备用生成；题库/页面结构保留，复现说明更新。
- `assessment/student-source/student-ui.test.mjs`：原问卷交互、草稿恢复、网络失败重试、只显示访问码及 UUID 备用路径测试。
- `assessment/README_P0.md`：本地运行和接口说明。
- `docs/assessment-integration-audit.md`：本轮实施审计。

根目录 `.env.example` 是现有 Agent 配置，本轮没有修改。FastAPI 新增配置示例在 `assessment/backend-source/.env.example`，仅含占位符：`DEPIN_INTERNAL_API_KEY` 与持久化 `DEPIN_ACCESS_CODE_SECRET`。

## 测试结果

- Python API/SQLite：6 项通过（TestClient 对真实 FastAPI 路由提交/查询，使用临时 SQLite），覆盖写入和计分、104 答案完整性、访问码不以明文落库、解析隔离、幂等与并发双提、校验拒绝、授权和猜码限流。
- 学生页面：3 项通过（Node 内运行现有问卷脚本），覆盖未提交草稿重载、缺少 `crypto.randomUUID()` 时生成服务端接受的 UUID、104 题网络失败后原样重试并只显示服务端访问码。
- 题库映射和源码 SHA-256：27 个文件校验通过，104 题映射通过。
- 报告生成：P0 测试没有创建 PDF/PPT 或真实学生记录。
- Python 测试有 13 条非失败弃用警告，来自原 FastAPI `on_event` 生命周期写法和 TestClient/httpx 组合。

## 未执行和需授权事项

- 未部署生产、未连接 Agent 最新工作分支的 UI/API，也没有触碰生产或真实 SQLite 数据。
- 未来若要让 Agent 为顾问调用查询接口，需要把员工会话验证接到服务端代理，并明确员工权限/操作审计边界；这不在本轮“只执行 P0”授权内。
- 上线前由业务方在目标服务器配置稳定的访问码密钥和服务端查询密钥并验证 HTTPS/员工身份。当前没有待处理的权限审批请求。
