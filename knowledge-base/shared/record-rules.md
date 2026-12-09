# 知识记录规则
统一字段：id、kind、name、aliases、region、source_id、source_url、published_at、checked_at、evidence_grade、status、summary、relationships、limitations、review_due。可使用JSONL或CSV；未知为null。关系示例 major→skill、occupation→task、occupation→skill、organization→industry、job→occupation、job→organization、path→milestone；记录关系证据而非只记录结论。

A 官方原始材料且核实；B 多独立来源吻合；C 单一第一手经历；D 未证实线索。等级与时效独立。未复核的资料不宣称当前开放。样例不能当真实招聘。个人信息及内部业务事实不入共享。

不建设中国岗位 JD 库、行业研究库、院校培养方案库，也不设置到院校、雇主、协会、统计站点或招生站的动态搜索探头。资格和招聘是否开放保持未知，直到另有已核实材料。记录冲突时保留不同来源，不自动覆盖。
