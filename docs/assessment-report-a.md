# A 版测评报告（雾白）

## 入口与边界

老师端「测评交付」打开学生档案 →「测评结果」→「下载测评报告 PDF」。
当前档案底部「测评 PDF」也是同一报告入口。不需要点击「生成咨询材料」。
原始答卷仍可展开。旧归档版本的 PDF/PPTX/TXT 保留原导出逻辑；咨询草稿、PPT、逐字稿、备课、数据库、学生题库及计分规则不变。

网页和 PDF 共享 `shared/assessment/report-model.mjs`。仅使用记录中原始姓名、专业、年级、答题数和 19 个分数，不使用咨询草稿或职业意愿。报告解释以 `knowledge-base/career/08-assessment/source-methods.md` 中登记的 O*NET、IPIP、Schein 资料为依据；所用量表是得聘本地题项，0–100 是答卷端点转换，不是同龄人常模。报告中的相对位置用语不是常模分类或诊断结论。

PDF 继续采用原有 jsPDF 和浏览器 Canvas，每页为图片，因此文字暂不可以选中复制。设计固定为 4 页 A4；本地品牌图无需外部网址；浏览器中文字体会随系统有所差异。下载按钮共享单次生成锁，页面逐页绘制，完成、失败均释放画布。非法或不支持的计分版本仅影响新版报告，不修改学生档案。

## 验收

- `npm test`、`npm run typecheck`、`node scripts/check-assessment-score-parity.mjs`、`npm run build`、`npm run check:deploy`、`npm run check:pages-functions`。
- `shared/assessment/report-model.test.mjs` 采用真实计分引擎生成虚拟学生样本，核对 19 个得分、同分、端点、反向维度、非法结果、数据隔离。
- `src/assessment-report/ReportView.test.tsx` 核对网页固定结构、评分条及无页脚。
- 在 Preview 用虚拟学生验证不调用咨询生成接口即可下载、四页 A4、19 个得分与网页一致、安全稳定/生活平衡并列、连续点击只下载一次。打开已有 PPT 和逐字稿，确认原内容及操作不受影响。
- Windows/Edge 或 Chrome、macOS/Safari 如可用，核对中文、Logo、页边距；使用极端分数和长资料另测排版。不得对真实学生档案生成或保存测试数据。
- 本改造不需要数据库迁移、环境变量变更或生产部署。正式部署由操作人另行确认。
