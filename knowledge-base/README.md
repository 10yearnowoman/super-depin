# 得聘 Agent 知识库

## 使用边界
- 测评专属：[理论与解释](assessment/interpretation.md)、[交付模板](assessment/report.md)、[现行程序计分](../assessment/knowledge/01_计分规则与加权探索优先级.md)。
- 三个 Agent 共用：[公共知识索引](shared/README.md)、[来源登记](sources.md)。更新一处，不复制两份。
- 销售专属：既有 agent/knowledge 中的商业流程与产品材料；不进入测评推断。公开仓库不得新增客户个人信息、内部报价、未公开供给及合同。
- 职业咨询的当前运行时资料为[面谈提示](assessment/consultation.md)和[中文接话示例](assessment/conversation-style.md)。按需补充升学、考试、岗位和测评资料。第三方参考及许可见[说明](../docs/consultation-licenses/README.md)。

## 决策
RIASEC → 工作内容偏好 → 候选方向；Big Five → 行为与工作风格 → 环境偏好；工作价值 → 价值回报 → 路径取舍；专业、技能、经历、现实条件 → 单独核实。以上分类讨论，形成个性化职业规划。不计算综合评分，不以商业供应影响方向选择。

## 维护
新增记录先登记来源、日期、地域、证据等级及核实状态；复核后归入共享类别。缺失标未知，过时标失效，保留追溯。排除职业分类大典及24365通知作为知识树核心。

## 入口和版本

- [学生沟通](student/manifest.mjs)、[产品咨询](product/manifest.mjs)、[职业规划](career/manifest.mjs)各有一份清单。两个职业咨询入口共用最后一份。core 为基础指引，topics 由本轮需求选择。references 只供本地查阅。[归档索引](archive/README.md)记录历史口径。
- 职业规划目录 01 到 03 负责共享的专业匹配、行业示例和岗位日常，读取已有专业目录与岗位场景。04 到 08 分别负责升学、考试、发展路径、面谈和测评。新增原稿时一并更新所属清单。
- `npm run build` 自动生成三个独立文件。版本由清单中的版本号和原稿内容摘要组成。部署后可通过 `/api/health` 的 `knowledge_versions` 查看三套版本与共享资料摘要，`build_commit` 对应代码提交。更换共享资料时单独核对 shared。
- 在拆分后的提交之间恢复一套资料时，运行 `npm run knowledge:restore -- career 提交号`。入口也可选 student 或 product。该命令只还原对应的知识原稿和清单到工作区。先看 `git diff`，再运行 `npm test` 和 `npm run build`，复查版本后按正常流程发布。
