# 得聘 Agent 1.2：本地实现、配置与验收

## 交付状态

本轮没有创建生产数据库、上传真实聊天、提交、推送或部署。沿用当前功能分支上的1.1工作，不覆盖原有未提交修改。真实客户数据没有参与测试。

已实现并本地验证：Brain/Writer/Guard分层；员工权限及稳定客户身份；家长/学生隔离；加密SQLite持久化与D1兼容层；消息去重/撤回/乱序/增量恢复；长期事实来源及历史；上下文构建；建议与实际消息分离；窄屏侧栏与客户切换竞态防护。

仅代码及模拟验证：Cloudflare D1绑定、WeCom OAuth、企业/应用签名、JS-SDK接口和官方存档原生服务边界。官方文档页面在本环境无法访问，尚不能完成最新官方权限及真机行为逐项核验；接口代码采用保守上下文限制，实际联调未通过之前不得称已连通。

## 数据结构及身份

`database/002_customer_context.sql`只在本地SQLite执行。内部CustomerID和StudentID为随机独立ID，不使用昵称、电话或ExternalUserID作客户主键。身份唯一约束为CorpID + identity_scope + ExternalUserID。不同服务商/自建应用的标识需管理员显式映射，附依据与审计，不能自动按昵称合并；遇到已关联其他客户的身份拒绝自动合并。

员工表、客户访问表区分普通接待和负责人；管理员限本企业。受保护API从HttpOnly会话取员工身份，不接受前端自报员工/权限。实际企微resolve还需服务端查询客户联系关系，之后再检查本地负责人/接待授权。

家长是独立Customer，学生有独立StudentID，family_links仅记录已确认关系，不联查或复制双方聊天。不能用家长消息确认学生本人参与意愿。多个员工可接待一个客户，但只有负责人/管理员可分配访问。

逻辑实体还包括会话、原始消息、撤回墓碑、授权历史、长期事实历史、SOP历史、分析/推荐、人工备注、实际已介绍产品、相关岗位、摘要、同步游标、错误、审计、员工会话、OAuth状态。

## 静态加密与访问

消息正文、事实值、人工备注、关系依据、摘要、Brain/回复/模型上下文在写入前用AES-256-GCM加密。AAD绑定企业、实体类别和行ID，禁止跨客户/跨行替换密文。每行包含key ID；新密钥可用于新写入，旧密钥需保留以读取旧数据。身份ID、消息ID、序号、权限和时间属于私有检索元数据，不是聊天正文；部署数据库仍必须私有。

本地仅虚构数据，密钥和数据库固定在被Git排除的 `_local_inputs/_customer_demo/`。本地密钥文件权限不能替代生产Secret管理，不能用于真实数据接入。

会话绑定具体接待员工，授权记录也绑定该员工；其他员工的新会话不能沿用旧会话的同意。原文读取需要员工授权及会话双方的告知/同意状态。模型处理另有model_allowed授权；撤回或过期消息不进入后续事实及上下文。生成建议独立保存，不写入消息表，不当作已发送；衍生上下文保留期限不会超出其源消息的保留边界。

保留期限由retentionDays配置；读取即时过滤过期内容，purge执行物理清理，并限制在当前管理员企业。正式环境必须由管理员配置定时清理、密钥备份/轮换、审计保留与退出流程。本轮没有部署清理定时任务。

## Conversation Context Builder

每次绑定客户的建议请求使用`/api/customer/analyze`，先授权、读取该客户长期事实和最近真实消息，再决定当前SOP。旧主工作台没有客户身份时仍是临时匿名输入，不按昵称猜测或读取档案。

事实包含source_message_id、confirmed_status、updated_at、expires_at、origin；保留修订历史，按原消息时间及修订顺序取最新可信确认。撤回、过期及模型推测不会作为已确认事实使用。

独立抽取器只自动接受明确学生自述格式“学校：…；年级：…；专业：…”及“到岗时间改为YYYY-MM-DD”。一般自由文本、歧义、模型推测不会自动确认为事实；工作人员可通过受保护事实接口结合来源消息明确确认。本轮未实现完整自然语言档案抽取及确认编辑UI。

模型上下文最多6条最近原文、每条400字符，按需允许的事实值截至200字符，带上前一SOP、未解决需求/顾虑、真实已发送的历史产品披露及相关岗位最后核验时间。不会发送完整历史、关联家长聊天或完整档案对象。模型解释不影响规则权限。

