# 得聘 104 题测评 P0：本地运行说明

P0 沿用开发包中的单文件学生问卷、`questions.py` 题库与评分函数，以及 FastAPI 应用的 SQLite 存储。学生页由 `GET /assessment` 提供。此变更只覆盖“提交、保存、评分、访问码回执、受保护查询”；得聘 Agent 的侧边栏接入、员工身份映射和生产部署不在本轮范围。

## 本地启动

先在 PowerShell 中设置本机测试用环境变量。下面的值必须替换成仅供本机使用的随机秘密，不要提交到 Git，也不要放进学生网页：

```powershell
$env:DEPIN_ADMIN_PASSWORD = 'replace-with-a-local-admin-password'
$env:DEPIN_INTERNAL_API_KEY = 'replace-with-a-local-server-only-key'
$env:DEPIN_ACCESS_CODE_SECRET = 'replace-with-a-long-persistent-random-secret'
Set-Location assessment/backend-source
$env:DEPIN_DATA_DIR = (Join-Path $PWD 'app_data')
python -m uvicorn app:app --host 127.0.0.1 --port 8765
```

从同一台机器访问 `http://127.0.0.1:8765/assessment`。如未设置 `DEPIN_DATA_DIR`，数据库使用 `assessment/backend-source/app_data/assessment.sqlite3`。`DEPIN_ACCESS_CODE_SECRET` 必须在数据库生命周期内保持不变；更换后，原访问码将无法解析。`DEPIN_INTERNAL_API_KEY` 只应由已验证员工身份的 Agent 服务端或可信后端代理持有，不能由浏览器发送。

## 接口

### 学生提交

`POST /api/assessment/submit`，要求 `X-Requested-With: DEPIN`、JSON 请求和同源访问。正文须包含：

- `submission_key`：UUID 格式的提交幂等键。
- `instrument_version`：固定为 `depin-standard-104-v1.0`。
- `profile`：`name`、`school`、`major`、`grade`；`city`、`direction`、`experience`、`question` 可为空。
- `answers`：现有题库的全部 104 个题目 ID，每题严格为整数 1 至 5。
- `consent`：须为 `true`。

成功响应只含访问码和提交时间，不返回分数或测评结果：

```json
{"access_code":"DP-ABCD-EFGH-JKLM-NPQR-STUV","submitted_at":1793836800}
```

相同提交键和相同内容重试时，服务器返回原访问码；相同提交键被用于不同内容时返回 `409`。验证失败不会写入学生答卷。

### 顾问/员工服务端查询

`POST /api/internal/assessment/resolve`，必须从可信服务端发送 `X-Internal-API-Key`。该密钥不得下发到学生端或浏览器。

```json
{"access_code":"DP-ABCD-EFGH-JKLM-NPQR-STUV"}
```

命中时返回学生资料、104 题原始答案、现有评分函数生成的结果、量表/同意版本和提交时间。无效访问码统一返回 `404`。接口有按来源 IP 的认证失败和查询频率限制；查询事件写入审计表，不记录访问码原文。

### 得聘 Agent 工作台接入

当前 Pages 路径以 `docs/CLOUDFLARE_ASSESSMENT.md` 为准：`/api/customer/assessment/resolve` 要求得聘 Agent 会话，不要求企业微信 OAuth。下面段落保留 P0 接入时的记录。

Agent 工作台入口为「299职业规划交付」。该入口通过 `/api/customer/assessment/resolve` 访问服务端；请求须带有效的得聘 Agent 会话。本地虚构演示会话不能解析真实测评。

Agent 服务端需要设置 `ASSESSMENT_API_ORIGIN` 和 `ASSESSMENT_INTERNAL_API_KEY`。前者指向可由 Agent 服务端访问的 FastAPI HTTPS 根地址；后者只配置在 Agent 服务端，并与 FastAPI 的 `DEPIN_INTERNAL_API_KEY` 保持一致。两项均不得设置为 `VITE_` 前缀或下发给浏览器。缺少配置时查询接口失败关闭；本次代码修改不包含生产环境配置或部署。

## 校验

在仓库根目录运行（后端测试需先安装依赖）：

```powershell
python -m pip install -r assessment/backend-source/requirements.txt pytest httpx
node --test assessment/student-source/student-ui.test.mjs
python -m pytest -q assessment/backend-source/tests/test_e2e.py
```

学生页修改后先运行 `python assessment/student-source/build.py`，再执行 UI 测试。所有测试数据使用虚构学生和临时 SQLite 数据库。

## 范围说明

本地 P0 与现有 Agent 的服务端桥接及侧栏入口已完成代码接入；未部署、未改动旧顾问登录/旧学生 token 流程，也未生成报告文件。员工身份使用现有企业微信 OAuth 与员工启用状态校验，查询审计写入现有 CRM 审计表。
