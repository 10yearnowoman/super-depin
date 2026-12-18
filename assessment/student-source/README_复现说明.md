# 得聘 299 职业测评学生端（P0 接入状态）

本目录保留开发包提供的 104 题单文件问卷和题库。当前 P0 由 `assessment/backend-source/app.py` 在 `GET /assessment` 提供页面，并由服务器保存答案、调用原评分函数、签发访问码。请通过 FastAPI 服务访问；直接双击 `index.html` 不会完成服务器收卷。

## 学生流程

填写资料并完成兴趣 30 题、人格 50 题、职业价值 24 题后提交。页面将完整答案发给同源服务端。成功后只显示服务器返回的访问码，不显示评分结果或职业建议。提交失败时，当前设备保留草稿和提交键供安全重试；成功后清除答案草稿。

学生页不会自动填题，也不会在浏览器中生成访问码。

## 文件

- `template.html`：可编辑的 HTML 母版。
- `index.html`：由母版和原题库生成的实际学生页面。
- `questions.py`：原题库与评分实现；后端复用其 `score()`。
- `questions.server.json`：服务端完整题库和正反计分键，学生 HTML 不含计分键。
- `build.py`：重新生成 `index.html` 和 `questions.server.json`。
- `student-ui.test.mjs`：问卷交互、断网重试和回执展示测试。

在仓库根目录运行 `python assessment/student-source/build.py` 更新生成文件；P0 的本地启动和 API 配置见 [assessment/README_P0.md](../README_P0.md)。

## 题库说明

- 人格 50 题参考公开领域 IPIP-50 原型以及 `KatherineGuoGuo/bigfive-open` 的五维映射和评分实现（MIT）；本包为中文改写，不代表经过等值验证的中文版标准量表。
- 职业兴趣 30 题参考 O*NET RIASEC 六维结构；中文条目为得聘改写活动题，不是 O*NET Mini-IP 官方 30 题逐题翻译。
- 工作价值观 24 题是探索性职业取向条目，参考施恩职业锚概念，不是原版职业锚量表。
