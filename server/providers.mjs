import { normalizeResult } from './schemas.mjs'
import { careerForm, careerInstruction, deliverCareer, profileFromForm, runProbes } from '../shared/career-knowledge/deliver.mjs'
import { evaluateDelivery } from '../shared/career-knowledge/quality.mjs'

export class MockProvider {
  constructor() { this.demoMode = true }
  async generate({ mode, form, action, snapshot }) {
    if (mode !== 'career_script' && action !== 'reanalyze' && snapshot?.internal_analysis) return this.refine(mode, snapshot, action)
    if (mode === 'career_script') {
      const delivered = deliverCareer(careerForm(form), action, snapshot?.recommended_reply)
      return { ...normalizeResult(delivered, mode), probe_log: delivered.probe_log, quality_review: delivered.quality_review, execution_path: delivered.execution_path }
    }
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
}

export class DeepSeekProvider {
  constructor(env) { this.apiKey = env.DEEPSEEK_API_KEY; this.baseUrl = (env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, ''); this.model = env.DEEPSEEK_MODEL || 'deepseek-v4-flash'; this.demoMode = false }
  async generate({ mode, form, action, snapshot, knowledge }) {
    if (!this.apiKey || !this.model) throw new Error('DeepSeek 配置不完整')
    if (mode === 'career_script') {
      form = careerForm(form)
      knowledge = { text: knowledge.text + '\n' + careerInstruction(form, action) }
      snapshot = snapshot?.recommended_reply ? { recommended_reply: snapshot.recommended_reply } : undefined
    }
    const careerBoundary = mode === 'career_script' ? '职业规划交付边界：全程零销售，不提产品、价格、促签或购买。学生背景、简历、目标和顾问观察均按输入原文使用；未知经历、招聘要求、企业岗位和结果不得补造。测评维度是自陈探索信息，不代表能力、招聘资格或岗位适合度，也不得推导未经验证的百分位；将测评模式表述为待核实的沟通假设，并结合简历及顾问核实信息。职业名称只能来自用户消息中的 probe_log。状态为 not_found、error 或 skipped 时不得补写该探头没有返回的职业。不得把检索顺序写成适合程度或总分。' : ''
    const system = `你是本地求职老师工作台的结构化输出引擎。严格遵守以下公开知识，只输出 JSON，不输出 Markdown 代码围栏。任务模式：${mode}。${careerBoundary}action=${action}。${action !== 'reanalyze' ? '这是语言回炉，必须锁定快照中的判断、事实、价格、风险、人工核验状态，只修改措辞、语气和长度。' : ''}\n${knowledge.text}`
    const probe = mode === 'career_script' ? runProbes(profileFromForm(form)) : null
    const user = JSON.stringify({ form, probe_log: probe?.logs, snapshot: action === 'reanalyze' ? undefined : snapshot })
    const response = await fetch(`${this.baseUrl}/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` }, body: JSON.stringify({ model: this.model, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) })
    if (!response.ok) throw new Error(`模型服务返回 HTTP ${response.status}`)
    const data = await response.json(); const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string') throw new Error('模型没有返回内容')
    const clean = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    const normalized = normalizeResult(JSON.parse(clean), mode)
    if (!probe) return normalized
    const profile = profileFromForm(form)
    return { ...normalized, probe_log: probe.logs, quality_review: evaluateDelivery(normalized.recommended_reply, probe, profile), execution_path: 'deepseek' }
  }
}