产品历史仅来自真实归档的员工已发送消息，或人工结合原消息确认；示例自动抽取仅支持“已介绍产品：…；价格：…元”。建议/人工备注/一维摘要不能变成已发送记录。历史价格不能直接当成当前有效报价。

## Brain / Writer / Guard

Brain保留内部证据、状态、候选及风险。writerInput只输出当前问题、沟通目标、一项必要费用事实和必要限制。Writer通常1—3句、至多一个主要问题；不统一追加风控尾句，不把低价产品机械插入无关咨询。

Guard拒绝内部术语、未经确认的金额、保证/免审核/官方授权等越权表述。付费及审核在相关咨询时自然说明，不隐瞒。正式职业规划保留独立零销售检查。

## 企微侧栏

地址`/wecom/sidebar`。普通浏览器显示“不是企业微信”，不会读取上一个客户；只有显式启用的本地演示可使用固定虚构员工和客户。

真实环境：员工OAuth → 服务端员工白名单 → 企业及应用签名 → JS-SDK getContext → 限制单聊工具栏/客户详情入口 → getCurExternalContact → 服务端客户联系关系及本地ACL → 读取档案。

前端每次客户切换清空档案、建议及查询结果，取消旧请求，并丢弃旧客户的迟到响应；失焦、页面隐藏/恢复、授权失败均失效。客户上下文在可见时每2秒重新识别；真实企微切换事件和上下文时序尚待真机联调，不能声称已验证所有客户端行为。

OAuth state为一次性、10分钟失效，员工会话约2小时，生产Cookie为Secure/HttpOnly/SameSite，敏感API no-store；写请求校验同源。JS-SDK要求的SHA-1只用于外部签名协议：具体失败场景是企微拒绝签名；Git、版本号、主键、事务、唯一约束、类型和普通测试都无法替代对方要求的签名值。没有新增数据hash、冻结contract或发布baseline。

未开发自动微信发送。产品物料接口有权限校验，但没有新的已批准目录，不加载旧价格目录冒充现行物料。

## 管理员需在本机或Secret控制台配置

不要在Codex聊天中输入Secret、私钥、存档密钥或真实消息。

| 配置 | 用途 |
|---|---|
| CRM_DB | 私有D1绑定；本轮未创建/迁移 |
| CUSTOMER_DATA_KEYS | Secret：key ID到32字节Base64密钥的JSON映射 |
| CUSTOMER_ACTIVE_KEY_ID | 当前写入密钥ID，旧密钥留存用于解密 |
| CUSTOMER_RETENTION_DAYS | 明确保留期限，无配置不启用客户运行时 |
| WECOM_CORP_ID / WECOM_AGENT_ID | 企业及自建应用标识 |
| WECOM_APP_SECRET | 自建应用Secret |
| WECOM_CONTACT_SECRET | 如应用权限需要，客户联系接口凭证 |
| WECOM_SIDEBAR_ORIGIN | 固定HTTPS来源；回调为/api/wecom/callback |
| WECOM_IDENTITY_SCOPE | 明确自建/服务商标识空间 |
| DEEPSEEK_API_KEY | 可选真实模型Secret；还需客户模型处理授权 |

管理员另需确认应用可见范围、客户联系权限、OAuth可信域名、JS接口安全域名、聊天工具栏入口、回调白名单，并安全预置首位管理员及员工/客户访问关系。未知客户默认拒绝读取，不自动授予权限。

本地演示需Node 24（当前24.21.0），`CUSTOMER_LOCAL_DEMO_ENABLED=true`；岗位可另设`JOBS_LOCAL_ENABLED=true`。生产Pages适配器永不启用本地虚构登录，即使前端传入相同字段也不能绕过身份。

## 会话存档依赖

ChatArchiveProvider：pull(afterSeq,limit)返回raw或summary_only能力；原文入库、事实抽取、模型调用是独立步骤。

- MockArchiveProvider仅返回虚构数据，支持中断及重复测试。
- OneWeiProvider默认只有摘要能力，明确summary_only，未确认逐条原文接口，不能冒充实时聊天或把摘要写入原始消息表。实际摘要/详情协议、授权方式和客户身份映射仍需一维确认。
- OfficialArchiveProvider需独立原生服务注入getChatData、decryptRandomKey、decryptData、parseMessage。流水线为seq拉取 → 按密钥版本解密随机密钥 → SDK消息解密 → 解析/身份关联 → 授权检查 → 去重持久化 → 原子更新游标。没有原生桥接时明确报未配置。

