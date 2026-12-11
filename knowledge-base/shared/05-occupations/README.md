# O*NET职业参考（S04）

美国 O*NET 31.0（2026 年 8 月文本版）。可查职业名称、任务、技能、知识、能力、工作活动、工作环境、工作风格、Job Zone、兴趣高点字母和相关职业标题。这些是美国参考，不是中国岗位、资格、薪资或录取事实。

原始数据库由 U.S. Department of Labor, Employment and Training Administration 发布，CC BY 4.0（https://creativecommons.org/licenses/by/4.0/）。O*NET® 是 USDOL/ETA 的商标。卡片和校验见 `onet-31.0-manifest.json` 与 `shared/career-knowledge/cards.mjs`。重要性、水平、兴趣数值和相关度层级不进入报告，也不用作学生匹配分或阈值。

用户另提供 O*NET 31.0 RDF/XML 包。它已解压流式读取并与现有文本卡片核对：职业代码及英文名称 1016/1016 一致，RDF Task 记录 18838 条。核对脚本 `scripts/audit-onet-rdf.py`，结果 `onet-rdf-31.0-audit.json`。这次核对不等于任务全文、评分或关系逐项一致。原始 RDF 不放进运行时包，避免为同一版资料保存第二套近似职业库。

`onet-us-1.tsv` 至 `onet-us-6.tsv` 仍是 1016 个代码和英文标题的核对清单。不对职业分类大典或 24365 建索引，也不另建中国 JD 库来校正这些标题。
