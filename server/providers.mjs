import { normalizeResult } from './schemas.mjs'

export class MockProvider {
  constructor() { this.demoMode = true }
  async generate({ mode, form, action, snapshot }) {
    if (action !== 'reanalyze' && snapshot?.internal_analysis) return this.refine(mode, snapshot, action)
    if (mode === 'career_script') return normalizeResult(this.career(form), mode)
    if (mode === 'product_consultation') return normalizeResult(this.product(form), mode)
    return normalizeResult(this.student(form), mode)
  }
  refine(mode, snapshot, action) {
    const copy = structuredClone(snapshot)
    const prefix = action === 'warmer' ? '我先帮您把重点说得更清楚一些：' : action === 'professional' ? '结合目前材料，专业判断是：' : action === 'shorter' ? '' : ''
    copy.recommended_reply = action === 'shorter' ? copy.recommended_reply.split(/[。！？]/).filter(Boolean).slice(0, 2).join('。') + '。' : `${prefix}${copy.recommended_reply}`
    return normalizeResult(copy, mode)
  }
  student(form) {
    const missing = form.background ? [] : ['学校、专业、年级/毕业时间、目标方向和时间边界']
    const reply = form.background ? `您好，我先结合您提供的情况做一个初步判断。当前最需要确认的是目标方向和经历证据是否能对应上。您可以先把最想争取的岗位、所在城市和一段最能代表个人贡献的经历补充给我，我再帮您把下一步收得更具体。` : `您好，我先帮您把情况收完整。麻烦您补充学校、专业、年级或毕业时间、目前求职状态、目标城市、目标方向和已有经历，我会先判断当前主要卡在方向、材料还是投递节奏。`
    return { task_mode: 'student_reply', internal_analysis: { student_type: form.background ? '已有背景待分析' : '信息尚不完整', current_stage: '首次信息收集', core_need: '明确目标与材料证据的对应关系', missing_information: missing, risk_flags: [], reply_goal: '收齐会改变判断的关键信息', manual_review_required: false, manual_review_reason: '' }, recommended_reply: reply, facts_used: ['当前任务模式：学生聊天回复'], uncertain_items: missing }
  }
  product(form) {
    const product = form.product || '尚未确定'
    const prices = { '初步职业规划': '99 元', '中文简历优化': '199 元', '完整职业规划': '299 元', '远程PTA': '24800 元', '远程人事实习': '24800 元', '人事实地实习': '26800 元', '应届生求职陪跑': '32800 元、最长 12 个月', '全职岗位匹配及内推': '通常总服务费用在 50 万元人民币以上，最终报价人工核验', '一对一科研': '待人工确认', '实习科研双料项目': '55800 元', '尚未确定': '需要结合具体产品确认' }
    const scopes = { '初步职业规划': '轻量方向判断；精确交付清单待确认', '中文简历优化': '中文简历内容重写与版式调整，正常 48 小时以内，合理范围一轮修改', '完整职业规划': '背景/简历分析、约 30 分钟沟通和规划报告', '远程PTA': '线上导师项目；不属于正式企业任职，不提供企业实习证明', '远程人事实习': '远程线上办公；需项目/企业审核，完成并达标后按约定核验实习证明', '人事实地实习': '企业实地办公；需项目/企业审核，完成并达标后按约定核验实习证明', '应届生求职陪跑': '方向与策略、材料、笔面试、岗位申请、辅导及 Offer/入职指导', '全职岗位匹配及内推': '按具体学生和岗位做资格预审、岗位核验与匹配', '一对一科研': '一对一科研项目，具体交付、周期和成果需人工核验', '实习科研双料项目': '实习与科研组合项目，具体交付按项目材料/协议核验', '尚未确定': '需先确认具体产品和交付范围' }
    const needsManual = product === '一对一科研' || product === '全职岗位匹配及内推' || product === '尚未确定'
    const fit = form.background ? '可基于已提供背景做初步适配判断，最终以项目/企业审核为准' : '当前信息不足，暂不能确认适配度'
    const quoteStatus = needsManual ? '不能直接最终报价，必须人工核验' : product === '尚未确定' ? '待确认' : '可以说明公开价格，同时核对交付与限制'
    const keyLimits = ['不保证录取、Offer、入职、证明、推荐信或背调']
    if (product === '远程PTA') keyLimits.push('不是正式企业任职，不提供企业实习证明')
    if (product === '全职岗位匹配及内推') keyLimits.push('具体岗位、条件和最终报价必须人工核验')
    if (product === '一对一科研' || product === '实习科研双料项目') keyLimits.push('推荐信、论文、发表和录取效果按具体项目核验')
    const reply = product === '尚未确定' ? '您好，目前需要先确认您具体咨询的是哪一类服务。您可以告诉我是方向规划、中文简历、实习、长期陪跑、全职岗位匹配还是科研，我再按对应的真实价格和交付说明。' : `您好，您咨询的是${product}，当前公开价格口径是${prices[product] ?? '待确认'}。具体还要结合您的背景、目标和项目条件核对交付、审核、周期及限制；这类服务不承诺录取、Offer、入职、证明或推荐信。${needsManual ? '具体价格/岗位或项目内容需要工作人员人工核验后确认。' : ''}`
    return { task_mode: 'product_consultation', internal_analysis: { student_type: '产品咨询者', current_stage: form.explicitPriceFollowup ? '再次明确询价' : '首次产品咨询', core_need: `确认${product}是否适配及其真实交付`, missing_information: form.background ? [] : ['学校、专业、年级/毕业时间、经历和目标'], risk_flags: needsManual ? ['具体价格或岗位/项目需要人工核验'] : [], reply_goal: '说明真实价格、边界和下一步', manual_review_required: needsManual, manual_review_reason: needsManual ? '当前产品价格、岗位或项目交付不能由 Agent 最终确认' : '', product_fit: fit, quote_status: quoteStatus, service_scope: scopes[product] ?? '待人工核验', key_limits: keyLimits }, recommended_reply: reply, facts_used: [`产品：${product}`, `公开价格：${prices[product] ?? '待确认'}`, `服务范围：${scopes[product] ?? '待人工核验'}`], uncertain_items: needsManual ? ['具体报价/岗位/交付范围'] : [] }
  }
  career(form) {
    const basic = form.basicSituation || '学生基本情况待补充'
    return { task_mode: 'career_script', internal_analysis: { student_type: '职业规划初诊对象', current_stage: '30 分钟逐字稿生成', core_need: form.concern || '明确方向、证据缺口和行动顺序', missing_information: [!form.basicSituation && '学生基本情况', !form.goal && '目标岗位/地区/时间', !form.resumeText && '简历文字'].filter(Boolean), risk_flags: ['本模式零销售，结尾不得连接任何公司产品'], reply_goal: '完成方向诊断、行动计划和自我验证', manual_review_required: false, manual_review_reason: '' }, recommended_reply: `【0—2 分钟｜照读】您好，今天我们用大约 ${form.duration || '30'} 分钟，把您的目标、现有证据和下一步行动收清楚。\n\n【2—8 分钟｜核实】我先确认几个会改变判断的问题：您最想争取的方向是什么，预计在哪个时间窗口投递，目前最能证明个人能力的经历有哪些？\n\n【8—12 分钟｜诊断】结合目前信息，先把问题分成方向、材料证据和执行节奏三类，我们逐一排优先级。\n\n【12—18 分钟｜方向】主方向先选择证据最强、最容易形成投递闭环的一项；备选方向需要说明还缺什么证据，暂不把多个方向平均用力。\n\n【18—23 分钟｜短板】请把经历写成“问题—动作—结果—个人贡献”，数据补齐平台、周期、基数和证据；没有成品作品时，先整理可脱敏的过程材料。\n\n【23—28 分钟｜行动】今天完成方向排序，三天内完成主版本材料，七天内做一轮小规模验证，记录投递、沟通和追问反馈。必要时可以客观补充真实实习、科研、项目或技能证据，但先以真实目标和可完成的行动为准。\n\n【28—30 分钟｜总结】最后我确认一下：您的第一步是什么？请您按优先级执行，并记录一周后的真实反馈，再决定是否调整方向、岗位层级或证据准备。`, facts_used: [basic, '职业规划模式：零销售', '28—30 分钟：总结、确认理解和任务'], uncertain_items: [] }
  }
}

