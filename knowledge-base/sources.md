# 来源登记 2026-12-08

| ID | 原始资料 | 用途及限制 |
|---|---|---|
| S01 | [O*NET Interest Profiler Manual](https://www.onetcenter.org/reports/IP_Manual.html) | RIASEC、工具研发和解释；美国样本，不等同得聘效度 |
| S02 | [Mini-IP development](https://www.onetcenter.org/reports/Mini-IP.html) | 30题六维开发；非得聘原题 |
| S03 | O*NET 职业兴趣匹配算法报告（用户提供PDF） | 六维形状比较研究；不启用美国阈值或匹配评分 |
| S04 | [O*NET Database 31.0](https://www.onetcenter.org/database.html) 文本包 `db_31_0_text.zip` | 已导入职业、任务、技能、知识、能力、工作活动、工作环境、工作风格、Job Zone、兴趣高点字母、相关职业。美国参考，CC BY 4.0。校验见 `shared/05-occupations/onet-31.0-manifest.json` |
| S05 | [教育部2026本科专业目录](https://www.moe.gov.cn/srcsite/A08/moe_1034/s3882/202604/t20260427_1434931.html) | 中国本科专业身份及代码，不是岗位映射 |
| S06 | [IPIP](https://ipip.ori.org/) | 公有领域英文题项、计分键；翻译需验证 |
| S07 | [Schein MIT 工作论文](https://dspace.mit.edu/bitstream/handle/1721.1/1968/SWP-1148-08927036.pdf) | 职业锚概念与访谈，不等同24题 |
| S08 | 用户提供职业猫40题规则 | 仅辨析不同版本，不复制题目或专有计分 |
| S09 | 得聘现有交付样本及内部业务材料 | 仅抽象方法，未公开原文，不作为行业证据 |
| S10 | 仓库104题及计分实现 | 以实际代码为准 |
| S11 | [CareerNet v1.1](https://github.com/RenaissancePhilanthropy/careernet-data)，CC BY 4.0 | 筛选、结构归纳和中文改编。保留原编号、划分、质量、推理标签、来源和修改说明。不导入正文、身份、位置、薪资和就业人数 |
| S12 | [CounselTraj](https://github.com/UEC-InabaLab/CounselTraj) | 使用对话行为、推进策略和「不适用不判不合格」。PsyDTCorpus 衍生发言不导入，只保留行为计数。SmileChat、CPsyCounD、KokoroChat 正文不导入 |
| S13 | [DualEngine-CareerAgent](https://github.com/PENG-JY/DualEngine-CareerAgent)，MIT，Copyright (c) 2025 gu-dsan6725 | 只借鉴先决定检索再引用编号的控制方式。不移植加权、综合评分和百分比 |
| S14 | [resume-agent-prompts](https://github.com/HireTechUpUp/resume-agent-prompts)，MIT，Copyright (c) 2025 UPCV | 本地化咨询表达。保留许可声明，不使用原品牌和人设名 |

O*NET 31.0 文本包已按官方地址下载并导入卡片；压缩包本身不入库。其他原始 PDF 仍留在资料库，不在本仓库。卡片不包含未提供的字段。
