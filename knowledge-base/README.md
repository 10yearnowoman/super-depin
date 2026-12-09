# 得聘 Agent 知识库 P1.0

## 使用边界
- 测评专属：[理论与解释](assessment/interpretation.md)、[交付模板](assessment/report.md)、[现行程序计分](../assessment/knowledge/01_计分规则与加权探索优先级.md)。
- 两个 Agent 共用：[公共知识索引](shared/README.md)、[来源登记](sources.md)。更新一处，不复制两份。
- 销售专属：既有 agent/knowledge 中的商业流程与产品材料；不进入测评推断。公开仓库不得新增客户个人信息、内部报价、未公开供给及合同。
- 公共职业正文只在 `knowledge-base/shared/`。`career_script` 运行时加载 `knowledge-base/assessment/` 下的解释、报告、咨询表达、对话行为、探头、推理和质量检查，另加 `agent/knowledge/call_diagnostic.md` 的九环节。销售白名单仍只含 `agent/` 下的既有文件，不加载测评专属目录。测评不加载定价、方向加权说明和旧电话稿。咨询案例由探头按文件读取，不整包放进提示词。

## 决策
RIASEC → 工作内容偏好 → 候选方向；Big Five → 行为与工作风格 → 环境偏好；工作价值 → 价值回报 → 路径取舍；专业、技能、经历、现实条件 → 单独核实。以上分类讨论，形成个性化职业规划。不计算综合评分，不以商业供应影响方向选择。

## 维护
新增记录先登记来源、日期、地域、证据等级及核实状态；复核后归入共享类别。缺失标未知，过时标失效，保留追溯。排除职业分类大典及24365通知作为知识树核心。