Pages Functions不执行官方原生SDK或持有长驻解密进程。实际接入需管理员开通存档及适用收费权限，提供官方要求的调用IP/网络条件、密钥版本及私钥存储方案、员工和外部联系人告知同意状态；部署受保护的原生运行服务与工作队列，按官方要求拉取媒体。原生服务到存储应经受保护身份通道，不能把解密HTTP入口公开。当前未实现或部署该原生服务。

同步批次入库与游标通过同一事务提交；失败从已提交seq恢复，不破坏已有批次。拒绝存储未授权消息，只记录无原文的错误代码；不在日志打印消息或SDK原始错误。

## 本地完整演示流程

1. 前后端已运行时打开 http://127.0.0.1:5173/wecom/sidebar 。首次启动可在项目目录设置上述本地演示开关后运行pnpm dev。
2. 点击“演示负责人登录”，再点“虚构学生A”：查看稳定CustomerID、会话、学校/年级/专业/到岗事实和来源消息。
3. 点击“读取档案与聊天，生成建议”：检查不会重新询问已确认的专业/年级；回复无内部术语。
4. 点击“模拟学生A第二次咨询：修改到岗时间”：到岗改为2026-12-01，旧学校/年级/专业保留；来源变成第二条消息。刷新或重启仍能读取该档案。
5. 切换“虚构学生B”：只出现乙大学/计算机背景，A的消息和建议清空。切换“虚构家长”：无学生学校事实，不混聊天。
6. 点击“演示无权限员工”，再点学生A：显示权限错误，不显示上位客户原文。重新负责人登录可继续。
7. 可在侧栏按关键词查询本地已导入岗位；正式项目报价仍未核验，不能自动报价。没有产品批准目录时明确显示未配置。

所有消息和员工均为虚构。侧栏当前默认使用规则Writer，不把演示客户资料发送给模型；真实企微/一维/官方存档/Cloudflare D1并未连通。


## 实际验证结果（2026-10-15）

- pnpm build、pnpm typecheck、pnpm test、pnpm check:deploy全部通过；113个测试、13个测试文件通过。
- 浏览器实测：负责人读取A；第二次咨询更新到岗日期且保留学校/年级/专业；切B只出现B；无权限员工读A返回拒绝且旧数据清空。
- 后端重启后CustomerID/StudentID/消息及长期事实保留；受保护profile和analyze接口均200，建议sent=false，未泄漏内部术语。
- 构建后的dist及生成知识包4个文本产物检查：没有本地加密密钥、虚构原文完整片段或私有岗位ID。部署检查也检查静态assets及禁止的私有存储文件类型。
- 私有输入、数据库和密钥文件没有Git跟踪记录。没有提交、推送、创建云数据库或部署。
- 没有调用真实企业微信、一维、官方原生SDK或真实模型验证本轮客户链路。客户端切换、签名、权限和官方存档仍需管理员配置后真机联调。

## 本轮主要文件

- shared/writer.mjs、shared/writer.test.mjs：最小Writer接口及Guard。
- shared/sales.mjs、shared/sales.d.mts、shared/sales.test.ts：保留Brain规则、衔接新Writer。
- database/002_customer_context.sql：客户关系/消息/授权/事实/状态/建议/同步结构。
- shared/crm/crypto.mjs、store.mjs、analyze.mjs、archive.mjs：内容加密、权限、上下文、归档适配。
- shared/crm/wecom.mjs、http.mjs及类型声明：OAuth/签名/客户联系校验、受保护HTTP接口。
- functions/_lib/customer-runtime.ts及测试、functions/api/customer/[[path]].ts、functions/api/wecom/[[path]].ts、functions/types.ts：默认关闭的Pages配置接入。
- server/sqlite-d1.mjs、customer-local.mjs、customer-http.mjs、customer-context.test.mjs、customer-http.test.mjs、index.mjs、local-env.mjs：本地D1模拟、虚构种子和接口测试。
- src/WecomSidebar.tsx、src/lib/sidebar-controller.ts及测试、src/lib/wecom-sdk.ts、src/main.tsx、src/styles.css：窄屏侧栏、JS-SDK上下文、切换防串档。
- scripts/check-deploy.mjs、.gitignore、README.md、本说明：安全检查及验收文档。