export class DeepSeekProvider {
  constructor(env) { this.apiKey = env.DEEPSEEK_API_KEY; this.baseUrl = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''); this.model = env.DEEPSEEK_MODEL || 'deepseek-v4-flash'; this.demoMode = false }
  async generate({ mode, form, action, snapshot, knowledge }) {
    if (!this.apiKey || !this.model) throw new Error('DeepSeek 配置不完整')
    const careerBoundary = mode === 'career_script' ? '职业规划交付边界：全程零销售，不提产品、价格、促签或购买。学生背景、简历、目标和顾问观察均按输入原文使用；未知经历、招聘要求、企业岗位和结果不得补造。测评维度是自陈探索信息，不代表能力、招聘资格或岗位适合度，也不得推导未经验证的百分位；将测评模式表述为待核实的沟通假设，并结合简历及顾问核实信息。' : ''
    const system = `你是本地求职老师工作台的结构化输出引擎。严格遵守以下公开知识，只输出 JSON，不输出 Markdown 代码围栏。任务模式：${mode}。${careerBoundary}action=${action}。${action !== 'reanalyze' ? '这是语言回炉，必须锁定快照中的判断、事实、价格、风险、人工核验状态，只修改措辞、语气和长度。' : ''}\n${knowledge.text}`
    const user = JSON.stringify({ form, snapshot: action === 'reanalyze' ? undefined : snapshot })
    const response = await fetch(`${this.baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` }, body: JSON.stringify({ model: this.model, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) })
    if (!response.ok) throw new Error(`模型服务返回 HTTP ${response.status}`)
    const data = await response.json(); const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('模型没有返回内容')
    const clean = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    return normalizeResult(JSON.parse(clean), mode)
  }
}
